begin;
-- TG-수집함찾기 ② DB(설계 docs/design/telegram-archive-search.md 3·4·5·6절). 사용자 결정(2026-12-01 15:29): T0 텔레그램을 Claude 읽기 연결로 연다,
-- T1 1차 메시지 글 + 첨부 이름·2차 문서 글자·사진은 나중, T2 Web2 서버 표에 매시 이어 붙임, T3 드라이브 원본 링크를 준다,
-- T4 전화번호는 가리지 않는다(주민등록번호·카드·계좌 모양만 늘 가림).
-- 무엇:
--   새 표 public.app_tg_archive_messages(메시지 한 개 = 한 줄: 방 번호·방 표시 이름·메시지 번호·시각·보낸 이 해시·글 4,000자·답장/전달/묶음·첨부 이름·종류·Drive id·md5)
--     와 public.app_tg_archive_files(같은 문서 여러 벌은 md5 한 줄: 대표 Drive id·글자 12,000자·상태 4칸 — 글자 채우기는 다음 단계 ⑤).
--     RLS 켬. authenticated는 select만(소유자 정책 + 운영자 기능 telegram restrictive 정책 — app_feed_items와 같은 모양).
--     service_role(Edge collector-feed ?action=archive)은 칸 단위 insert + 중복 확인 칸 읽기, 문서 표는 글자 4칸 update(⑤용)만. anon·PUBLIC 권한 없음.
--     넣기·고치기 트리거 private.app_tg_archive_guard(): 운영자 기능 telegram이 없는 작업공간에는 어떤 역할로도 줄을 넣지 못한다(기존 trg_op_feature_guard와 같은 규칙).
--   설정 표 app_mcp_settings에 영역 칸 area_telegram(기본 켬) — 화면(일반 로그인)만 고친다(3판 영역 칸과 같은 칸 단위 고치기 권한·기존 정책).
--   기록 표 app_mcp_read_log 도구 이름 검사 17개 → 19개(web2_tg_search·web2_tg_get).
--   문지기 private.app_mcp_gate 교체(같은 이름·인자·DEFINER·권한, 3판 본문 + 텔레그램 영역: 운영자 기능 telegram·영역 스위치·앱 잠금 '텔레그램').
--   도우미 private.app_mcp_locked_areas 교체(잠금 영역 이름에 telegram 더함, 같은 DEFINER·실행권 없음).
--   도우미 private.app_mcp_tg_mask(가림)·app_mcp_tg_rx(낱말 → 띄어쓰기 무시 정규식)·app_mcp_tg_hit·app_mcp_tg_excerpt(INVOKER).
--   읽기 함수 public.app_mcp_tg_search·app_mcp_tg_get(INVOKER, authenticated만) — 입구 mcp-read 도구 web2_tg_search·web2_tg_get과 1:1.
-- 가림(결정 T4): Claude로 나가는 발췌·본문에서 주민등록번호·카드 번호·계좌 번호처럼 보이는 숫자는 ****** 로 바꾼다. 전화번호는 그대로 둔다. 저장은 원문 그대로(소유자 전용).
-- 보안(AGENTS.md 3절): 기존 표·정책·권한·자료는 넓히지 않는다. 읽기 함수는 INVOKER + search_path '' 라서 기존 owner RLS와 운영자 기능 restrictive 정책이 그대로 걸린다.
--   작업공간·사용자 값은 입력으로 받지 않는다(문지기가 위임 열쇠에서 정함). 텔레그램 표는 어떤 묶음 공유(app_collab_*)로도 열리지 않는다.
-- 요청 전 함수(L1)의 허용 이름 목록은 SQL Editor 파일 docs/ops/mcp-claude-tg-guard.*.sql로 넓힌다(app_mcp_tg_search·app_mcp_tg_get 둘만).
-- 짝: docs/20261201153000_tg_archive.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261201153000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261127120000' and name = 'mcp_claude_read_areas') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261029090000' and name = 'operator_features') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261026190000' and name = 'tg_sender_names') <> 1
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_tg_senders') is null
     or to_regclass('public.app_operator_features') is null
     or to_regclass('public.app_tg_archive_messages') is not null
     or to_regclass('public.app_tg_archive_files') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_mcp_gate(text)') and prosecdef)
     or pg_get_functiondef(to_regprocedure('private.app_mcp_gate(text)')) like '%web2_tg_%'
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_mcp_locked_areas()') and prosecdef)
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and prosecdef)
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or to_regprocedure('private.app_mcp_gate_done(text,integer,integer)') is null
     or to_regprocedure('private.app_mcp_clip(text,integer)') is null
     or to_regprocedure('private.app_mcp_arg(text,integer)') is null
     or to_regprocedure('private.app_mcp_page(text,integer)') is null
     or exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.app_mcp_settings') and a.attname = 'area_telegram' and not a.attisdropped)
     or (select count(*) from pg_attribute a where a.attrelid = to_regclass('public.app_mcp_settings') and not a.attisdropped and a.attname like 'area\_%') <> 5
     or (select count(*) from pg_constraint c where c.conrelid = to_regclass('public.app_mcp_read_log') and c.conname = 'app_mcp_read_log_tool_check') <> 1
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname in ('public', 'private')
                   and p.proname in ('app_tg_archive_guard', 'app_mcp_tg_mask', 'app_mcp_tg_rx', 'app_mcp_tg_hit', 'app_mcp_tg_excerpt',
                     'app_mcp_tg_search', 'app_mcp_tg_get'))
     or (select count(*) from (values ('sender_key'), ('name'), ('auto_name'), ('is_self'), ('workspace_id')) v(c)
          join pg_attribute a on a.attrelid = to_regclass('public.app_tg_senders') and a.attname = v.c and not a.attisdropped) <> 5 then
    raise exception 'TG_ARCHIVE_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 표 ---------------------------------------------------------------------------------------------

