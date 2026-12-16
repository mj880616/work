begin;
-- TGSEND PR2(요청 #4380, 설계 docs/design/tg-send.md 5·6·7절): 텔레그램 보내기의 DB만. Edge 함수(PR3)·화면(PR4)·허용 행은 이 파일에 없다.
-- 무엇:
--  ① 운영자 기능 이름에 tg_send 하나 더(17 → 18). 허용 행은 넣지 않는다(커맨드센터가 SQL로 따로 1행, 설계 10절 5단계).
--  ② 새 표 넷(모두 RLS 켬, anon·PUBLIC 권한 없음, 공유 함수 app_collab_*가 닿지 않음):
--     app_tg_send_sessions(로그인 세션 암호문 — 열쇠는 Edge 비밀값이라 DB만 새어도 안 풀림, 정책 없음·API 역할 권한 없음),
--     app_tg_send_candidates(받는 사람 찾기 후보 60분 — 정책 없음·API 역할 권한 없음),
--     app_tg_sends(보낸 일)·app_tg_send_items(사람마다 결과) — 주인 읽기 정책 + tg_send 허용 restrictive 정책만, 쓰기는 함수로만.
--  ③ Claude 연결 쓰기 묶음 도구 셋(기존 한 입구 public.app_mcp_write → 묶음 갈래 private.app_mcp_write_ext):
--     web2_tg_recipients_find(확인·기록만, 후보는 Edge가 텔레그램에서 찾아 서버 키 함수로 저장), web2_tg_send(받는 사람 확인·상한·줄 세우기),
--     web2_tg_sends_list(보낸 기록 읽기). 문지기(허용 클라이언트·연결·쓰기 스위치·mcp_write·1분 10번·하루 100번) 뒤에 tg_send 허용·세션 연결 확인.
--     public.app_mcp_write_tools() 답에 tg_send 칸(참/거짓)을 더한다(allowed 뜻 그대로).
--  ④ 서버 키(service_role) 전용 함수: 세션 상태·로그인 단계·끊기, 찾기 열기·후보 저장, 일 잡기·사람마다 결과·끝내기. authenticated 실행권 없음.
--     작업공간은 입력으로 받지 않는다: 화면 길은 Edge가 확인한 사용자 id에서, Claude 길은 DB가 준 찾기 기록 id·일 id에서 고른다.
--  ⑤ 화면 확인 public.app_tg_send_login_check(): 일반 로그인만(위임 열쇠 거절), {allowed}만.
-- 상한(설계 5절): 한 번 20명, 하루(서울 날짜) 50통(보냄·실패·줄 섬), 작업공간마다 보내는 중 하나(BUSY), 같은 글·같은 사람 10분 DUPLICATE,
--   찾은 지 60분 안의 후보만(NOT_CONFIRMED), 줄 선 일은 2분 안에 잡혀야 하고(지나면 EXPIRED) 보내는 중 10분 넘으면 INTERRUPTED. 로그인 시작 하루 5번.
-- 그대로: 요청 전 함수(L1) 허용 목록(새 public 함수는 목록 밖), 기존 정책·권한, 텔레그램 수집 표(읽지도 쓰지도 않음), app_mcp_write 본문.
-- 안 하는 것: anon·PUBLIC 권한, RLS 끄기, DEFINER + anon 실행, 공유 경로, Vault·확장·cron, rtw_*, 기존 줄 변경.
-- 안전: 바꾸는 함수 원문 해시가 저장소 원문과 다르면 멈춘다(그사이 다른 손이 고쳤으면 덮지 않음).
-- 짝: docs/20261215030000_tg_send_db.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261215030000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261214150000' and name = 'mcp_note_folder_id') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261214100000' and name = 'bargaining_cases') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_ext_tools()') and not prosecdef and md5(prosrc) = '13578dab7e4b52d2f8bd96933e69303e') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_ext(text,jsonb)') and not prosecdef and md5(prosrc) = 'a9537b52aac4e00081a091d72e12bcd1') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_write_tools()') and not prosecdef and md5(prosrc) = 'bf8ef348bf052e6e9dd1ad34787f2be1') <> 1
     or to_regprocedure('private.app_mcp_write_gate(text)') is null
     or to_regprocedure('private.app_mcp_write_note(uuid,text,text,uuid,date,text,jsonb,integer,integer,timestamptz)') is null
     or to_regprocedure('private.app_mcp_w_keys(jsonb,text[])') is null
     or to_regprocedure('private.app_mcp_w_text(jsonb,text,integer,boolean)') is null
     or to_regprocedure('private.app_mcp_uuid(text)') is null
     or to_regprocedure('private.app_workspace_has_feature(uuid,text)') is null
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_operator_features')
           and conname = 'app_operator_features_feature_check' and contype = 'c'
           and pg_get_constraintdef(oid) ~ '''bargaining''' and pg_get_constraintdef(oid) !~ '''tg_send''') <> 1
     or exists (select 1 from public.app_operator_features
                 where feature not in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms',
                   'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people', 'bargaining'))
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_mcp_write_log')
           and conname in ('app_mcp_write_log_tool_check', 'app_mcp_write_log_kind_check', 'app_mcp_write_log_action_check')
           and pg_get_constraintdef(oid) !~ 'tg_') <> 3
     or to_regclass('public.app_tg_send_sessions') is not null or to_regclass('public.app_tg_send_candidates') is not null
     or to_regclass('public.app_tg_sends') is not null or to_regclass('public.app_tg_send_items') is not null
     or to_regprocedure('public.app_tg_send_claim(uuid)') is not null then
    raise exception 'TG_SEND_DB_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- ① 운영자 기능 이름 ------------------------------------------------------------------------------------
alter table public.app_operator_features drop constraint app_operator_features_feature_check;
alter table public.app_operator_features add constraint app_operator_features_feature_check
  check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people', 'bargaining', 'tg_send'));