-- 메시지 한 개 = 한 줄. 글·방 이름·첨부 이름은 바깥(단체방)에서 온 글이다 — 읽는 쪽은 값으로만 다룬다.
-- room_key: 수집기 방 폴더 이름 앞 번호(app_feed_items.room_key와 같은 모양). sender_key: 앱 스크립트가 HMAC으로 바꾼 값(app_tg_senders.sender_key와 같은 모양).
-- drive_file_id: 첨부(없으면 메시지 JSON) Drive id. 링크는 읽기 함수가 고정 모양으로만 만든다.
create table public.app_tg_archive_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  room_key text not null,
  room_label text not null,
  message_id bigint not null,
  sent_at timestamptz not null,
  day date not null,
  sender_key text,
  body text,
  reply_to bigint,
  forwarded boolean not null default false,
  grouped_id bigint,
  file_name text,
  file_kind text,
  drive_file_id text,
  md5 text,
  created_at timestamptz not null default now(),
  constraint app_tg_archive_messages_room_key_check check (room_key ~ '^[A-Za-z0-9_.:-]{1,100}$'),
  constraint app_tg_archive_messages_room_label_check check (char_length(btrim(room_label)) between 1 and 80 and room_label !~ '[[:cntrl:]]'),
  constraint app_tg_archive_messages_message_id_check check (message_id > 0),
  constraint app_tg_archive_messages_sender_key_check check (sender_key is null or sender_key ~ '^[0-9a-f]{16,32}$'),
  constraint app_tg_archive_messages_body_check check (body is null or (char_length(body) between 1 and 4000 and body !~ '[\u0001-\u0008\u000b-\u001f\u007f]')),
  constraint app_tg_archive_messages_reply_check check ((reply_to is null or reply_to > 0) and (grouped_id is null or grouped_id <> 0)),
  constraint app_tg_archive_messages_file_name_check check (file_name is null or (char_length(btrim(file_name)) between 1 and 200 and file_name !~ '[[:cntrl:]]')),
  constraint app_tg_archive_messages_file_kind_check check ((file_kind is null) = (file_name is null) and (file_kind is null or file_kind in ('photo', 'doc', 'video', 'audio', 'other'))),
  constraint app_tg_archive_messages_drive_check check (drive_file_id is null or drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  constraint app_tg_archive_messages_md5_check check (md5 is null or (md5 ~ '^[0-9a-f]{32}$' and file_kind = 'doc')),
  constraint app_tg_archive_messages_content_check check (body is not null or file_name is not null),
  -- 같은 메시지는 한 번만(수정된 메시지는 처음 것 유지 — 기존 소식 흐름과 같음).
  constraint app_tg_archive_messages_once_key unique (workspace_id, room_key, message_id)
);
create index app_tg_archive_messages_day_idx on public.app_tg_archive_messages(workspace_id, day desc, sent_at desc);
create index app_tg_archive_messages_md5_idx on public.app_tg_archive_messages(workspace_id, md5) where md5 is not null;

-- 문서 첨부 글자(2차, ⑤에서 채움). 같은 내용(md5)은 한 줄 — 방마다 다시 읽지 않는다.
create table public.app_tg_archive_files (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  md5 text not null,
  drive_file_id text not null,
  text text,
  text_status text not null default 'pending',
  text_error text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint app_tg_archive_files_pkey primary key (workspace_id, md5),
  constraint app_tg_archive_files_md5_check check (md5 ~ '^[0-9a-f]{32}$'),
  constraint app_tg_archive_files_drive_check check (drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  constraint app_tg_archive_files_text_check check (text is null or char_length(text) between 1 and 12000),
  constraint app_tg_archive_files_status_check check (text_status in ('pending', 'ready', 'error', 'skip') and (text_status = 'ready') = (text is not null)),
  constraint app_tg_archive_files_error_check check (text_error is null or (text_error ~ '^[A-Z0-9_]{1,40}$' and text_status = 'error'))
);
create index app_tg_archive_files_pending_idx on public.app_tg_archive_files(workspace_id, created_at) where text_status = 'pending';

alter table public.app_tg_archive_messages enable row level security;
alter table public.app_tg_archive_files enable row level security;
revoke all on table public.app_tg_archive_messages from public, anon, authenticated, service_role;
revoke all on table public.app_tg_archive_files from public, anon, authenticated, service_role;
grant select on table public.app_tg_archive_messages to authenticated;
grant select on table public.app_tg_archive_files to authenticated;
grant insert (workspace_id, room_key, room_label, message_id, sent_at, day, sender_key, body, reply_to, forwarded, grouped_id,
  file_name, file_kind, drive_file_id, md5) on table public.app_tg_archive_messages to service_role;
grant select (workspace_id, room_key, message_id) on table public.app_tg_archive_messages to service_role;
grant insert (workspace_id, md5, drive_file_id) on table public.app_tg_archive_files to service_role;
grant select (workspace_id, md5, drive_file_id, text_status, read_at, created_at) on table public.app_tg_archive_files to service_role;
grant update (text, text_status, text_error, read_at) on table public.app_tg_archive_files to service_role;
create policy tg_archive_messages_owner_read on public.app_tg_archive_messages for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
create policy tg_archive_messages_feature_read on public.app_tg_archive_messages as restrictive for select to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'telegram'));
create policy tg_archive_files_owner_read on public.app_tg_archive_files for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
create policy tg_archive_files_feature_read on public.app_tg_archive_files as restrictive for select to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'telegram'));

-- 넣기·고치기 길목: 운영자 기능 telegram이 허용된 작업공간만(서버 키 수집기 포함). 기존 private.app_operator_feature_guard와 같은 규칙.
create function private.app_tg_archive_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.app_operator_features f where f.workspace_id = new.workspace_id and f.feature = 'telegram') then
    raise exception using errcode = '42501', message = 'OPERATOR_FEATURE_REQUIRED';
  end if;
  return new;
end
$$;
revoke all on function private.app_tg_archive_guard() from public, anon, authenticated, service_role;

create trigger trg_tg_archive_guard before insert or update on public.app_tg_archive_messages
  for each row execute function private.app_tg_archive_guard();
create trigger trg_tg_archive_guard before insert or update on public.app_tg_archive_files
  for each row execute function private.app_tg_archive_guard();

-- 설정·기록 표 ------------------------------------------------------------------------------------

alter table public.app_mcp_settings
  add column area_telegram boolean not null default true;
grant update (area_telegram) on table public.app_mcp_settings to authenticated;

alter table public.app_mcp_read_log drop constraint app_mcp_read_log_tool_check;
alter table public.app_mcp_read_log add constraint app_mcp_read_log_tool_check check (tool in ('web2_org_status', 'web2_business_reports', 'web2_project_status',
  'ledger_search', 'ledger_get', 'web2_notes_search', 'google_where',
  'web2_day_list', 'web2_day_get', 'web2_calls_list', 'web2_call_get', 'web2_recordings_list', 'web2_recording_get',
  'web2_basket_search', 'web2_basket_get', 'web2_family_list', 'web2_family_get',
  'web2_tg_search', 'web2_tg_get'));

-- 문지기·잠금 도우미 교체 ---------------------------------------------------------------------------

-- 내 앱 잠금(비밀번호 잠금) 영역 중 일기·통화·텔레그램. 같은 이름·DEFINER·실행권 없음(문지기만 부름). 비밀번호 칸은 읽지 않는다.
create or replace function private.app_mcp_locked_areas()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select pg_catalog.array_agg(x order by x) from public.app_feature_locks l cross join lateral pg_catalog.unnest(l.features) x
                    where l.user_id = (select auth.uid()) and x in ('diary', 'calls', 'telegram')), '{}'::text[])
$$;
revoke all on function private.app_mcp_locked_areas() from public, anon, authenticated, service_role;