-- Claude 쓰기 호출 기록: 도구 셋·종류 tg_send·동작 find·send(내용 없음 — 받는 사람 수는 chars_before, 글자 수는 chars_after).
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_tool_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_tool_check check (tool in ('web2_record_get', 'web2_note_create', 'web2_note_edit', 'web2_update_create', 'web2_update_edit',
    'web2_trash', 'web2_work_line_add', 'web2_org_record_add', 'web2_org_record_edit', 'web2_business_record_add', 'web2_business_record_edit',
    'web2_attach_file', 'web2_attach_drive_file',
    'web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set',
    'web2_tg_recipients_find', 'web2_tg_send', 'web2_tg_sends_list'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_kind_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_kind_check check (kind in ('note', 'update', 'work', 'org_record', 'business_record',
    'ledger', 'call', 'family_line', 'tg_send'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_action_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_action_check check (action in ('read', 'create', 'edit', 'trash', 'append', 'attach', 'supersede', 'find', 'send'));

-- ② 표 ----------------------------------------------------------------------------------------------------

-- 로그인 세션: 작업공간마다 한 줄. 세션·로그인 중 값은 Edge가 잠근 암호문만(열쇠는 Edge 비밀값). 코드·2단계 비밀번호는 저장하지 않는다.
create table public.app_tg_send_sessions (
  workspace_id uuid primary key references public.app_workspaces(id) on delete cascade,
  status text not null default 'off',
  session_ct text,
  pending_ct text,
  pending_expires_at timestamptz,
  tg_user_id bigint,
  display_name text,
  connected_at timestamptz,
  login_started_at timestamptz,
  login_tries integer not null default 0,
  login_day date,
  updated_at timestamptz not null default now(),
  constraint app_tg_send_sessions_status_check check (status in ('off', 'pending_code', 'pending_password', 'connected')),
  constraint app_tg_send_sessions_ct_check check ((session_ct is null or (char_length(session_ct) between 16 and 16000 and session_ct ~ '^[A-Za-z0-9+/=_.:-]+$'))
    and (pending_ct is null or (char_length(pending_ct) between 16 and 16000 and pending_ct ~ '^[A-Za-z0-9+/=_.:-]+$'))),
  constraint app_tg_send_sessions_shape_check check (case status
    when 'connected' then session_ct is not null and pending_ct is null and pending_expires_at is null and tg_user_id is not null and connected_at is not null
    when 'off' then session_ct is null and pending_ct is null and pending_expires_at is null and tg_user_id is null and display_name is null and connected_at is null
    else session_ct is null and pending_ct is not null and pending_expires_at is not null and tg_user_id is null and connected_at is null end),
  constraint app_tg_send_sessions_name_check check (display_name is null or (char_length(display_name) between 1 and 128 and display_name !~ '[\x01-\x1f\x7f]')),
  constraint app_tg_send_sessions_user_check check (tg_user_id is null or tg_user_id > 0),
  constraint app_tg_send_sessions_tries_check check (login_tries between 0 and 5)
);

-- 받는 사람 찾기 후보: 찾기 기록(app_mcp_write_log 한 줄) 하나에 10명까지. 60분 지난 것은 넣을 때마다 지운다. access_hash는 서버 전용.
create table public.app_tg_send_candidates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  find_id uuid not null,
  tg_user_id bigint not null,
  access_hash bigint,
  name text not null,
  username text,
  last_chat_on date,
  is_contact boolean not null default false,
  found_at timestamptz not null default now(),
  constraint app_tg_send_candidates_one unique (find_id, tg_user_id),
  constraint app_tg_send_candidates_user_check check (tg_user_id > 0),
  constraint app_tg_send_candidates_name_check check (char_length(name) between 1 and 128 and name !~ '[\x01-\x1f\x7f]'),
  constraint app_tg_send_candidates_username_check check (username is null or username ~ '^[A-Za-z0-9_]{4,32}$')
);
create index app_tg_send_candidates_scope_idx on public.app_tg_send_candidates(workspace_id, found_at desc);

-- 보낸 일: 글 원문은 주인만 읽는다(보낸 기록 도구·화면). 쓰기는 함수로만.
create table public.app_tg_sends (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  text text not null,
  text_hash text not null,
  recipient_count integer not null,
  status text not null default 'queued',
  stop_reason text,
  claimed_at timestamptz,
  finished_at timestamptz,
  source text not null default 'claude',
  constraint app_tg_sends_ws_unique unique (id, workspace_id),
  constraint app_tg_sends_text_check check (char_length(text) between 1 and 4096),
  constraint app_tg_sends_hash_check check (text_hash ~ '^[0-9a-f]{64}$'),
  constraint app_tg_sends_count_check check (recipient_count between 1 and 20),
  constraint app_tg_sends_status_check check (status in ('queued', 'sending', 'done', 'stopped', 'expired')),
  constraint app_tg_sends_reason_check check (stop_reason is null or stop_reason in ('TG_BLOCKED', 'TG_NOT_CONNECTED', 'INTERRUPTED', 'EXPIRED', 'STOPPED', 'ERROR')),
  constraint app_tg_sends_source_check check (source = 'claude')
);
create index app_tg_sends_scope_idx on public.app_tg_sends(workspace_id, created_at desc);

-- 사람마다 결과. 같은 일에 같은 사람은 한 번. 작업공간은 일과 같아야 한다(겹 열쇠).
create table public.app_tg_send_items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  position integer not null,
  tg_user_id bigint not null,
  name text not null,
  username text,
  status text not null default 'queued',
  reason text,
  reason_detail text,
  sent_at timestamptz,
  tg_message_id bigint,
  constraint app_tg_send_items_job_fk foreign key (job_id, workspace_id) references public.app_tg_sends(id, workspace_id) on delete cascade,
  constraint app_tg_send_items_one unique (job_id, tg_user_id),
  constraint app_tg_send_items_position_check check (position between 1 and 20),
  constraint app_tg_send_items_user_check check (tg_user_id > 0),
  constraint app_tg_send_items_name_check check (char_length(name) between 1 and 128 and name !~ '[\x01-\x1f\x7f]'),
  constraint app_tg_send_items_username_check check (username is null or username ~ '^[A-Za-z0-9_]{4,32}$'),
  constraint app_tg_send_items_status_check check (status in ('queued', 'sent', 'failed', 'skipped')),
  constraint app_tg_send_items_reason_check check (case status
    when 'queued' then reason is null and sent_at is null and tg_message_id is null
    when 'sent' then reason is null and sent_at is not null and tg_message_id is not null
    when 'failed' then reason in ('PRIVACY', 'GONE', 'CHANGED', 'TG_BLOCKED', 'ERROR') and sent_at is null
    else reason in ('STOPPED', 'DUPLICATE', 'INTERRUPTED', 'EXPIRED', 'TG_NOT_CONNECTED') and sent_at is null end),
  constraint app_tg_send_items_detail_check check (reason_detail is null or reason_detail ~ '^[A-Z0-9_]{1,64}$')
);
create index app_tg_send_items_job_idx on public.app_tg_send_items(job_id, position);
create index app_tg_send_items_scope_idx on public.app_tg_send_items(workspace_id, tg_user_id);

alter table public.app_tg_send_sessions enable row level security;
alter table public.app_tg_send_candidates enable row level security;
alter table public.app_tg_sends enable row level security;
alter table public.app_tg_send_items enable row level security;
revoke all on table public.app_tg_send_sessions from public, anon, authenticated, service_role;
revoke all on table public.app_tg_send_candidates from public, anon, authenticated, service_role;
revoke all on table public.app_tg_sends from public, anon, authenticated, service_role;
revoke all on table public.app_tg_send_items from public, anon, authenticated, service_role;
grant select on table public.app_tg_sends to authenticated;
grant select on table public.app_tg_send_items to authenticated;

create policy app_tg_sends_owner_select on public.app_tg_sends for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
create policy app_tg_sends_feature on public.app_tg_sends as restrictive for select to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'tg_send'));
create policy app_tg_send_items_owner_select on public.app_tg_send_items for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
create policy app_tg_send_items_feature on public.app_tg_send_items as restrictive for select to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'tg_send'));

-- ③ Claude 연결 도우미 ------------------------------------------------------------------------------------

-- 부른 사람(owner)의 이 작업공간에 tg_send 허용이 있나, (p_session이면) 세션이 연결돼 있나. 'ok'·'NOT_ALLOWED'·'TG_NOT_CONNECTED'만.
create function private.app_tg_send_ready(p_ws uuid, p_session boolean)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_ws is null or not private.app_is_workspace_owner(p_ws) or not private.app_workspace_has_feature(p_ws, 'tg_send') then 'NOT_ALLOWED'
    when p_session and not exists (select 1 from public.app_tg_send_sessions s where s.workspace_id = p_ws and s.status = 'connected') then 'TG_NOT_CONNECTED'
    else 'ok' end
$$;
revoke all on function private.app_tg_send_ready(uuid, boolean) from public, anon, service_role;
grant execute on function private.app_tg_send_ready(uuid, boolean) to authenticated;

-- 보낼 일 줄 세우기(위임 열쇠 + 주인 + 허용 + 연결만). 받는 사람 확인·상한·중복·오래된 일 정리를 한 자리에서. 표 쓰기는 이 함수로만.
create function private.app_tg_send_enqueue(p_ws uuid, p_text text, p_users bigint[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ready text;
  v_n integer := coalesce(pg_catalog.cardinality(p_users), 0);
  v_hash text;
  v_missing text;
  v_new integer;
  v_today integer;
  v_job uuid;
  v_pick jsonb;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if coalesce((select auth.jwt()) ->> 'client_id', '') = '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ready := private.app_tg_send_ready(p_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_text is null or pg_catalog.char_length(p_text) not between 1 and 4096 or v_n not between 1 and 20
     or (select pg_catalog.count(distinct u) from pg_catalog.unnest(p_users) u where u > 0) <> v_n then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  -- 오래된 일 정리: 2분 안에 안 잡힌 일은 EXPIRED, 보내는 중 10분 넘은 일의 남은 사람은 INTERRUPTED(자동 다시 보내기 없음).
  update public.app_tg_send_items i
     set status = 'skipped', reason = case s.status when 'queued' then 'EXPIRED' else 'INTERRUPTED' end
    from public.app_tg_sends s
   where i.job_id = s.id and s.workspace_id = p_ws and i.status = 'queued'
     and ((s.status = 'queued' and s.created_at < pg_catalog.now() - interval '2 minutes')
       or (s.status = 'sending' and s.claimed_at < pg_catalog.now() - interval '10 minutes'));
  update public.app_tg_sends s
     set status = case s.status when 'queued' then 'expired' else 'stopped' end,
         stop_reason = case s.status when 'queued' then 'EXPIRED' else 'INTERRUPTED' end,
         finished_at = pg_catalog.now()
   where s.workspace_id = p_ws
     and ((s.status = 'queued' and s.created_at < pg_catalog.now() - interval '2 minutes')
       or (s.status = 'sending' and s.claimed_at < pg_catalog.now() - interval '10 minutes'));
  if exists (select 1 from public.app_tg_sends s where s.workspace_id = p_ws and s.status in ('queued', 'sending')) then
    raise exception using errcode = 'PT409', message = 'BUSY';
  end if;
  -- 받는 사람은 60분 안에 내가 찾은 후보만.
  delete from public.app_tg_send_candidates c where c.workspace_id = p_ws and c.found_at < pg_catalog.now() - interval '60 minutes';
  select pg_catalog.string_agg(u::text, ',' order by o) into v_missing
    from pg_catalog.unnest(p_users) with ordinality x(u, o)
   where not exists (select 1 from public.app_tg_send_candidates c where c.workspace_id = p_ws and c.tg_user_id = x.u
                       and c.found_at > pg_catalog.now() - interval '60 minutes');
  if v_missing is not null then
    raise exception using errcode = 'PT403', message = 'NOT_CONFIRMED', detail = v_missing;
  end if;
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_text, 'UTF8')), 'hex');
  -- 같은 글·같은 사람 10분 안(보냄·줄 섬)은 DUPLICATE로 뺀다. 모두 겹치면 호출 전체 거절.
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('o', x.o, 'u', x.u, 'name', c.name, 'username', c.username,
           'dup', exists (select 1 from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
                           where s.workspace_id = p_ws and s.text_hash = v_hash and i.tg_user_id = x.u and i.status in ('queued', 'sent')
                             and s.created_at > pg_catalog.now() - interval '10 minutes')) order by x.o)
    into v_pick
    from pg_catalog.unnest(p_users) with ordinality x(u, o)
    cross join lateral (select c.name, c.username from public.app_tg_send_candidates c
                         where c.workspace_id = p_ws and c.tg_user_id = x.u and c.found_at > pg_catalog.now() - interval '60 minutes'
                         order by c.found_at desc limit 1) c;
  select pg_catalog.count(*) filter (where not (e ->> 'dup')::boolean) into v_new from pg_catalog.jsonb_array_elements(v_pick) e;
  if v_new = 0 then
    raise exception using errcode = 'PT409', message = 'DUPLICATE';
  end if;
  -- 하루(서울 날짜) 50통: 보냄·실패·줄 섬을 센다.
  select pg_catalog.count(*) into v_today
    from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
   where s.workspace_id = p_ws and s.created_at >= v_day_start and i.status in ('queued', 'sent', 'failed');
  if v_today + v_new > 50 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT';
  end if;
  insert into public.app_tg_sends(workspace_id, text, text_hash, recipient_count)
  values (p_ws, p_text, v_hash, v_n)
  returning id into v_job;
  insert into public.app_tg_send_items(job_id, workspace_id, position, tg_user_id, name, username, status, reason)
  select v_job, p_ws, p.o, p.u, p.name, p.username, case when p.dup then 'skipped' else 'queued' end, case when p.dup then 'DUPLICATE' end
    from pg_catalog.jsonb_to_recordset(v_pick) p(o integer, u bigint, name text, username text, dup boolean);
  return pg_catalog.jsonb_build_object('job_id', v_job,
    'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('user_id', i.tg_user_id::text, 'name', i.name, 'username', i.username,
                     'status', case i.status when 'queued' then 'sending' else i.status end, 'reason', i.reason) order by i.position)
                     from public.app_tg_send_items i where i.job_id = v_job));