-- 문지기 교체. 3판 검사(1~6) 한 줄도 빼지 않고, 텔레그램 영역(운영자 기능 telegram·영역 스위치 area_telegram·앱 잠금 telegram)만 더한다.
create or replace function private.app_mcp_gate(p_tool text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_claims jsonb := coalesce((select auth.jwt()), '{}'::jsonb);
  v_client text;
  v_session text;
  v_owned integer;
  v_ws uuid;
  v_enabled boolean;
  v_allowed text;
  v_revoked timestamptz;
  v_started timestamptz;
  v_area text;
  v_area_on boolean;
  v_s public.app_mcp_settings%rowtype;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  v_client := coalesce(v_claims ->> 'client_id', '');
  v_session := coalesce(v_claims ->> 'session_id', '');
  if p_tool is null or p_tool not in ('web2_org_status', 'web2_business_reports', 'web2_project_status',
      'ledger_search', 'ledger_get', 'web2_notes_search', 'google_where',
      'web2_day_list', 'web2_day_get', 'web2_calls_list', 'web2_call_get', 'web2_recordings_list', 'web2_recording_get',
      'web2_basket_search', 'web2_basket_get', 'web2_family_list', 'web2_family_get',
      'web2_tg_search', 'web2_tg_get') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 1. 로그인 + OAuth 클라이언트 열쇠(일반 Web2 로그인 열쇠는 client_id가 없어 거절).
  if v_uid is null or v_client = '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 2. 부른 사람이 owner인 작업공간이 정확히 하나. 작업공간은 이 결과만 쓴다.
  select pg_catalog.count(*)::integer, (pg_catalog.array_agg(m.workspace_id))[1] into v_owned, v_ws
    from public.app_workspace_members m
   where m.user_id = v_uid and m.role = 'owner';
  if v_owned <> 1 or v_ws is null or not private.app_is_workspace_owner(v_ws) then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 1(이어서). 허용 클라이언트와 같은지. 설정 행을 잠가 같은 작업공간의 동시 호출을 한 줄로 세운다(상한 셈이 겹치지 않게).
  select s.* into v_s
    from public.app_mcp_settings s
   where s.workspace_id = v_ws
     for update;
  v_enabled := v_s.enabled;
  v_allowed := v_s.allowed_client_id;
  v_revoked := v_s.revoked_before;
  if v_s.workspace_id is null or v_allowed is null or v_allowed <> v_client then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 3. 스위치.
  if v_enabled is not true then
    raise exception using errcode = 'PT403', message = 'DISCONNECTED';
  end if;
  -- 4. [모든 연결 끊기]: 열쇠의 로그인 세션이 그 시각 뒤에 만들어졌어야 한다.
  if v_revoked is not null then
    if v_session !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception using errcode = 'PT403', message = 'DISCONNECTED';
    end if;
    select se.created_at into v_started
      from auth.sessions se
     where se.id = v_session::uuid and se.user_id = v_uid;
    if v_started is null or v_started <= v_revoked then
      raise exception using errcode = 'PT403', message = 'DISCONNECTED';
    end if;
  end if;
  -- 4-1(3판, TG-수집함찾기 ② 텔레그램 더함). 영역 도구: 영역 스위치·운영자 기능·앱 잠금.
  v_area := case
    when p_tool in ('web2_day_list', 'web2_day_get') then 'diary'
    when p_tool in ('web2_calls_list', 'web2_call_get') then 'calls'
    when p_tool in ('web2_recordings_list', 'web2_recording_get') then 'recordings'
    when p_tool in ('web2_basket_search', 'web2_basket_get') then 'basket'
    when p_tool in ('web2_family_list', 'web2_family_get') then 'family'
    when p_tool in ('web2_tg_search', 'web2_tg_get') then 'telegram'
  end;
  if v_area is not null then
    if (v_area = 'calls' and not private.app_workspace_has_feature(v_ws, 'calls'))
       or (v_area = 'family' and not private.app_workspace_has_feature(v_ws, 'family'))
       or (v_area = 'telegram' and not private.app_workspace_has_feature(v_ws, 'telegram')) then
      raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
    end if;
    v_area_on := case v_area
      when 'diary' then v_s.area_diary when 'calls' then v_s.area_calls when 'recordings' then v_s.area_recordings
      when 'basket' then v_s.area_basket when 'family' then v_s.area_family when 'telegram' then v_s.area_telegram end;
    if v_area_on is not true or v_area = any (private.app_mcp_locked_areas()) then
      raise exception using errcode = 'PT403', message = 'AREA_OFF';
    end if;
  end if;
  -- 5. 상한: 최근 1분 20번 미만, 오늘(KST) 300번 미만(통과한 호출만 센다).
  if (select pg_catalog.count(*) from public.app_mcp_read_log l
       where l.workspace_id = v_ws and l.status = 'ok' and l.called_at > pg_catalog.now() - interval '1 minute') >= 20
     or (select pg_catalog.count(*) from public.app_mcp_read_log l
       where l.workspace_id = v_ws and l.status = 'ok' and l.called_at >= v_day_start) >= 300 then
    raise exception using errcode = 'PT429', message = 'RATE_LIMITED';
  end if;
  -- 6. 기록 1행(실패하면 읽기도 실패).
  insert into public.app_mcp_read_log(workspace_id, tool, status) values (v_ws, p_tool, 'ok');
  return v_ws;
end
$$;
revoke all on function private.app_mcp_gate(text) from public, anon, service_role;
grant execute on function private.app_mcp_gate(text) to authenticated;

-- 도우미(INVOKER, authenticated만 — 읽기 함수 안에서만 쓴다) ----------------------------------------------

-- 가림(결정 T4). 주민등록번호 모양(생년월일 6자리 + 1~8로 시작하는 7자리), 카드 번호 모양(4·4·4·3~4자리), 12~19자리 숫자 덩어리,
-- 계좌 번호 모양(숫자 묶음 3~4개를 -로 이은 것, 숫자 10~16개)을 ****** 로 바꾼다. 전화번호(0으로 시작하는 2~3·3~4·4자리, +82 붙은 것)는 그대로 둔다.
-- 사업자등록번호(3-2-5)처럼 계좌와 모양이 같은 숫자도 가려진다(넓게 가리는 쪽).
create function private.app_mcp_tg_mask(p_text text)
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  v text := p_text;
  m text;
begin
  if v is null or v !~ '[0-9]' then
    return v;
  end if;
  v := pg_catalog.regexp_replace(v, '(?<![0-9])[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])[ -]?[1-8][0-9]{6}(?![0-9])', '******', 'g');
  v := pg_catalog.regexp_replace(v, '(?<![0-9])[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{3,4}(?![0-9])', '******', 'g');
  v := pg_catalog.regexp_replace(v, '(?<![0-9])[0-9]{12,19}(?![0-9])', '******', 'g');
  for m in
    select x[1] from pg_catalog.regexp_matches(v, '(?<![0-9+-])([0-9]{2,6}(?:-[0-9]{2,7}){2,3})(?![0-9-])', 'g') as x
  loop
    if m !~ '^0[0-9]{1,2}-[0-9]{3,4}-[0-9]{4}$' and m !~ '^82-1[0-9]-[0-9]{3,4}-[0-9]{4}$'
       and pg_catalog.char_length(pg_catalog.regexp_replace(m, '[^0-9]', '', 'g')) between 10 and 16 then
      v := pg_catalog.replace(v, m, '******');
    end if;
  end loop;
  return v;
end
$$;
revoke all on function private.app_mcp_tg_mask(text) from public, anon, service_role;
grant execute on function private.app_mcp_tg_mask(text) to authenticated;

-- 찾는 말 → 낱말마다 '글자 사이 띄어쓰기는 있어도 없어도 됨' 정규식(최대 6개). 전체 검색(20261126180000_search_space_insensitive)과 같은 규칙.
create function private.app_mcp_tg_rx(p_query text)
returns text[]
language sql
immutable
security invoker
set search_path = ''
as $$
  select coalesce((
    select pg_catalog.array_agg((
        select pg_catalog.string_agg(pg_catalog.regexp_replace(c, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g'), '\s*' order by i)
          from pg_catalog.string_to_table(d.w, null) with ordinality as y(c, i)) order by d.o)
      from (select x.w, pg_catalog.min(x.o) as o
              from pg_catalog.unnest(pg_catalog.regexp_split_to_array(pg_catalog.btrim(coalesce(p_query, '')), '\s+')) with ordinality as x(w, o)
             where x.w <> '' group by x.w order by pg_catalog.min(x.o) limit 6) d), '{}'::text[])
$$;
revoke all on function private.app_mcp_tg_rx(text) from public, anon, service_role;
grant execute on function private.app_mcp_tg_rx(text) to authenticated;

-- 낱말 정규식이 모두 맞나(대소문자 무시). 글이 없거나 낱말이 없으면 거짓.
create function private.app_mcp_tg_hit(p_hay text, p_rx text[])
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select p_hay is not null and pg_catalog.cardinality(coalesce(p_rx, '{}'::text[])) > 0
     and not exists (select 1 from pg_catalog.unnest(p_rx) r where not (p_hay ~* r))
$$;
revoke all on function private.app_mcp_tg_hit(text, text[]) from public, anon, service_role;
grant execute on function private.app_mcp_tg_hit(text, text[]) to authenticated;

-- 발췌: 가린 글에서 처음 걸린 낱말 앞뒤로 p_len자(한 줄로). 걸린 낱말이 없으면 앞에서부터.
create function private.app_mcp_tg_excerpt(p_text text, p_rx text[], p_len integer)
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  v text := private.app_mcp_tg_mask(p_text);
  v_len integer := greatest(20, least(coalesce(p_len, 160), 400));
  v_pos integer;
  v_start integer;
begin
  if v is null then
    return null;
  end if;
  select coalesce(pg_catalog.min(nullif(pg_catalog.regexp_instr(v, r, 1, 1, 0, 'i'), 0)), 1) into v_pos
    from pg_catalog.unnest(coalesce(p_rx, '{}'::text[])) r;
  v_start := greatest(1, coalesce(v_pos, 1) - v_len / 3);
  return nullif(case when v_start > 1 then '…' else '' end
    || coalesce(private.app_mcp_clip(pg_catalog.substr(v, v_start, v_len), v_len), '')
    || case when v_start + v_len <= pg_catalog.char_length(v) then '…' else '' end, '');
end
$$;
revoke all on function private.app_mcp_tg_excerpt(text, text[], integer) from public, anon, service_role;
grant execute on function private.app_mcp_tg_excerpt(text, text[], integer) to authenticated;

-- 읽기 함수 ---------------------------------------------------------------------------------------
-- 검사 순서(3판과 같음): 입력 검사(BAD_INPUT, 셈에 안 들어감) → 문지기 → 읽기 → 건수 기록. "없음"은 빈 records.
-- 보낸 이: 사용자가 붙인 이름 → 자동 이름 → 나(내가 보낸 것) → '보낸 이 A'(이 결과 안에서만 쓰는 글자). 전화번호·텔레그램 id는 없다.
-- drive_url: 서버가 https://drive.google.com/file/d/<id>/view 모양으로만 만든다(결정 T3).

-- web2_tg_search: 텔레그램 수집함 찾기. 낱말 모두 포함(띄어쓰기 무시), 방 이름 일부·기간(최대 366일, 기본 최근 90일)·종류로 거른다.
-- hit: message(글)·file_name(첨부 이름)·doc_text(첨부 문서 글자, ⑤ 뒤). 발췌 160자(가림). 최신 순, 최대 30건.
create function public.app_mcp_tg_search(p_query text, p_room text default null, p_from date default null, p_to date default null,
  p_kind text default 'all', p_limit integer default 15)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_q text := private.app_mcp_arg(p_query, 100);
  v_room text := private.app_mcp_arg(p_room, 50);
  v_kind text := coalesce(private.app_mcp_arg(p_kind, 10), 'all');
  v_limit integer := coalesce(p_limit, 15);
  v_to date := coalesce(p_to, (pg_catalog.now() at time zone 'Asia/Seoul')::date);
  v_from date := coalesce(p_from, coalesce(p_to, (pg_catalog.now() at time zone 'Asia/Seoul')::date) - 89);
  v_rx text[] := private.app_mcp_tg_rx(private.app_mcp_arg(p_query, 100));
  v_ws uuid;
  v_records jsonb;
  v_total integer;
begin
  if v_q is null or pg_catalog.cardinality(v_rx) = 0 or v_limit < 1 or v_limit > 30
     or v_kind not in ('all', 'message', 'file', 'doc_text') or v_from > v_to or v_to - v_from > 365 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ws := private.app_mcp_gate('web2_tg_search');
  with base as (
    select m.id, m.room_label, m.sent_at, m.sender_key, m.body, m.file_name, m.drive_file_id, m.md5
      from public.app_tg_archive_messages m
     where m.workspace_id = v_ws and m.day between v_from and v_to
       and (v_room is null or pg_catalog.strpos(pg_catalog.lower(m.room_label), pg_catalog.lower(v_room)) > 0)
  ), found as (
    select b.*, case
        when v_kind in ('all', 'message') and private.app_mcp_tg_hit(b.body, v_rx) then 'message'
        when v_kind in ('all', 'file') and private.app_mcp_tg_hit(b.file_name, v_rx) then 'file_name'
        when v_kind in ('all', 'doc_text') and b.md5 is not null and exists (
          select 1 from public.app_tg_archive_files f
           where f.workspace_id = v_ws and f.md5 = b.md5 and f.text_status = 'ready' and private.app_mcp_tg_hit(f.text, v_rx)) then 'doc_text'
      end as hit
      from base b
  ), top as (
    select f.* from found f where f.hit is not null order by f.sent_at desc, f.id limit v_limit
  ), known as (
    select t.*, coalesce(nullif(s.name, ''), nullif(s.auto_name, '')) as named, coalesce(s.is_self, false) as is_self
      from top t
      left join public.app_tg_senders s on s.workspace_id = v_ws and s.sender_key = t.sender_key
  ), letters as (
    select k.sender_key, pg_catalog.row_number() over (order by pg_catalog.min(k.sent_at), k.sender_key) as letter
      from known k where k.named is null and not k.is_self and k.sender_key is not null group by k.sender_key
  ), named as (
    select k.*, l.letter from known k left join letters l on l.sender_key = k.sender_key
  )
  select (select pg_catalog.count(*)::integer from found f where f.hit is not null),
         coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'type', 'tg_message',
             'message_ref', 'tg_' || pg_catalog.replace(n.id::text, '-', ''),
             'date', pg_catalog.to_char(n.sent_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
             'time', pg_catalog.to_char(n.sent_at at time zone 'Asia/Seoul', 'HH24:MI'),
             'room', private.app_mcp_clip(n.room_label, 80),
             'sender', case when n.is_self then '나' when n.named is not null then private.app_mcp_clip(n.named, 40)
                            when n.letter is null or n.letter > 26 then '보낸 이' else '보낸 이 ' || pg_catalog.chr(64 + n.letter::integer) end,
             'hit', n.hit,
             'excerpt', case n.hit
                 when 'doc_text' then '[문서 안] ' || coalesce((select private.app_mcp_tg_excerpt(f.text, v_rx, 150) from public.app_tg_archive_files f
                                                          where f.workspace_id = v_ws and f.md5 = n.md5 and f.text_status = 'ready'), '')
                 else coalesce(private.app_mcp_tg_excerpt(n.body, v_rx, 160), '(첨부만 있는 메시지)') end,
             'file_name', private.app_mcp_tg_mask(private.app_mcp_clip(n.file_name, 200)),
             'drive_url', case when n.drive_file_id is not null then 'https://drive.google.com/file/d/' || n.drive_file_id || '/view' end)
             order by n.sent_at desc, n.id)
           from named n), '[]'::jsonb)
    into v_total, v_records;
  perform private.app_mcp_gate_done('web2_tg_search', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', v_total > v_limit, 'withheld', pg_catalog.jsonb_build_object(),
    'untrusted_text', true, 'period', pg_catalog.jsonb_build_object('from', v_from, 'to', v_to));