end
$$;
revoke all on function private.app_tg_send_enqueue(uuid, text, bigint[]) from public, anon, service_role;
grant execute on function private.app_tg_send_enqueue(uuid, text, bigint[]) to authenticated;

-- 날짜 칸(YYYY-MM-DD) 하나. 없으면 null.
create function private.app_tg_w_date(p_args jsonb, p_key text)
returns date
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  v text := private.app_mcp_w_text(p_args, p_key, 10, false);
  d date;
begin
  if v is null then
    return null;
  end if;
  if v !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  begin
    d := v::date;
  exception when others then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end;
  return d;
end
$$;
revoke all on function private.app_tg_w_date(jsonb, text) from public, anon, service_role;
grant execute on function private.app_tg_w_date(jsonb, text) to authenticated;

-- 받는 사람 찾기: DB는 확인·기록만. 기록 id(find_id)를 Edge가 서버 키 함수(찾기 열기·후보 저장)에 넘긴다.
create function private.app_mcp_w_tg_find(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_q text;
  v_ready text;
  v_log uuid;
begin
  perform private.app_mcp_w_keys(p_args, array['query']);
  v_ws := private.app_mcp_write_gate('web2_tg_recipients_find');
  v_q := private.app_mcp_w_text(p_args, 'query', 64, false);
  if v_q is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ready := private.app_tg_send_ready(v_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  v_log := private.app_mcp_write_note(v_ws, 'web2_tg_recipients_find', 'tg_send', null, null, 'find', null, null, pg_catalog.char_length(v_q), null);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_send', 'action', 'find', 'find_id', v_log, 'query', v_q));
end
$$;
revoke all on function private.app_mcp_w_tg_find(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_find(jsonb) to authenticated;

-- 보내기: 받는 사람은 찾기에서 받은 아이디 글자(숫자)만, 1~20명, 겹침 없이. 줄 세운 뒤 기록 1행(받는 사람 수·글자 수만).
create function private.app_mcp_w_tg_send(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_text text;
  v_users bigint[];
  v_ready text;
  v_r jsonb;
begin
  perform private.app_mcp_w_keys(p_args, array['text', 'recipients']);
  v_ws := private.app_mcp_write_gate('web2_tg_send');
  v_text := private.app_mcp_w_text(p_args, 'text', 4096, true);
  if v_text is null or pg_catalog.jsonb_typeof(p_args -> 'recipients') is distinct from 'array'
     or pg_catalog.jsonb_array_length(p_args -> 'recipients') not between 1 and 20
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_args -> 'recipients') e
                 where pg_catalog.jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[1-9][0-9]{0,15}$') then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select pg_catalog.array_agg((e #>> '{}')::bigint order by o) into v_users
    from pg_catalog.jsonb_array_elements(p_args -> 'recipients') with ordinality x(e, o);
  if (select pg_catalog.count(distinct u) from pg_catalog.unnest(v_users) u) <> pg_catalog.cardinality(v_users) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ready := private.app_tg_send_ready(v_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  v_r := private.app_tg_send_enqueue(v_ws, v_text, v_users);
  perform private.app_mcp_write_note(v_ws, 'web2_tg_send', 'tg_send', (v_r ->> 'job_id')::uuid, null, 'send', null,
    pg_catalog.cardinality(v_users), pg_catalog.char_length(v_text), null);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_send', 'action', 'send',
    'job_id', v_r -> 'job_id', 'recipients', v_r -> 'recipients'));
end
$$;
revoke all on function private.app_mcp_w_tg_send(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_send(jsonb) to authenticated;

-- 보낸 기록 읽기(DB만, 텔레그램 안 감). 주인 읽기 정책(INVOKER)으로 읽는다. 한 쪽 20건, 글은 앞 300자(일 하나를 고르면 전체).
create function private.app_mcp_w_tg_sends_list(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_ready text;
  v_job uuid;
  v_q text;
  v_from date;
  v_to date;
  v_page integer := 1;
  v_rows jsonb;
  v_more boolean;
begin
  perform private.app_mcp_w_keys(p_args, array['job_id', 'query', 'from', 'to', 'page']);
  v_ws := private.app_mcp_write_gate('web2_tg_sends_list');
  v_ready := private.app_tg_send_ready(v_ws, false);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_args ? 'job_id' then
    v_job := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'job_id', 36, false));
    if v_job is null or p_args ?| array['query', 'from', 'to', 'page'] then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
  end if;
  v_q := private.app_mcp_w_text(p_args, 'query', 64, false);
  v_from := private.app_tg_w_date(p_args, 'from');
  v_to := private.app_tg_w_date(p_args, 'to');
  if p_args ? 'page' then
    if pg_catalog.jsonb_typeof(p_args -> 'page') <> 'number' or (p_args ->> 'page') !~ '^[1-9][0-9]?$' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_page := (p_args ->> 'page')::integer;
  end if;
  if v_from is not null and v_to is not null and v_from > v_to then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  with picked as (
    select s.* from public.app_tg_sends s
     where s.workspace_id = v_ws
       and (v_job is null or s.id = v_job)
       and (v_q is null or pg_catalog.strpos(pg_catalog.lower(s.text), pg_catalog.lower(v_q)) > 0)
       and (v_from is null or (s.created_at at time zone 'Asia/Seoul')::date >= v_from)
       and (v_to is null or (s.created_at at time zone 'Asia/Seoul')::date <= v_to)
     order by s.created_at desc, s.id
     limit 21 offset (v_page - 1) * 20)
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'job_id', p.id, 'created_at', p.created_at, 'status', p.status, 'stop_reason', p.stop_reason,
           'text', case when v_job is null then pg_catalog.left(p.text, 300) else p.text end, 'text_chars', pg_catalog.char_length(p.text),
           'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('user_id', i.tg_user_id::text, 'name', i.name, 'username', i.username,
                            'status', i.status, 'reason', i.reason, 'detail', i.reason_detail, 'sent_at', i.sent_at) order by i.position)
                            from public.app_tg_send_items i where i.job_id = p.id and i.workspace_id = v_ws))
           order by p.created_at desc, p.id) filter (where p.rn <= 20), '[]'::jsonb),
         pg_catalog.count(*) > 20
    into v_rows, v_more
    from (select picked.*, pg_catalog.row_number() over (order by picked.created_at desc, picked.id) rn from picked) p;
  if v_job is not null and pg_catalog.jsonb_array_length(v_rows) = 0 then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  perform private.app_mcp_write_note(v_ws, 'web2_tg_sends_list', 'tg_send', v_job, null, 'read', null, null, null, null);
  return pg_catalog.jsonb_build_object('untrusted_text', true, 'records', v_rows, 'page', v_page, 'has_more', v_more);