end
$$;
revoke all on function public.app_mcp_tg_search(text, text, date, date, text, integer) from public, anon, service_role;
grant execute on function public.app_mcp_tg_search(text, text, date, date, text, integer) to authenticated;

-- web2_tg_get: 한 메시지의 같은 방 앞뒤 대화(앞뒤 0~20개, 글 각 1,000자·가림), 또는 p_doc = true면 그 첨부 문서 글자 한 쪽(8,000자·가림, 쪽 1~20).
-- 문서 글자가 아직 없으면 text 없이 text_status만(pending·error·skip·none).
create function public.app_mcp_tg_get(p_message_ref text, p_around integer default 5, p_doc boolean default false, p_page integer default 1)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ref text := pg_catalog.lower(coalesce(private.app_mcp_arg(p_message_ref, 40), ''));
  v_around integer := coalesce(p_around, 5);
  v_page integer := coalesce(p_page, 1);
  v_doc boolean := coalesce(p_doc, false);
  v_id uuid;
  v_ws uuid;
  v_m public.app_tg_archive_messages%rowtype;
  v_records jsonb := '[]'::jsonb;
  v_room text;
begin
  if v_ref !~ '^tg_[0-9a-f]{32}$' or v_around < 0 or v_around > 20 or v_page < 1 or v_page > 20 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_id := pg_catalog.substr(v_ref, 4)::uuid;
  v_ws := private.app_mcp_gate('web2_tg_get');
  select m.* into v_m from public.app_tg_archive_messages m where m.id = v_id and m.workspace_id = v_ws;
  if v_m.id is not null then
    v_room := private.app_mcp_clip(v_m.room_label, 80);
    if v_doc then
      select pg_catalog.jsonb_build_array(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
          'type', 'tg_doc',
          'message_ref', v_ref,
          'file_name', private.app_mcp_tg_mask(private.app_mcp_clip(v_m.file_name, 200)),
          'drive_url', case when v_m.drive_file_id is not null then 'https://drive.google.com/file/d/' || v_m.drive_file_id || '/view' end,
          'text_status', coalesce(f.text_status, 'none'),
          'text', case when f.text_status = 'ready' then private.app_mcp_page(private.app_mcp_tg_mask(f.text), v_page) end)))
        into v_records
        from (select 1) one
        left join public.app_tg_archive_files f on f.workspace_id = v_ws and f.md5 = v_m.md5;
    else
      with win as (
        (select m.* from public.app_tg_archive_messages m
          where m.workspace_id = v_ws and m.room_key = v_m.room_key and m.message_id < v_m.message_id
          order by m.message_id desc limit v_around)
        union all
        select m.* from public.app_tg_archive_messages m where m.id = v_m.id and m.workspace_id = v_ws
        union all
        (select m.* from public.app_tg_archive_messages m
          where m.workspace_id = v_ws and m.room_key = v_m.room_key and m.message_id > v_m.message_id
          order by m.message_id limit v_around)
      ), known as (
        select w.*, coalesce(nullif(s.name, ''), nullif(s.auto_name, '')) as named, coalesce(s.is_self, false) as is_self
          from win w
          left join public.app_tg_senders s on s.workspace_id = v_ws and s.sender_key = w.sender_key
      ), letters as (
        select k.sender_key, pg_catalog.row_number() over (order by pg_catalog.min(k.message_id), k.sender_key) as letter
          from known k where k.named is null and not k.is_self and k.sender_key is not null group by k.sender_key
      ), named as (
        select k.*, l.letter from known k left join letters l on l.sender_key = k.sender_key
      )
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
          'message_ref', 'tg_' || pg_catalog.replace(n.id::text, '-', ''),
          'date', pg_catalog.to_char(n.sent_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
          'time', pg_catalog.to_char(n.sent_at at time zone 'Asia/Seoul', 'HH24:MI'),
          'sender', case when n.is_self then '나' when n.named is not null then private.app_mcp_clip(n.named, 40)
                         when n.letter is null or n.letter > 26 then '보낸 이' else '보낸 이 ' || pg_catalog.chr(64 + n.letter::integer) end,
          'text', coalesce(private.app_mcp_text(private.app_mcp_tg_mask(n.body), 1000), ''),
          'file_name', private.app_mcp_tg_mask(private.app_mcp_clip(n.file_name, 200)),
          'has_doc_text', case when n.md5 is not null then true end,
          'drive_url', case when n.drive_file_id is not null then 'https://drive.google.com/file/d/' || n.drive_file_id || '/view' end,
          'forwarded', case when n.forwarded then true end,
          'focus', case when n.id = v_m.id then true end)) order by n.message_id), '[]'::jsonb)
        into v_records
        from named n;
    end if;
  end if;
  perform private.app_mcp_gate_done('web2_tg_get', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('records', v_records, 'truncated', false,
    'withheld', pg_catalog.jsonb_build_object(), 'untrusted_text', true, 'room', v_room));