end
$$;
revoke all on function private.app_mcp_w_tg_sends_list(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_sends_list(jsonb) to authenticated;

-- 묶음 도구 이름(고정 목록, 설계 12.6): 앞 넷 + 텔레그램 셋.
create or replace function private.app_mcp_write_ext_tools()
returns text[]
language sql
immutable
security invoker
set search_path = ''
as $$
  select array['web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set',
               'web2_tg_recipients_find', 'web2_tg_send', 'web2_tg_sends_list']::text[]
$$;
revoke all on function private.app_mcp_write_ext_tools() from public, anon, service_role;
grant execute on function private.app_mcp_write_ext_tools() to authenticated;

-- 묶음 갈래: 이름 고정 case, 동적 SQL 없음(설계 12.6·W15).
create or replace function private.app_mcp_write_ext(p_tool text, p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_tool = 'web2_ledger_add' then
    return private.app_mcp_w_ledger_add(p_args);
  elsif p_tool = 'web2_ledger_supersede' then
    return private.app_mcp_w_ledger_supersede(p_args);
  elsif p_tool = 'web2_call_edit' then
    return private.app_mcp_w_call_edit(p_args);
  elsif p_tool = 'web2_family_line_set' then
    return private.app_mcp_w_family_line_set(p_args);
  elsif p_tool = 'web2_tg_recipients_find' then
    return private.app_mcp_w_tg_find(p_args);
  elsif p_tool = 'web2_tg_send' then
    return private.app_mcp_w_tg_send(p_args);
  elsif p_tool = 'web2_tg_sends_list' then
    return private.app_mcp_w_tg_sends_list(p_args);
  end if;
  raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
end
$$;
revoke all on function private.app_mcp_write_ext(text, jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_write_ext(text, jsonb) to authenticated;

-- 쓰기 도구를 보여 줄지(참/거짓) + 텔레그램 보내기 도구를 보여 줄지(참/거짓). 예외·기록 없음.
create or replace function public.app_mcp_write_tools()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_c jsonb := private.app_mcp_write_check(false);
  v_ok boolean := coalesce(v_c ->> 'status', '') = 'ok';
begin
  return pg_catalog.jsonb_build_object('allowed', v_ok,
    'tg_send', v_ok and coalesce(private.app_tg_send_ready((v_c ->> 'workspace_id')::uuid, false) = 'ok', false));
end
$$;
revoke all on function public.app_mcp_write_tools() from public, anon, service_role;
grant execute on function public.app_mcp_write_tools() to authenticated;

-- 사용자 id(Edge가 Auth로 확인한 값) → owner 작업공간이 정확히 하나 + tg_send 허용이면 그 id, 아니면 null. 아무도 직접 못 부른다.
create function private.app_tg_send_user_ws(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when pg_catalog.count(*) = 1 then (pg_catalog.array_agg(m.workspace_id))[1] end
    from public.app_workspace_members m
   where p_user is not null and m.user_id = p_user and m.role = 'owner'
  having bool_and(exists (select 1 from public.app_operator_features f where f.workspace_id = m.workspace_id and f.feature = 'tg_send'))
$$;
revoke all on function private.app_tg_send_user_ws(uuid) from public, anon, authenticated, service_role;

-- ⑤ 화면 확인: 일반 로그인만(위임 열쇠는 거짓). 내가 owner인 작업공간이 하나이고 tg_send 허용이 있으면 참. 다른 값은 돌려주지 않는다.
-- 작업공간 표는 API 역할에 닫혀 있어, 부른 사람 자신(auth.uid())만 보는 DEFINER 도우미로 고른다(참/거짓만 씀).
create function private.app_tg_send_my_ws()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select private.app_tg_send_user_ws((select auth.uid()))
$$;
revoke all on function private.app_tg_send_my_ws() from public, anon, service_role;
grant execute on function private.app_tg_send_my_ws() to authenticated;

create function public.app_tg_send_login_check()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then
    return pg_catalog.jsonb_build_object('allowed', false);
  end if;
  return pg_catalog.jsonb_build_object('allowed', private.app_tg_send_my_ws() is not null);
end
$$;
revoke all on function public.app_tg_send_login_check() from public, anon, service_role;
grant execute on function public.app_tg_send_login_check() to authenticated;

-- ④ 서버 키(service_role) 전용 -----------------------------------------------------------------------------

-- 화면 길 상태: 허용·상태·표시 이름·연결 날짜 + (Edge만 쓰는) 암호문. 10분 지난 로그인 중 값은 버린다.
create function public.app_tg_send_session_get(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_user_ws(p_user);
  v_s public.app_tg_send_sessions%rowtype;
begin
  if v_ws is null then
    return pg_catalog.jsonb_build_object('allowed', false);
  end if;
  update public.app_tg_send_sessions s
     set status = 'off', pending_ct = null, pending_expires_at = null, updated_at = pg_catalog.now()
   where s.workspace_id = v_ws and s.status in ('pending_code', 'pending_password') and s.pending_expires_at <= pg_catalog.now();
  select s.* into v_s from public.app_tg_send_sessions s where s.workspace_id = v_ws;
  return pg_catalog.jsonb_build_object('allowed', true, 'status', coalesce(v_s.status, 'off'),
    'display_name', v_s.display_name, 'connected_at', v_s.connected_at, 'tg_user_id', v_s.tg_user_id::text,
    'session_ct', v_s.session_ct, 'pending_ct', v_s.pending_ct, 'pending_expires_at', v_s.pending_expires_at);
end
$$;
revoke all on function public.app_tg_send_session_get(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_session_get(uuid) to service_role;

-- 로그인 시작(텔레그램에 코드 요청 전에 부른다): 하루(서울 날짜) 5번. 연결돼 있으면 먼저 끊어야 한다.
create function public.app_tg_send_login_start(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_user_ws(p_user);
  v_day date := (pg_catalog.now() at time zone 'Asia/Seoul')::date;
  v_s public.app_tg_send_sessions%rowtype;
begin
  if v_ws is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  insert into public.app_tg_send_sessions(workspace_id) values (v_ws) on conflict (workspace_id) do nothing;
  select s.* into v_s from public.app_tg_send_sessions s where s.workspace_id = v_ws for update;
  if v_s.status = 'connected' then
    raise exception using errcode = 'PT409', message = 'ALREADY_CONNECTED';
  end if;
  if v_s.login_day = v_day and v_s.login_tries >= 5 then
    raise exception using errcode = 'PT429', message = 'LOGIN_LIMIT';
  end if;
  update public.app_tg_send_sessions s
     set login_tries = case when s.login_day = v_day then s.login_tries + 1 else 1 end, login_day = v_day,
         login_started_at = pg_catalog.now(), updated_at = pg_catalog.now()
   where s.workspace_id = v_ws;
  return pg_catalog.jsonb_build_object('ok', true);
end
$$;
revoke all on function public.app_tg_send_login_start(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_login_start(uuid) to service_role;

-- 로그인 중 단계 저장: 코드 기다림(시작 2분 안) → 2단계 비밀번호 기다림(코드 기다림 10분 안). 값은 암호문만, 10분 뒤 버림.
create function public.app_tg_send_login_pending(p_user uuid, p_status text, p_pending_ct text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_user_ws(p_user);
  v_n integer;
begin
  if v_ws is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  if p_status not in ('pending_code', 'pending_password') or p_pending_ct is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  update public.app_tg_send_sessions s
     set status = p_status, pending_ct = p_pending_ct, pending_expires_at = pg_catalog.now() + interval '10 minutes', updated_at = pg_catalog.now()
   where s.workspace_id = v_ws
     and ((p_status = 'pending_code' and s.status <> 'connected' and s.login_started_at > pg_catalog.now() - interval '2 minutes')
       or (p_status = 'pending_password' and s.status = 'pending_code' and s.pending_expires_at > pg_catalog.now()));
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception using errcode = '40001', message = 'LOGIN_EXPIRED';
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end
$$;
revoke all on function public.app_tg_send_login_pending(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_login_pending(uuid, text, text) to service_role;

-- 연결 끝: 로그인 중(10분 안)일 때만 세션 암호문·텔레그램 사용자 id·표시 이름을 남기고 로그인 중 값을 지운다.
create function public.app_tg_send_connect(p_user uuid, p_session_ct text, p_tg_user_id bigint, p_display_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_user_ws(p_user);
  v_at timestamptz;
begin
  if v_ws is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  if p_session_ct is null or p_tg_user_id is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  update public.app_tg_send_sessions s
     set status = 'connected', session_ct = p_session_ct, pending_ct = null, pending_expires_at = null,
         tg_user_id = p_tg_user_id, display_name = nullif(pg_catalog.btrim(p_display_name), ''), connected_at = pg_catalog.now(), updated_at = pg_catalog.now()
   where s.workspace_id = v_ws and s.status in ('pending_code', 'pending_password') and s.pending_expires_at > pg_catalog.now()
   returning s.connected_at into v_at;
  if v_at is null then
    raise exception using errcode = '40001', message = 'LOGIN_EXPIRED';
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'connected_at', v_at);
end
$$;
revoke all on function public.app_tg_send_connect(uuid, text, bigint, text) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_connect(uuid, text, bigint, text) to service_role;

-- 끊기(화면 [끊기], 텔레그램 쪽 logOut 뒤): 세션·로그인 중 값을 지우고 'off'로. 보낸 기록은 남긴다.
create function public.app_tg_send_disconnect(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_user_ws(p_user);
  v_n integer;
begin
  if v_ws is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  update public.app_tg_send_sessions s
     set status = 'off', session_ct = null, pending_ct = null, pending_expires_at = null, tg_user_id = null, display_name = null,
         connected_at = null, updated_at = pg_catalog.now()
   where s.workspace_id = v_ws and s.status <> 'off';
  get diagnostics v_n = row_count;
  return pg_catalog.jsonb_build_object('ok', true, 'was_on', v_n = 1);
end
$$;
revoke all on function public.app_tg_send_disconnect(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_disconnect(uuid) to service_role;

-- 세션 끊김(텔레그램이 AUTH_KEY_UNREGISTERED 등): 일 잡기·찾기 열기가 돌려준 작업공간만. 'off'로.
create function public.app_tg_send_session_lost(p_workspace uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  update public.app_tg_send_sessions s
     set status = 'off', session_ct = null, pending_ct = null, pending_expires_at = null, tg_user_id = null, display_name = null,
         connected_at = null, updated_at = pg_catalog.now()
   where s.workspace_id = p_workspace and s.status = 'connected';
  get diagnostics v_n = row_count;
  return pg_catalog.jsonb_build_object('ok', true, 'was_on', v_n = 1);
end
$$;
revoke all on function public.app_tg_send_session_lost(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_session_lost(uuid) to service_role;

-- 찾기 기록 한 줄 확인(2분 안·찾기 도구·아직 후보 없음·허용·연결). 작업공간은 그 기록에서.
create function private.app_tg_send_find_ws(p_find_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
begin
  select l.workspace_id into v_ws from public.app_mcp_write_log l
   where l.id = p_find_id and l.tool = 'web2_tg_recipients_find' and l.kind = 'tg_send' and l.action = 'find'
     and l.called_at > pg_catalog.now() - interval '2 minutes';
  if v_ws is null or exists (select 1 from public.app_tg_send_candidates c where c.find_id = p_find_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if not exists (select 1 from public.app_operator_features f where f.workspace_id = v_ws and f.feature = 'tg_send') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  if not exists (select 1 from public.app_tg_send_sessions s where s.workspace_id = v_ws and s.status = 'connected') then
    raise exception using errcode = 'PT403', message = 'TG_NOT_CONNECTED';
  end if;
  return v_ws;
end
$$;
revoke all on function private.app_tg_send_find_ws(uuid) from public, anon, authenticated, service_role;

create function public.app_tg_send_find_open(p_find_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_find_ws(p_find_id);
begin
  return pg_catalog.jsonb_build_object('workspace_id', v_ws,
    'session_ct', (select s.session_ct from public.app_tg_send_sessions s where s.workspace_id = v_ws));
end
$$;
revoke all on function public.app_tg_send_find_open(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_find_open(uuid) to service_role;

-- 후보 저장(10명까지): {user_id(숫자 글자), access_hash(부호 있는 숫자 글자 또는 null), name, username, last_chat_on, is_contact}.
create function public.app_tg_send_candidates_put(p_find_id uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_find_ws(p_find_id);
  v_n integer;
begin
  if pg_catalog.jsonb_typeof(p_rows) is distinct from 'array' or pg_catalog.jsonb_array_length(p_rows) > 10
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_rows) e
                 where pg_catalog.jsonb_typeof(e) <> 'object'
                    or exists (select 1 from pg_catalog.jsonb_object_keys(e) k where k not in ('user_id', 'access_hash', 'name', 'username', 'last_chat_on', 'is_contact'))
                    or pg_catalog.jsonb_typeof(e -> 'user_id') is distinct from 'string' or (e ->> 'user_id') !~ '^[1-9][0-9]{0,15}$'
                    or (e ? 'access_hash' and pg_catalog.jsonb_typeof(e -> 'access_hash') <> 'null'
                        and (pg_catalog.jsonb_typeof(e -> 'access_hash') <> 'string' or (e ->> 'access_hash') !~ '^-?[0-9]{1,19}$'))
                    or pg_catalog.jsonb_typeof(e -> 'name') is distinct from 'string'
                    or (e ? 'username' and pg_catalog.jsonb_typeof(e -> 'username') not in ('string', 'null'))
                    or (e ? 'last_chat_on' and pg_catalog.jsonb_typeof(e -> 'last_chat_on') <> 'null'
                        and (pg_catalog.jsonb_typeof(e -> 'last_chat_on') <> 'string' or (e ->> 'last_chat_on') !~ '^\d{4}-\d{2}-\d{2}$'))
                    or (e ? 'is_contact' and pg_catalog.jsonb_typeof(e -> 'is_contact') <> 'boolean')) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  delete from public.app_tg_send_candidates c where c.workspace_id = v_ws and c.found_at < pg_catalog.now() - interval '60 minutes';
  begin
    insert into public.app_tg_send_candidates(workspace_id, find_id, tg_user_id, access_hash, name, username, last_chat_on, is_contact)
    select v_ws, p_find_id, (e ->> 'user_id')::bigint, (e ->> 'access_hash')::numeric::bigint, pg_catalog.btrim(e ->> 'name'),
           nullif(e ->> 'username', ''), (e ->> 'last_chat_on')::date, coalesce((e ->> 'is_contact')::boolean, false)
      from pg_catalog.jsonb_array_elements(p_rows) e;
  exception when check_violation or unique_violation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end;
  get diagnostics v_n = row_count;
  return pg_catalog.jsonb_build_object('ok', true, 'count', v_n);
end
$$;
revoke all on function public.app_tg_send_candidates_put(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_candidates_put(uuid, jsonb) to service_role;

-- 일 잡기: 줄 선 지 2분 안의 일만 '보내는 중'으로(작업공간마다 하나는 줄 세울 때 이미 지킴). 허용·연결이 없으면 멈춘 일로 끝내고 알린다.
create function public.app_tg_send_claim(p_job uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.app_tg_sends%rowtype;
  v_ct text;
  v_why text;
begin
  select s.* into v_s from public.app_tg_sends s where s.id = p_job for update;
  if v_s.id is null or v_s.status <> 'queued' or v_s.created_at <= pg_catalog.now() - interval '2 minutes' then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if not exists (select 1 from public.app_operator_features f where f.workspace_id = v_s.workspace_id and f.feature = 'tg_send') then
    v_why := 'NOT_ALLOWED';
  else
    select ss.session_ct into v_ct from public.app_tg_send_sessions ss where ss.workspace_id = v_s.workspace_id and ss.status = 'connected';
    if v_ct is null then
      v_why := 'TG_NOT_CONNECTED';
    end if;
  end if;
  if v_why is not null then
    update public.app_tg_send_items i set status = 'skipped', reason = 'TG_NOT_CONNECTED' where i.job_id = v_s.id and i.status = 'queued';
    update public.app_tg_sends s set status = 'stopped', stop_reason = 'TG_NOT_CONNECTED', finished_at = pg_catalog.now() where s.id = v_s.id;
    return pg_catalog.jsonb_build_object('ok', false, 'reason', v_why);
  end if;
  update public.app_tg_sends s set status = 'sending', claimed_at = pg_catalog.now() where s.id = v_s.id;
  return pg_catalog.jsonb_build_object('ok', true, 'job_id', v_s.id, 'workspace_id', v_s.workspace_id, 'text', v_s.text, 'session_ct', v_ct,
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'user_id', i.tg_user_id::text, 'name', i.name,
               'access_hash', (select c.access_hash::text from public.app_tg_send_candidates c
                                where c.workspace_id = v_s.workspace_id and c.tg_user_id = i.tg_user_id order by c.found_at desc limit 1))
               order by i.position)
               from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'queued'), '[]'::jsonb));
end
$$;
revoke all on function public.app_tg_send_claim(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_claim(uuid) to service_role;

-- 사람 한 명 결과: 보내는 중인 일의 줄 선 사람만. 보냄은 메시지 id, 실패·건너뜀은 이유 코드(+ 텔레그램 오류 이름).
create function public.app_tg_send_item_done(p_item uuid, p_status text, p_reason text, p_detail text, p_message_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if p_status not in ('sent', 'failed', 'skipped') or (p_status = 'sent') <> (p_message_id is not null) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  begin
    update public.app_tg_send_items i
       set status = p_status, reason = case when p_status = 'sent' then null else p_reason end,
           reason_detail = case when p_status = 'sent' then null else p_detail end,
           sent_at = case when p_status = 'sent' then pg_catalog.now() end, tg_message_id = p_message_id
      from public.app_tg_sends s
     where i.id = p_item and s.id = i.job_id and i.status = 'queued' and s.status = 'sending';
  exception when check_violation then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end
$$;
revoke all on function public.app_tg_send_item_done(uuid, text, text, text, bigint) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_item_done(uuid, text, text, text, bigint) to service_role;

-- 일 끝내기: done은 남은 사람이 없을 때만. stopped는 남은 사람을 '보내지 않음'(STOPPED 또는 TG_NOT_CONNECTED·INTERRUPTED)으로.
create function public.app_tg_send_finish(p_job uuid, p_status text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_left integer;
begin
  select s.status into v_status from public.app_tg_sends s where s.id = p_job for update;
  if v_status is distinct from 'sending' then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  select pg_catalog.count(*) into v_left from public.app_tg_send_items i where i.job_id = p_job and i.status = 'queued';
  if p_status = 'done' and p_reason is null and v_left = 0 then
    update public.app_tg_sends s set status = 'done', finished_at = pg_catalog.now() where s.id = p_job;
  elsif p_status = 'stopped' and p_reason in ('TG_BLOCKED', 'TG_NOT_CONNECTED', 'INTERRUPTED', 'STOPPED', 'ERROR') then
    update public.app_tg_send_items i
       set status = 'skipped', reason = case when p_reason in ('TG_NOT_CONNECTED', 'INTERRUPTED') then p_reason else 'STOPPED' end
     where i.job_id = p_job and i.status = 'queued';
    update public.app_tg_sends s set status = 'stopped', stop_reason = p_reason, finished_at = pg_catalog.now() where s.id = p_job;
  else
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'skipped', case when p_status = 'stopped' then v_left else 0 end);
end
$$;
revoke all on function public.app_tg_send_finish(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_finish(uuid, text, text) to service_role;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261215030000', 'tg_send_db', array['TGSEND PR2: operator feature key tg_send (17 to 18, no allow row); new RLS tables app_tg_send_sessions and app_tg_send_candidates (no policies, no API role grants), app_tg_sends and app_tg_send_items (owner select plus restrictive tg_send feature select, writes only through functions); Claude write bundle tools web2_tg_recipients_find, web2_tg_send, web2_tg_sends_list through private.app_mcp_write_ext behind the existing gate plus tg_send and connected session checks (60 minute candidates, 20 per send, 50 per Seoul day, one active job, 10 minute duplicate guard); app_mcp_write_tools adds tg_send flag; screen check app_tg_send_login_check (normal login only); service_role-only session, login, find, candidate, claim, item and finish functions; app_mcp_write_log checks add the three tools, kind tg_send and actions find and send; no anon or PUBLIC grant, no RLS weakening, no collab path, no L1 change']);
commit;