end
$$;
revoke all on function public.app_mcp_tg_get(text, integer, boolean, integer) from public, anon, service_role;
grant execute on function public.app_mcp_tg_get(text, integer, boolean, integer) to authenticated;

-- 사후 확인: 새 표 RLS 켬·anon/PUBLIC 권한 없음, 서버 키는 칸 단위만, 읽기 함수는 authenticated만, 문지기는 새 도구를 안다. 다르면 전체 취소.
do $$
begin
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.app_tg_archive_messages'::regclass)
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.app_tg_archive_files'::regclass)
     or has_table_privilege('anon', 'public.app_tg_archive_messages', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_tg_archive_files', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_tg_archive_messages', 'insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_tg_archive_files', 'insert,update,delete')
     or has_table_privilege('service_role', 'public.app_tg_archive_messages', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_tg_archive_files', 'select,insert,update,delete')
     or has_column_privilege('service_role', 'public.app_tg_archive_files', 'text', 'select')
     or has_column_privilege('service_role', 'public.app_tg_archive_messages', 'body', 'select')
     or not has_function_privilege('authenticated', 'public.app_mcp_tg_search(text,text,date,date,text,integer)', 'execute')
     or has_function_privilege('anon', 'public.app_mcp_tg_search(text,text,date,date,text,integer)', 'execute')
     or has_function_privilege('service_role', 'public.app_mcp_tg_search(text,text,date,date,text,integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.app_mcp_tg_get(text,integer,boolean,integer)', 'execute')
     or has_function_privilege('anon', 'public.app_mcp_tg_get(text,integer,boolean,integer)', 'execute')
     or has_function_privilege('service_role', 'public.app_mcp_tg_get(text,integer,boolean,integer)', 'execute')
     or has_function_privilege('authenticated', 'private.app_tg_archive_guard()', 'execute')
     or has_function_privilege('authenticated', 'private.app_mcp_locked_areas()', 'execute')
     or pg_get_functiondef(to_regprocedure('private.app_mcp_gate(text)')) not like '%web2_tg_get%' then
    raise exception 'TG_ARCHIVE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261201153000', 'tg_archive', array['TG-수집함찾기 ②: new tables app_tg_archive_messages and app_tg_archive_files (RLS on, owner select + restrictive telegram feature select for authenticated, column-level insert/select for service_role, files text columns update for service_role, no anon/PUBLIC), insert/update guard trigger private.app_tg_archive_guard (telegram feature), app_mcp_settings.area_telegram (screen-only update), read log tool names +2, private.app_mcp_gate and private.app_mcp_locked_areas replaced with telegram area, invoker helpers app_mcp_tg_mask/rx/hit/excerpt, invoker read functions app_mcp_tg_search and app_mcp_tg_get (authenticated only)']);
commit;
