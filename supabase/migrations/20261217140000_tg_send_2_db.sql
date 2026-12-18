begin;
-- TGSEND2 PR2(요청 #4636, 설계 docs/design/tg-send-2.md 2·3·4·8.1절, 사용자 결정 2026-12-17 D-S1~D-S7): 텔레그램 보내기 2단계의 DB만. Edge(PR3)·화면(PR4)은 이 파일에 없다.
-- 무엇:
--  ① 새 표 app_tg_contacts(텔레그램 주소록: 사람·단체방·조직 별칭). RLS 켬, 주인 정책 + tg_send 허용 restrictive 정책. authenticated는 access_hash를 뺀 칸 읽기,
--     이름·별칭·직책·조직·주요 인물 잇기·휴지통 칸만 고치기(열 권한). 새 줄·텔레그램 아이디는 찾기 결과에서만(함수로만). anon·PUBLIC·service_role 표 권한 없음.
--  ② 보낸 일(app_tg_sends)에 초안 칸: status draft·cancelled, 초안 시각·만료(10분)·내용 해시·확인 등급(normal·strict)·확인 자리(chat·app)·미리 보기·첨부(칸만).
--     사람마다 줄(app_tg_send_items)에 status draft, 상대 종류(peer_kind: user·chat·channel — 아이디는 기존 tg_user_id 칸), 주소록 줄 id. 세션 표에 '늘 WORK ON+에서 확인' 칸.
--  ③ Claude 연결 묶음 도구 다섯(기존 한 입구 → 묶음 갈래 private.app_mcp_write_ext): web2_tg_contacts_resolve(부른 말 → 주소록 맞추기, AI 없음),
--     web2_tg_contact_save·web2_tg_contact_trash(주소록 더하기·고치기·휴지통, 판 확인), web2_tg_send_prepare(초안 — 보내지 않음), web2_tg_send_confirm(대화 확인 — normal 등급만),
--     web2_tg_send_cancel. 1단계 web2_tg_send는 그대로(설계 11절 PR7에서 닫음).
--  ④ 화면 함수(일반 로그인만, 위임 열쇠 거절): app_tg_send_app_confirm(엄격·보통 모두 — 사람 단추), app_tg_send_app_cancel, app_tg_send_drafts_open, app_tg_send_always_set.
--  ⑤ 서버 키 전용: app_tg_send_draft_open(Edge가 초안 받는 사람을 텔레그램에서 다시 확인), app_tg_send_preview_put(그 결과로 미리 보기 채움),
--     app_tg_send_claim(같은 서명으로 다시: 주소록 줄의 access_hash를 먼저 쓰고 peer_kind를 함께 준다).
-- 서버가 강제하는 것(설계 2절): 초안은 고칠 수 없고 10분·한 번만(행 잠금), 확인 때 입력 해시 = 저장 해시 = 다시 계산한 해시, 등급은 서버가 정함
--   (단체방·주소록에 없는 사람·24시간 안에 Claude가 만들거나 고친 주소록 줄·6명 넘게·'늘 WORK ON+에서 확인'이면 strict → 대화 확인 거절 NEEDS_APP_CONFIRM),
--   작업공간마다 열린 초안 하나(새 초안이 옛 초안을 cancelled로). 단체방은 한 초안에 하나만(사람과 섞지 않음)·하루 10통.
-- 그대로: 1단계 상한(한 번 20명·하루 50통·보내는 중 하나·10분 중복)과 줄 세우기 함수(app_tg_send_enqueue) 원문, 요청 전 함수(L1) 허용 목록, 기존 정책·권한,
--   텔레그램 수집 표(읽지도 쓰지도 않음), app_mcp_write 본문, 첨부 크기 사용 한도 없음(사용자 결정 D-S5 — 첨부 보내기 자체는 PR6b).
-- 안 하는 것: anon·PUBLIC 권한, RLS 끄기, DEFINER + anon 실행, 공유 경로, Vault·확장·cron, rtw_*.
-- 안전: 바꾸는 함수 원문 해시가 저장소 원문과 다르면 멈춘다(그사이 다른 손이 고쳤으면 덮지 않음).
-- 짝: docs/20261217140000_tg_send_2_db.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217140000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261215030000' and name = 'tg_send_db') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_ext_tools()') and not prosecdef and md5(prosrc) = '24ca9e7f927f62700a42783be35f1c8a') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_ext(text,jsonb)') and not prosecdef and md5(prosrc) = 'ccc370405e80b48b54737f099fffb115') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_tg_send_claim(uuid)') and prosecdef and md5(prosrc) = '72f5cfa190e58ac29f636c9648944910') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_tg_send_enqueue(uuid,text,bigint[])') and prosecdef and md5(prosrc) = '6d67e102ca24aa1e77e92b6bbc721d60') <> 1
     or to_regprocedure('private.app_tg_send_ready(uuid,boolean)') is null
     or to_regprocedure('private.app_tg_send_my_ws()') is null
     or to_regprocedure('private.app_mcp_write_gate(text)') is null
     or to_regprocedure('private.app_mcp_write_note(uuid,text,text,uuid,date,text,jsonb,integer,integer,timestamptz)') is null
     or to_regprocedure('private.app_mcp_w_keys(jsonb,text[])') is null
     or to_regprocedure('private.app_mcp_w_text(jsonb,text,integer,boolean)') is null
     or to_regprocedure('private.app_mcp_uuid(text)') is null
     or to_regclass('public.app_suborganizations') is null
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_mcp_write_log')
           and conname in ('app_mcp_write_log_tool_check', 'app_mcp_write_log_kind_check', 'app_mcp_write_log_action_check')
           and pg_get_constraintdef(oid) !~ 'prepare|tg_contact') <> 3
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_mcp_write_log')
           and conname = 'app_mcp_write_log_tool_check' and pg_get_constraintdef(oid) ~ 'web2_tg_sends_list') <> 1
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_tg_sends')
           and conname in ('app_tg_sends_status_check', 'app_tg_sends_reason_check', 'app_tg_sends_source_check') and pg_get_constraintdef(oid) !~ 'draft|CANCELLED|''app''') <> 3
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_tg_send_items')
           and conname in ('app_tg_send_items_status_check', 'app_tg_send_items_reason_check') and pg_get_constraintdef(oid) !~ 'draft|CANCELLED') <> 2
     or to_regclass('public.app_tg_contacts') is not null
     or exists (select 1 from information_schema.columns where table_schema = 'public'
                 and ((table_name = 'app_tg_sends' and column_name in ('drafted_at', 'draft_expires_at', 'content_hash', 'confirm_level', 'confirm_via', 'confirmed_at', 'preview', 'files'))
                   or (table_name = 'app_tg_send_items' and column_name in ('peer_kind', 'contact_id'))
                   or (table_name = 'app_tg_send_sessions' and column_name = 'always_app')))
     or exists (select 1 from public.app_tg_sends s where s.status not in ('queued', 'sending', 'done', 'stopped', 'expired')) then
    raise exception 'TG_SEND_2_DB_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- 호출 기록: 도구 다섯·종류 tg_contact·동작 prepare·confirm·cancel(내용 없음 — 받는 사람 수·글자 수만).
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_tool_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_tool_check check (tool in ('web2_record_get', 'web2_note_create', 'web2_note_edit', 'web2_update_create', 'web2_update_edit',
    'web2_trash', 'web2_work_line_add', 'web2_org_record_add', 'web2_org_record_edit', 'web2_business_record_add', 'web2_business_record_edit',
    'web2_attach_file', 'web2_attach_drive_file',
    'web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set',
    'web2_tg_recipients_find', 'web2_tg_send', 'web2_tg_sends_list',
    'web2_tg_contacts_resolve', 'web2_tg_contact_save', 'web2_tg_contact_trash', 'web2_tg_send_prepare', 'web2_tg_send_confirm', 'web2_tg_send_cancel'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_kind_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_kind_check check (kind in ('note', 'update', 'work', 'org_record', 'business_record',
    'ledger', 'call', 'family_line', 'tg_send', 'tg_contact'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_action_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_action_check check (action in ('read', 'create', 'edit', 'trash', 'append', 'attach', 'supersede', 'find', 'send',
    'prepare', 'confirm', 'cancel'));

-- ② 보낸 일·사람마다 줄·세션: 초안 칸 -----------------------------------------------------------------------------

alter table public.app_tg_sends add column drafted_at timestamptz;
alter table public.app_tg_sends add column draft_expires_at timestamptz;
alter table public.app_tg_sends add column content_hash text;
alter table public.app_tg_sends add column confirm_level text;
alter table public.app_tg_sends add column confirm_via text;
alter table public.app_tg_sends add column confirmed_at timestamptz;
alter table public.app_tg_sends add column preview jsonb;
alter table public.app_tg_sends add column files jsonb not null default '[]'::jsonb;
alter table public.app_tg_sends drop constraint app_tg_sends_status_check;
alter table public.app_tg_sends add constraint app_tg_sends_status_check check (status in ('draft', 'queued', 'sending', 'done', 'stopped', 'expired', 'cancelled'));
alter table public.app_tg_sends drop constraint app_tg_sends_reason_check;
alter table public.app_tg_sends add constraint app_tg_sends_reason_check check (stop_reason is null
  or stop_reason in ('TG_BLOCKED', 'TG_NOT_CONNECTED', 'INTERRUPTED', 'EXPIRED', 'STOPPED', 'ERROR', 'CANCELLED'));
alter table public.app_tg_sends drop constraint app_tg_sends_source_check;
alter table public.app_tg_sends add constraint app_tg_sends_source_check check (source in ('claude', 'app'));
alter table public.app_tg_sends add constraint app_tg_sends_draft_check check (
  (content_hash is null or content_hash ~ '^[0-9a-f]{64}$')
  and (confirm_level is null or confirm_level in ('normal', 'strict'))
  and (confirm_via is null or confirm_via in ('chat', 'app'))
  and (status <> 'draft' or (drafted_at is not null and draft_expires_at is not null and content_hash is not null and confirm_level is not null
                              and confirm_via is null and confirmed_at is null))
  and ((confirm_via is null) = (confirmed_at is null))
  and pg_catalog.jsonb_typeof(files) = 'array' and pg_catalog.jsonb_array_length(files) = 0
  and (preview is null or (pg_catalog.jsonb_typeof(preview) = 'object' and pg_catalog.octet_length(preview::text) <= 20000)));

alter table public.app_tg_send_items add column peer_kind text not null default 'user';
alter table public.app_tg_send_items add column contact_id uuid;
alter table public.app_tg_send_items drop constraint app_tg_send_items_status_check;
alter table public.app_tg_send_items add constraint app_tg_send_items_status_check check (status in ('draft', 'queued', 'sent', 'failed', 'skipped'));
alter table public.app_tg_send_items drop constraint app_tg_send_items_reason_check;
alter table public.app_tg_send_items add constraint app_tg_send_items_reason_check check (case status
    when 'draft' then reason is null and sent_at is null and tg_message_id is null
    when 'queued' then reason is null and sent_at is null and tg_message_id is null
    when 'sent' then reason is null and sent_at is not null and tg_message_id is not null
    when 'failed' then reason in ('PRIVACY', 'GONE', 'CHANGED', 'TG_BLOCKED', 'ERROR') and sent_at is null
    else reason in ('STOPPED', 'DUPLICATE', 'INTERRUPTED', 'EXPIRED', 'TG_NOT_CONNECTED', 'CANCELLED') and sent_at is null end);
alter table public.app_tg_send_items add constraint app_tg_send_items_peer_check check (peer_kind in ('user', 'chat', 'channel'));

alter table public.app_tg_send_sessions add column always_app boolean not null default false;

-- ① 주소록 -------------------------------------------------------------------------------------------------

-- 별칭: 20개까지, 2~40자, 제어 문자·줄바꿈 없음, 겹침 없음.
create function private.app_tg_aliases_ok(p_aliases text[])
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select p_aliases is not null and pg_catalog.cardinality(p_aliases) <= 20
     and pg_catalog.array_position(p_aliases, null) is null
     and not exists (select 1 from pg_catalog.unnest(p_aliases) a where pg_catalog.char_length(a) not between 2 and 40 or a ~ '[\x01-\x1f\x7f]' or a <> pg_catalog.btrim(a))
     and (select pg_catalog.count(distinct a) from pg_catalog.unnest(p_aliases) a) = pg_catalog.cardinality(p_aliases)
$$;
revoke all on function private.app_tg_aliases_ok(text[]) from public, anon, service_role;
grant execute on function private.app_tg_aliases_ok(text[]) to authenticated;

-- 직책: 10개까지, [{org_id(uuid 글자), title(1~40자), since, until(YYYY-MM-DD 또는 null)}]. until이 있으면 지난 직책.
create function private.app_tg_roles_ok(p_roles jsonb)
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select p_roles is not null and pg_catalog.jsonb_typeof(p_roles) = 'array' and pg_catalog.jsonb_array_length(p_roles) <= 10
     and not exists (select 1 from pg_catalog.jsonb_array_elements(p_roles) je(e)
                      where pg_catalog.jsonb_typeof(e) <> 'object'
                         or exists (select 1 from pg_catalog.jsonb_object_keys(e) k where k not in ('org_id', 'title', 'since', 'until'))
                         or (e ? 'org_id' and pg_catalog.jsonb_typeof(e -> 'org_id') <> 'null'
                             and (pg_catalog.jsonb_typeof(e -> 'org_id') <> 'string' or (e ->> 'org_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
                         or (e ? 'title' and pg_catalog.jsonb_typeof(e -> 'title') <> 'null'
                             and (pg_catalog.jsonb_typeof(e -> 'title') <> 'string' or pg_catalog.char_length(e ->> 'title') not between 1 and 40 or (e ->> 'title') ~ '[\x01-\x1f\x7f]'))
                         or (e ->> 'org_id') is null and (e ->> 'title') is null
                         or (e ? 'since' and pg_catalog.jsonb_typeof(e -> 'since') <> 'null'
                             and (pg_catalog.jsonb_typeof(e -> 'since') <> 'string' or (e ->> 'since') !~ '^\d{4}-\d{2}-\d{2}$'))
                         or (e ? 'until' and pg_catalog.jsonb_typeof(e -> 'until') <> 'null'
                             and (pg_catalog.jsonb_typeof(e -> 'until') <> 'string' or (e ->> 'until') !~ '^\d{4}-\d{2}-\d{2}$')))
$$;
revoke all on function private.app_tg_roles_ok(jsonb) from public, anon, service_role;
grant execute on function private.app_tg_roles_ok(jsonb) to authenticated;

create table public.app_tg_contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  kind text not null,
  name text,
  aliases text[] not null default '{}'::text[],
  organization_id uuid,
  roles jsonb not null default '[]'::jsonb,
  peer_kind text,
  peer_id bigint,
  access_hash bigint,
  tg_name text,
  tg_username text,
  member_count integer,
  key_person_ids uuid[] not null default '{}'::uuid[],
  send_count integer not null default 0,
  last_sent_at timestamptz,
  created_via text not null,
  trusted_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint app_tg_contacts_kind_check check (kind in ('person', 'group', 'org')),
  constraint app_tg_contacts_shape_check check (case kind
    when 'person' then name is not null and peer_kind = 'user' and peer_id is not null and organization_id is null and member_count is null
    when 'group' then name is not null and peer_kind in ('chat', 'channel') and peer_id is not null and roles = '[]'::jsonb
    else name is null and peer_kind is null and peer_id is null and access_hash is null and organization_id is not null and roles = '[]'::jsonb
         and pg_catalog.cardinality(aliases) >= 1 and tg_name is null and tg_username is null and member_count is null end),
  constraint app_tg_contacts_name_check check (name is null or (pg_catalog.char_length(name) between 1 and 64 and name !~ '[\x01-\x1f\x7f]' and name = pg_catalog.btrim(name))),
  constraint app_tg_contacts_aliases_check check (private.app_tg_aliases_ok(aliases)),
  constraint app_tg_contacts_roles_check check (private.app_tg_roles_ok(roles)),
  constraint app_tg_contacts_peer_check check (peer_id is null or peer_id > 0),
  constraint app_tg_contacts_tg_name_check check (tg_name is null or (pg_catalog.char_length(tg_name) between 1 and 128 and tg_name !~ '[\x01-\x1f\x7f]')),
  constraint app_tg_contacts_username_check check (tg_username is null or tg_username ~ '^[A-Za-z0-9_]{4,32}$'),
  constraint app_tg_contacts_members_check check (member_count is null or member_count >= 0),
  constraint app_tg_contacts_key_people_check check (pg_catalog.cardinality(key_person_ids) <= 20),
  constraint app_tg_contacts_count_check check (send_count >= 0),
  constraint app_tg_contacts_via_check check (created_via in ('chat', 'app'))
);
create unique index app_tg_contacts_peer_idx on public.app_tg_contacts(workspace_id, peer_kind, peer_id) where peer_id is not null;
create unique index app_tg_contacts_org_idx on public.app_tg_contacts(workspace_id, organization_id) where kind = 'org';
create index app_tg_contacts_scope_idx on public.app_tg_contacts(workspace_id, deleted_at, send_count desc);

alter table public.app_tg_contacts enable row level security;
revoke all on table public.app_tg_contacts from public, anon, authenticated, service_role;
grant select (id, workspace_id, kind, name, aliases, organization_id, roles, peer_kind, peer_id, tg_name, tg_username, member_count, key_person_ids,
  send_count, last_sent_at, created_via, trusted_at, created_at, updated_at, deleted_at) on table public.app_tg_contacts to authenticated;
grant update (name, aliases, organization_id, roles, key_person_ids, deleted_at) on table public.app_tg_contacts to authenticated;

create policy app_tg_contacts_owner_select on public.app_tg_contacts for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
create policy app_tg_contacts_owner_update on public.app_tg_contacts for update to authenticated
  using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
create policy app_tg_contacts_feature on public.app_tg_contacts as restrictive for all to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'tg_send')) with check (private.app_workspace_has_feature(workspace_id, 'tg_send'));

-- 고칠 때마다 판(updated_at)을 올리고, 위임 열쇠(Claude)로 이름·별칭·직책을 바꾸면 24시간 '새 줄'로(설계 2.3·H4 — 주입된 지시가 받는 사람을 바꿔치기해 등급을 낮추지 못하게).
create function private.app_tg_contacts_touch()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- 보낸 수(send_count·last_sent_at)만 바뀐 것은 판을 올리지 않는다(Claude가 읽은 판으로 고치기가 막히지 않게).
  if (new.name, new.aliases, new.organization_id, new.roles, new.key_person_ids, new.deleted_at, new.access_hash, new.tg_name, new.tg_username, new.member_count)
     is distinct from (old.name, old.aliases, old.organization_id, old.roles, old.key_person_ids, old.deleted_at, old.access_hash, old.tg_name, old.tg_username, old.member_count) then
    new.updated_at := pg_catalog.clock_timestamp();
  end if;
  if coalesce((select auth.jwt()) ->> 'client_id', '') <> ''
     and (new.name is distinct from old.name or new.aliases is distinct from old.aliases or new.roles is distinct from old.roles
          or new.organization_id is distinct from old.organization_id or (old.deleted_at is not null and new.deleted_at is null)) then
    new.trusted_at := greatest(old.trusted_at, pg_catalog.now() + interval '24 hours');
  end if;
  return new;
end
$$;
revoke all on function private.app_tg_contacts_touch() from public, anon, authenticated, service_role;
create trigger app_tg_contacts_touch before update on public.app_tg_contacts
  for each row execute function private.app_tg_contacts_touch();

-- ③ 맞추기(설계 3.4, AI 없음) ---------------------------------------------------------------------------------

-- 부른 말 정리: 앞뒤 빈칸·겹친 빈칸, 끝에 붙은 '에게·한테·께·님' 한 번. 64자까지, 줄바꿈 없음.
create function private.app_tg_norm(p_text text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select nullif(pg_catalog.regexp_replace(
           pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), '(에게|한테|께|님)$', ''),
           '\s+$', ''), '')
$$;
revoke all on function private.app_tg_norm(text) from public, anon, service_role;
grant execute on function private.app_tg_norm(text) to authenticated;

-- 주소록 줄 하나를 보여 줄 모양(이름·별칭·직책(조직 이름과 함께)·지난 직책·최근 보낸 날·판). 텔레그램 이름은 보이지 않는 글자를 지운다.
create function private.app_tg_contact_view(p_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('contact_id', c.id, 'kind', c.kind, 'name', c.name, 'aliases', pg_catalog.to_jsonb(c.aliases),
           'roles', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('org', o.name, 'title', e ->> 'title',
                       'past', (e ->> 'until') is not null, 'until', e ->> 'until') order by x.n)
                     from pg_catalog.jsonb_array_elements(c.roles) with ordinality x(e, n)
                     left join public.app_suborganizations o on o.workspace_id = c.workspace_id and o.id::text = (e ->> 'org_id')), '[]'::jsonb),
           'org', (select o.name from public.app_suborganizations o where o.workspace_id = c.workspace_id and o.id = c.organization_id),
           'peer_kind', c.peer_kind,
           'tg_name', pg_catalog.regexp_replace(c.tg_name, '[\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]', '', 'g'),
           'id_tail', case when c.peer_id is not null then pg_catalog.right(c.peer_id::text, 4) end,
           'member_count', c.member_count, 'send_count', c.send_count, 'last_sent_at', c.last_sent_at,
           'trusted', c.trusted_at <= pg_catalog.now(), 'version', c.updated_at)
    from public.app_tg_contacts c
   where c.id = p_id
$$;
revoke all on function private.app_tg_contact_view(uuid) from public, anon, service_role;
grant execute on function private.app_tg_contact_view(uuid) to authenticated;

-- 맞추기: one·many·org_only·past_title·none. 내 작업공간 줄만(INVOKER — 주인 정책). 결과 10줄까지, 자주 보낸 순.
create function private.app_tg_contacts_match(p_ws uuid, p_query text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_q text := private.app_tg_norm(p_query);
  v_words text[];
  v_toks text[] := '{}'::text[];
  v_part text;
  v_rest text;
  v_hit text;
  v_n integer;
  v_org_only boolean;
  v_cur uuid[];
  v_past uuid[];
  v_result text;
  v_list uuid[];
  v_holders uuid[] := '{}'::uuid[];
begin
  if v_q is null or pg_catalog.char_length(v_q) > 64 or v_q ~ '[\x01-\x1f\x7f]' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  -- 낱말 사전: 조직 이름·조직 별칭·사람/단체방 이름·별칭·직책(긴 것부터).
  select pg_catalog.array_agg(w order by pg_catalog.char_length(w) desc, w) into v_words
    from (select o.name w from public.app_suborganizations o where o.workspace_id = p_ws and o.name is not null
          union select a from public.app_tg_contacts c cross join lateral pg_catalog.unnest(c.aliases) a where c.workspace_id = p_ws and c.deleted_at is null
          union select c.name from public.app_tg_contacts c where c.workspace_id = p_ws and c.deleted_at is null and c.name is not null
          union select e ->> 'title' from public.app_tg_contacts c cross join lateral pg_catalog.jsonb_array_elements(c.roles) je(e)
                 where c.workspace_id = p_ws and c.deleted_at is null and (e ->> 'title') is not null) d
   where pg_catalog.char_length(w) between 1 and 80;
  -- 낱말 나누기: 앞에서부터 가장 긴 아는 낱말(띄어 쓴 별칭도), 없으면 다음 빈칸까지를 한 낱말로 — 끝에 붙은 아는 낱말 하나는 떼어 낸다.
  v_rest := v_q;
  while v_rest <> '' loop
    v_rest := pg_catalog.ltrim(v_rest, ' ');
    exit when v_rest = '';
    v_hit := null;
    select w into v_hit from pg_catalog.unnest(coalesce(v_words, '{}'::text[])) w
     where pg_catalog.starts_with(v_rest, w) order by pg_catalog.char_length(w) desc limit 1;
    if v_hit is not null then
      v_toks := v_toks || v_hit;
      v_rest := pg_catalog.substr(v_rest, pg_catalog.char_length(v_hit) + 1);
    else
      v_part := pg_catalog.split_part(v_rest, ' ', 1);
      select w into v_hit from pg_catalog.unnest(coalesce(v_words, '{}'::text[])) w
       where pg_catalog.char_length(w) < pg_catalog.char_length(v_part) and pg_catalog.right(v_part, pg_catalog.char_length(w)) = w
       order by pg_catalog.char_length(w) desc limit 1;
      if v_hit is null then
        v_toks := v_toks || v_part;
      else
        v_toks := v_toks || pg_catalog.left(v_part, pg_catalog.char_length(v_part) - pg_catalog.char_length(v_hit)) || v_hit;
      end if;
      v_rest := pg_catalog.substr(v_rest, pg_catalog.char_length(v_part) + 1);
    end if;
  end loop;
  v_n := pg_catalog.cardinality(v_toks);
  if v_n = 0 or v_n > 6 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;

  -- 조직만 불렀나: 모든 낱말이 조직(이름·앞부분·조직 별칭)에 맞고, 사람·단체방 이름·별칭·직책에는 하나도 안 맞음.
  select bool_and(exists (select 1 from public.app_suborganizations o where o.workspace_id = p_ws and o.name is not null and pg_catalog.starts_with(o.name, t.tok))
               or exists (select 1 from public.app_tg_contacts k where k.workspace_id = p_ws and k.kind = 'org' and k.deleted_at is null and t.tok = any (k.aliases)))
     and not bool_or(exists (select 1 from public.app_tg_contacts c where c.workspace_id = p_ws and c.deleted_at is null and c.kind <> 'org'
                              and (c.name = t.tok or t.tok = any (c.aliases)
                                   or exists (select 1 from pg_catalog.jsonb_array_elements(c.roles) je(e) where e ->> 'title' = t.tok))))
    into v_org_only
    from pg_catalog.unnest(v_toks) t(tok);

  if v_org_only then
    with orgs as (
      select o.id from public.app_suborganizations o, pg_catalog.unnest(v_toks) t(tok)
       where o.workspace_id = p_ws and o.name is not null and pg_catalog.starts_with(o.name, t.tok)
      union select k.organization_id from public.app_tg_contacts k, pg_catalog.unnest(v_toks) t(tok)
       where k.workspace_id = p_ws and k.kind = 'org' and k.deleted_at is null and t.tok = any (k.aliases))
    select pg_catalog.array_agg(c.id order by c.send_count desc, c.last_sent_at desc nulls last, c.name) into v_list
      from (select c.id, c.workspace_id, c.kind, c.name, c.aliases, c.organization_id, c.roles, c.send_count, c.last_sent_at from public.app_tg_contacts c
             where c.workspace_id = p_ws and c.deleted_at is null
               and ((c.kind = 'person' and exists (select 1 from pg_catalog.jsonb_array_elements(c.roles) je(e)
                                                    where (e ->> 'until') is null and (e ->> 'org_id') in (select id::text from orgs)))
                 or (c.kind = 'group' and c.organization_id in (select id from orgs)))
             order by c.send_count desc, c.last_sent_at desc nulls last, c.name limit 10) c;
    return pg_catalog.jsonb_build_object('untrusted_text', true, 'result', 'org_only',
      'orgs', (select coalesce(pg_catalog.jsonb_agg(distinct o.name), '[]'::jsonb) from public.app_suborganizations o, pg_catalog.unnest(v_toks) t(tok)
                where o.workspace_id = p_ws and o.name is not null and pg_catalog.starts_with(o.name, t.tok)),
      'candidates', coalesce((select pg_catalog.jsonb_agg(private.app_tg_contact_view(x) order by n) from pg_catalog.unnest(v_list) with ordinality u(x, n)), '[]'::jsonb));
  end if;

  -- 줄마다 (직책 하나 또는 '직책 없이') 짝을 놓고, 모든 낱말이 이름·별칭(성 한 글자) 또는 그 한 직책의 조직·직책에 맞는 짝만 남긴다(조직+직책은 같은 직책 항목에서).
  with t as (select o pos, tok from pg_catalog.unnest(v_toks) with ordinality u(tok, o)),
  c as (select c.id, c.workspace_id, c.kind, c.name, c.aliases, c.organization_id, c.roles, c.send_count, c.last_sent_at from public.app_tg_contacts c where c.workspace_id = p_ws and c.deleted_at is null and c.kind in ('person', 'group')),
  torg as (select t.pos, o.id::text org_id from t join public.app_suborganizations o on o.workspace_id = p_ws and o.name is not null and pg_catalog.starts_with(o.name, t.tok)
           union select t.pos, k.organization_id::text from t join public.app_tg_contacts k on k.workspace_id = p_ws and k.kind = 'org' and k.deleted_at is null and t.tok = any (k.aliases)),
  r as (select c.id, x.n ord, x.e ->> 'org_id' org_id, x.e ->> 'title' title, (x.e ->> 'until') is not null past
          from c cross join lateral pg_catalog.jsonb_array_elements(c.roles) with ordinality x(e, n)
        union all select c.id, 0, case when c.kind = 'group' then c.organization_id::text end, null, false from c),
  cell as (select r.id, r.ord, r.past,
                  (c.name = t.tok or t.tok = any (c.aliases) or (c.kind = 'person' and pg_catalog.char_length(t.tok) = 1 and pg_catalog.left(c.name, 1) = t.tok)) name_ok,
                  ((r.org_id is not null and exists (select 1 from torg where torg.pos = t.pos and torg.org_id = r.org_id)) or (r.title is not null and r.title = t.tok)) role_ok
             from r join c on c.id = r.id cross join t),
  fit as (select cell.id, cell.ord, cell.past, bool_or(cell.role_ok and not cell.name_ok) used_role
            from cell group by cell.id, cell.ord, cell.past
           having pg_catalog.count(*) filter (where cell.name_ok or cell.role_ok) = v_n),
  per as (select fit.id, bool_or(not (fit.past and fit.used_role)) cur from fit group by fit.id)
  select pg_catalog.array_agg(per.id) filter (where per.cur), pg_catalog.array_agg(per.id) filter (where not per.cur)
    into v_cur, v_past
    from per;

  if coalesce(pg_catalog.cardinality(v_cur), 0) = 1 then
    v_result := 'one';
    v_list := v_cur;
  elsif coalesce(pg_catalog.cardinality(v_cur), 0) > 1 then
    v_result := 'many';
    v_list := v_cur;
  elsif coalesce(pg_catalog.cardinality(v_past), 0) >= 1 then
    -- 지난 직책으로만 맞음: 하나여도 자동으로 고르지 않는다(D-S7). 지금 그 조직·직책인 사람을 함께 보여 준다.
    v_result := 'past_title';
    v_list := v_past;
    select coalesce(pg_catalog.array_agg(distinct h.id), '{}'::uuid[]) into v_holders
      from public.app_tg_contacts p cross join lateral pg_catalog.jsonb_array_elements(p.roles) pe
      join public.app_tg_contacts h on h.workspace_id = p_ws and h.deleted_at is null and h.kind = 'person' and h.id <> p.id
      cross join lateral pg_catalog.jsonb_array_elements(h.roles) he
     where p.id = any (v_past) and (pe ->> 'until') is not null and (he ->> 'until') is null
       and (he ->> 'title') is not distinct from (pe ->> 'title') and (he ->> 'org_id') is not distinct from (pe ->> 'org_id');
  else
    v_result := 'none';
    v_list := '{}'::uuid[];
  end if;

  return pg_catalog.jsonb_build_object('untrusted_text', true, 'result', v_result,
    'candidates', coalesce((select pg_catalog.jsonb_agg(private.app_tg_contact_view(c.id) order by c.send_count desc, c.last_sent_at desc nulls last, c.name)
                              from (select c.id, c.workspace_id, c.kind, c.name, c.aliases, c.organization_id, c.roles, c.send_count, c.last_sent_at from public.app_tg_contacts c where c.id = any (v_list) and c.workspace_id = p_ws
                                     order by c.send_count desc, c.last_sent_at desc nulls last, c.name limit 10) c), '[]'::jsonb),
    'current_holders', coalesce((select pg_catalog.jsonb_agg(private.app_tg_contact_view(x)) from pg_catalog.unnest(v_holders) x), '[]'::jsonb));
end
$$;
revoke all on function private.app_tg_contacts_match(uuid, text) from public, anon, service_role;
grant execute on function private.app_tg_contacts_match(uuid, text) to authenticated;

create function private.app_mcp_w_tg_contacts_resolve(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_q text;
  v_ready text;
  v_r jsonb;
begin
  perform private.app_mcp_w_keys(p_args, array['query']);
  v_ws := private.app_mcp_write_gate('web2_tg_contacts_resolve');
  v_q := private.app_mcp_w_text(p_args, 'query', 64, false);
  if v_q is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ready := private.app_tg_send_ready(v_ws, false);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  v_r := private.app_tg_contacts_match(v_ws, v_q);
  perform private.app_mcp_write_note(v_ws, 'web2_tg_contacts_resolve', 'tg_contact', null, null, 'find', null,
    pg_catalog.jsonb_array_length(v_r -> 'candidates'), pg_catalog.char_length(v_q), null);
  return v_r;
end
$$;
revoke all on function private.app_mcp_w_tg_contacts_resolve(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_contacts_resolve(jsonb) to authenticated;

-- 직책 입력(Claude): [{org(조직 이름 그대로 또는 id), title, since, until}] → 저장 모양. 내 작업공간 담당조직만.
create function private.app_tg_roles_in(p_ws uuid, p_roles jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_e jsonb;
  v_org uuid;
  v_org_in text;
begin
  if pg_catalog.jsonb_typeof(p_roles) is distinct from 'array' or pg_catalog.jsonb_array_length(p_roles) > 10 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  for v_e in select e from pg_catalog.jsonb_array_elements(p_roles) je(e) loop
    if pg_catalog.jsonb_typeof(v_e) <> 'object' or exists (select 1 from pg_catalog.jsonb_object_keys(v_e) k where k not in ('org', 'title', 'since', 'until')) then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_org := null;
    v_org_in := private.app_mcp_w_text(v_e, 'org', 80, false);
    if v_org_in is not null then
      select o.id into v_org from public.app_suborganizations o
       where o.workspace_id = p_ws and (o.id::text = v_org_in or o.name = v_org_in) order by (o.id::text = v_org_in) desc limit 1;
      if v_org is null then
        raise exception using errcode = 'P0002', message = 'NOT_FOUND', detail = 'ORG';
      end if;
    end if;
    v_out := v_out || pg_catalog.jsonb_build_array(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('org_id', v_org::text,
      'title', private.app_mcp_w_text(v_e, 'title', 40, false), 'since', private.app_mcp_w_text(v_e, 'since', 10, false), 'until', private.app_mcp_w_text(v_e, 'until', 10, false))));
  end loop;
  if not private.app_tg_roles_ok(v_out) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  return v_out;
end
$$;
revoke all on function private.app_tg_roles_in(uuid, jsonb) from public, anon, service_role;
grant execute on function private.app_tg_roles_in(uuid, jsonb) to authenticated;

-- 별칭 입력: 문자열 배열(통째로 바꿈). 앞뒤 빈칸 정리.
create function private.app_tg_aliases_in(p_aliases jsonb)
returns text[]
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  v text[];
begin
  if pg_catalog.jsonb_typeof(p_aliases) is distinct from 'array' or pg_catalog.jsonb_array_length(p_aliases) > 20
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_aliases) je(e) where pg_catalog.jsonb_typeof(e) <> 'string') then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select coalesce(pg_catalog.array_agg(pg_catalog.btrim(e #>> '{}') order by n), '{}'::text[]) into v
    from pg_catalog.jsonb_array_elements(p_aliases) with ordinality x(e, n);
  if not private.app_tg_aliases_ok(v) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  return v;
end
$$;
revoke all on function private.app_tg_aliases_in(jsonb) from public, anon, service_role;
grant execute on function private.app_tg_aliases_in(jsonb) to authenticated;

-- 판 글자(시각) → timestamptz. 모양이 틀리면 BAD_INPUT.
create function private.app_tg_version(p_ver text)
returns timestamptz
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v timestamptz;
begin
  if p_ver is null or p_ver !~ '^\d{4}-\d{2}-\d{2}[T ][0-9:.]+([+-][0-9:]+|Z)?$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  begin
    v := p_ver::timestamptz;
  exception when others then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end;
  return v;
end
$$;
revoke all on function private.app_tg_version(text) from public, anon, service_role;
grant execute on function private.app_tg_version(text) to authenticated;

-- 주소록 더하기·고치기(Claude): 새 사람은 60분 안에 찾은 후보(candidate_user_id)에서만, 조직 별칭 줄은 내 담당조직에만. 고치기는 판 확인(base_version).
-- Claude가 만들거나 이름·별칭·직책을 바꾼 줄은 24시간 '새 줄'(엄격 등급). 표에 새 줄·아이디를 넣는 길은 이 함수(위임 열쇠 + 주인 + tg_send 허용)뿐.
create function private.app_tg_contact_save_core(p_ws uuid, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_ver text;
  v_old public.app_tg_contacts%rowtype;
  v_user bigint;
  v_cand public.app_tg_send_candidates%rowtype;
  v_org uuid;
  v_kind text;
  v_name text;
  v_aliases text[];
  v_roles jsonb;
  v_action text;
  v_before jsonb;
  v_after timestamptz;
begin
  if coalesce((select auth.jwt()) ->> 'client_id', '') = '' or private.app_tg_send_ready(p_ws, false) <> 'ok' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_name := private.app_mcp_w_text(p_args, 'name', 64, false);
  v_aliases := case when p_args ? 'aliases' then private.app_tg_aliases_in(p_args -> 'aliases') end;
  v_roles := case when p_args ? 'roles' then private.app_tg_roles_in(p_ws, p_args -> 'roles') end;
  if p_args ? 'id' then
    v_id := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'id', 36, false));
    v_ver := private.app_mcp_w_text(p_args, 'base_version', 40, false);
    if v_id is null or v_ver is null or p_args ?| array['candidate_user_id', 'kind', 'organization'] then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    select c.* into v_old from public.app_tg_contacts c where c.id = v_id and c.workspace_id = p_ws and c.deleted_at is null for update;
    if v_old.id is null then
      raise exception using errcode = 'P0002', message = 'NOT_FOUND';
    end if;
    if private.app_tg_version(v_ver) <> v_old.updated_at then
      raise exception using errcode = '40001', message = 'CHANGED';
    end if;
    if (v_old.kind = 'org' and (v_name is not null or v_roles is not null)) or (v_old.kind = 'group' and v_roles is not null) then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_before := pg_catalog.jsonb_build_object('name', v_old.name, 'aliases', pg_catalog.to_jsonb(v_old.aliases), 'roles', v_old.roles);
    begin
      update public.app_tg_contacts c
         set name = coalesce(v_name, c.name), aliases = coalesce(v_aliases, c.aliases), roles = coalesce(v_roles, c.roles)
       where c.id = v_id and c.workspace_id = p_ws
      returning c.updated_at into v_after;
    exception when check_violation then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end;
    v_action := 'edit';
  else
    v_kind := coalesce(private.app_mcp_w_text(p_args, 'kind', 10, false), 'person');
    if (select pg_catalog.count(*) from public.app_tg_contacts c where c.workspace_id = p_ws and c.deleted_at is null) >= 500 then
      raise exception using errcode = 'PT429', message = 'TOO_MANY';
    end if;
    if v_kind = 'person' then
      if not (p_args ? 'candidate_user_id') or p_args ? 'organization' or p_args ? 'base_version'
         or pg_catalog.jsonb_typeof(p_args -> 'candidate_user_id') is distinct from 'string' or (p_args ->> 'candidate_user_id') !~ '^[1-9][0-9]{0,15}$' then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
      v_user := (p_args ->> 'candidate_user_id')::bigint;
      select c.* into v_cand from public.app_tg_send_candidates c
       where c.workspace_id = p_ws and c.tg_user_id = v_user and c.found_at > pg_catalog.now() - interval '60 minutes'
       order by c.found_at desc limit 1;
      if v_cand.id is null then
        raise exception using errcode = 'PT403', message = 'NOT_CONFIRMED', detail = v_user::text;
      end if;
      select c.id into v_id from public.app_tg_contacts c where c.workspace_id = p_ws and c.peer_kind = 'user' and c.peer_id = v_user;
      if v_id is not null and exists (select 1 from public.app_tg_contacts c where c.id = v_id and c.deleted_at is null) then
        raise exception using errcode = 'PT409', message = 'EXISTS', detail = v_id::text;
      end if;
      begin
        if v_id is not null then
          -- 휴지통에 있던 같은 사람: 되살리고 이번 입력으로 고침(새 줄과 같이 24시간).
          update public.app_tg_contacts c
             set deleted_at = null, name = coalesce(v_name, v_cand.name), aliases = coalesce(v_aliases, '{}'::text[]), roles = coalesce(v_roles, '[]'::jsonb),
                 access_hash = v_cand.access_hash, tg_name = v_cand.name, tg_username = v_cand.username, trusted_at = pg_catalog.now() + interval '24 hours'
           where c.id = v_id and c.workspace_id = p_ws
          returning c.updated_at into v_after;
        else
          insert into public.app_tg_contacts(workspace_id, kind, name, aliases, roles, peer_kind, peer_id, access_hash, tg_name, tg_username, created_via, trusted_at)
          values (p_ws, 'person', coalesce(v_name, pg_catalog.left(v_cand.name, 64)), coalesce(v_aliases, '{}'::text[]), coalesce(v_roles, '[]'::jsonb), 'user', v_user,
                  v_cand.access_hash, v_cand.name, v_cand.username, 'chat', pg_catalog.now() + interval '24 hours')
          returning id, updated_at into v_id, v_after;
        end if;
      exception when check_violation then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end;
    elsif v_kind = 'org' then
      if p_args ?| array['candidate_user_id', 'name', 'roles', 'base_version'] or v_aliases is null or pg_catalog.cardinality(v_aliases) = 0 then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
      v_roles := private.app_tg_roles_in(p_ws, pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('org', private.app_mcp_w_text(p_args, 'organization', 80, false))));
      v_org := (v_roles -> 0 ->> 'org_id')::uuid;
      if v_org is null then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
      if exists (select 1 from public.app_tg_contacts c where c.workspace_id = p_ws and c.kind = 'org' and c.organization_id = v_org) then
        raise exception using errcode = 'PT409', message = 'EXISTS',
          detail = (select c.id::text from public.app_tg_contacts c where c.workspace_id = p_ws and c.kind = 'org' and c.organization_id = v_org);
      end if;
      insert into public.app_tg_contacts(workspace_id, kind, aliases, organization_id, created_via, trusted_at)
      values (p_ws, 'org', v_aliases, v_org, 'chat', pg_catalog.now() + interval '24 hours')
      returning id, updated_at into v_id, v_after;
    else
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_action := 'create';
  end if;
  perform private.app_mcp_write_note(p_ws, 'web2_tg_contact_save', 'tg_contact', v_id, null, v_action, v_before, null, null, v_after);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_contact', 'action', v_action,
    'contact', private.app_tg_contact_view(v_id)));
end
$$;
revoke all on function private.app_tg_contact_save_core(uuid, jsonb) from public, anon, service_role;
grant execute on function private.app_tg_contact_save_core(uuid, jsonb) to authenticated;

create function private.app_mcp_w_tg_contact_save(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
begin
  perform private.app_mcp_w_keys(p_args, array['id', 'base_version', 'kind', 'candidate_user_id', 'organization', 'name', 'aliases', 'roles']);
  v_ws := private.app_mcp_write_gate('web2_tg_contact_save');
  return private.app_tg_contact_save_core(v_ws, p_args);
end
$$;
revoke all on function private.app_mcp_w_tg_contact_save(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_contact_save(jsonb) to authenticated;

-- 주소록 휴지통(지우지 않음 — deleted_at). 판 확인. 고치기 전 값을 남긴다.
create function private.app_mcp_w_tg_contact_trash(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_id uuid;
  v_ver text;
  v_old timestamptz;
  v_after timestamptz;
  v_ready text;
begin
  perform private.app_mcp_w_keys(p_args, array['id', 'base_version']);
  v_ws := private.app_mcp_write_gate('web2_tg_contact_trash');
  v_ready := private.app_tg_send_ready(v_ws, false);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  v_id := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'id', 36, false));
  v_ver := private.app_mcp_w_text(p_args, 'base_version', 40, false);
  if v_id is null or v_ver is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select c.updated_at into v_old from public.app_tg_contacts c where c.id = v_id and c.workspace_id = v_ws and c.deleted_at is null for update;
  if v_old is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if private.app_tg_version(v_ver) <> v_old then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  update public.app_tg_contacts c set deleted_at = pg_catalog.now() where c.id = v_id and c.workspace_id = v_ws
  returning c.updated_at into v_after;
  perform private.app_mcp_write_note(v_ws, 'web2_tg_contact_trash', 'tg_contact', v_id, null, 'trash', pg_catalog.jsonb_build_object('deleted_at', null), null, null, v_after);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_contact', 'action', 'trash', 'contact_id', v_id));
end
$$;
revoke all on function private.app_mcp_w_tg_contact_trash(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_contact_trash(jsonb) to authenticated;

-- ④ 초안·확인(설계 2.4·2.5) -------------------------------------------------------------------------------------

-- 내용 해시: sha256(글 + 받는 사람 종류:아이디 목록(정렬) + 첨부 목록). 저장된 일에서 다시 계산한다.
create function private.app_tg_send_hash(p_job uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
           s.text || pg_catalog.chr(10)
           || coalesce((select pg_catalog.string_agg(i.peer_kind || ':' || i.tg_user_id::text, ',' order by i.peer_kind, i.tg_user_id)
                          from public.app_tg_send_items i where i.job_id = s.id), '')
           || pg_catalog.chr(10) || s.files::text, 'UTF8')), 'hex')
    from public.app_tg_sends s
   where s.id = p_job
$$;
revoke all on function private.app_tg_send_hash(uuid) from public, anon, service_role;
grant execute on function private.app_tg_send_hash(uuid) to authenticated;

-- 지난 초안 정리: 10분 지난 draft → expired(사람마다 EXPIRED). 열린 초안이 남지 않게.
create function private.app_tg_send_drafts_expire(p_ws uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  update public.app_tg_send_items i set status = 'skipped', reason = 'EXPIRED'
    from public.app_tg_sends s
   where i.job_id = s.id and s.workspace_id = p_ws and s.status = 'draft' and s.draft_expires_at <= pg_catalog.now() and i.status = 'draft';
  update public.app_tg_sends s set status = 'expired', stop_reason = 'EXPIRED', finished_at = pg_catalog.now()
   where s.workspace_id = p_ws and s.status = 'draft' and s.draft_expires_at <= pg_catalog.now();
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
revoke all on function private.app_tg_send_drafts_expire(uuid) from public, anon, service_role;
grant execute on function private.app_tg_send_drafts_expire(uuid) to authenticated;

-- 미리 보기 글(서버가 만든다 — Claude가 꾸미지 않게): 받는 곳 줄(이름·직책·조직 / 단체방 이름·인원수, 텔레그램 이름·아이디 끝 네 자리), 글 전체, 확인 자리.
create function private.app_tg_send_preview_text(p_job uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select '텔레그램에서는 이렇게 보입니다' || pg_catalog.chr(10)
      || '받는 곳(' || (select pg_catalog.count(*) from public.app_tg_send_items i where i.job_id = s.id and i.status = 'draft') || '):' || pg_catalog.chr(10)
      || coalesce((select pg_catalog.string_agg('- ' || case when i.peer_kind = 'user' then '' else '[단체방] ' end || i.name
                     || coalesce(' · ' || (select pg_catalog.string_agg(coalesce(o.name || ' ', '') || coalesce(e ->> 'title', ''), ', ')
                                             from public.app_tg_contacts c cross join lateral pg_catalog.jsonb_array_elements(c.roles) je(e)
                                             left join public.app_suborganizations o on o.workspace_id = c.workspace_id and o.id::text = (e ->> 'org_id')
                                            where c.id = i.contact_id and (e ->> 'until') is null), '')
                     || coalesce(' · ' || (p.e ->> 'member_count') || '명', '')
                     || ' (텔레그램: ' || pg_catalog.regexp_replace(coalesce(p.e ->> 'tg_name', i.name), '[\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]', '', 'g')
                     || ' · …' || pg_catalog.right(i.tg_user_id::text, 4) || ')'
                     || case when c2.id is null then ' — 주소록에 없음' when c2.trusted_at > pg_catalog.now() then ' — 주소록 새 줄(24시간 안)' else '' end,
                     pg_catalog.chr(10) order by i.position)
                     from public.app_tg_send_items i
                     left join public.app_tg_contacts c2 on c2.id = i.contact_id and c2.workspace_id = i.workspace_id and c2.deleted_at is null
                     left join lateral (select e from pg_catalog.jsonb_array_elements(coalesce(s.preview -> 'recipients', '[]'::jsonb)) je(e)
                                         where e ->> 'item_id' = i.id::text limit 1) p on true
                    where i.job_id = s.id and i.status = 'draft'), '')
      || coalesce(pg_catalog.chr(10) || '(10분 안에 같은 글을 받은 ' || nullif((select pg_catalog.count(*) from public.app_tg_send_items i
                    where i.job_id = s.id and i.status = 'skipped' and i.reason = 'DUPLICATE'), 0) || '명은 뺍니다)', '')
      || pg_catalog.chr(10) || '────────' || pg_catalog.chr(10) || s.text || pg_catalog.chr(10) || '────────' || pg_catalog.chr(10)
      || case s.confirm_level when 'strict' then '확인: WORK ON+ → 텔레그램 보내기 → 보낼 글 확인에서 [보내기]를 눌러야 보내집니다(대화의 "예"로는 보내지 않음).'
                              else '확인: 사용자가 "예"라고 하면 보냅니다(10분 안, 한 번만).' end
    from public.app_tg_sends s
   where s.id = p_job
$$;
revoke all on function private.app_tg_send_preview_text(uuid) from public, anon, service_role;
grant execute on function private.app_tg_send_preview_text(uuid) to authenticated;

-- '늘 WORK ON+에서 확인'(세션 표는 API 역할에 닫혀 있어 DEFINER로 읽는다 — 주인만, 참/거짓만).
create function private.app_tg_send_always(p_ws uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.always_app from public.app_tg_send_sessions s where s.workspace_id = p_ws and private.app_is_workspace_owner(p_ws)), false)
$$;
revoke all on function private.app_tg_send_always(uuid) from public, anon, service_role;
grant execute on function private.app_tg_send_always(uuid) to authenticated;

-- 초안 만들기(위임 열쇠 + 주인 + 허용 + 연결). 받는 곳은 주소록 줄(contact_id) 또는 60분 안에 찾은 후보(candidate_user_id). 보내지 않는다.
-- 등급(서버가 정함): 단체방·주소록에 없음·주소록 새 줄(24시간)·6명 넘게·'늘 WORK ON+에서 확인' → strict. 열린 초안은 작업공간마다 하나(옛 것은 cancelled).
create function private.app_tg_send_prepare_core(p_ws uuid, p_text text, p_to jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ready text;
  v_n integer := coalesce(pg_catalog.jsonb_array_length(p_to), 0);
  v_pick jsonb;
  v_missing text;
  v_groups integer;
  v_strict boolean;
  v_hash text;
  v_new integer;
  v_today integer;
  v_gtoday integer;
  v_job uuid;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if coalesce((select auth.jwt()) ->> 'client_id', '') = '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ready := private.app_tg_send_ready(p_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_text is null or pg_catalog.char_length(p_text) not between 1 and 4096 or pg_catalog.jsonb_typeof(p_to) is distinct from 'array' or v_n not between 1 and 20
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_to) je(e)
                 where pg_catalog.jsonb_typeof(e) <> 'object'
                    or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(e)) <> 1
                    or not (   (e ? 'contact_id' and pg_catalog.jsonb_typeof(e -> 'contact_id') = 'string'
                                and (e ->> 'contact_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
                            or (e ? 'candidate_user_id' and pg_catalog.jsonb_typeof(e -> 'candidate_user_id') = 'string'
                                and (e ->> 'candidate_user_id') ~ '^[1-9][0-9]{0,15}$'))) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  delete from public.app_tg_send_candidates c where c.workspace_id = p_ws and c.found_at < pg_catalog.now() - interval '60 minutes';
  -- 받는 곳 풀기: 주소록 줄(지우지 않음·아이디 있음) / 후보(같은 사람이 주소록에 있으면 그 줄로).
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('o', x.o, 'ok', r.peer_id is not null, 'raw', coalesce(x.e ->> 'contact_id', x.e ->> 'candidate_user_id'),
           'kind', r.peer_kind, 'peer', r.peer_id, 'name', r.name, 'username', r.username, 'contact', r.contact_id, 'trusted', coalesce(r.trusted, false)) order by x.o)
    into v_pick
    from pg_catalog.jsonb_array_elements(p_to) with ordinality x(e, o)
    left join lateral (
      select c.peer_kind, c.peer_id, c.name, c.tg_username username, c.id contact_id, c.trusted_at <= pg_catalog.now() trusted
        from public.app_tg_contacts c
       where x.e ? 'contact_id' and c.id::text = (x.e ->> 'contact_id') and c.workspace_id = p_ws and c.deleted_at is null and c.peer_id is not null
      union all
      select 'user', d.tg_user_id, coalesce(k.name, pg_catalog.left(d.name, 128)), d.username, k.id, coalesce(k.trusted_at <= pg_catalog.now(), false)
        from (select c.* from public.app_tg_send_candidates c
               where x.e ? 'candidate_user_id' and c.workspace_id = p_ws and c.tg_user_id::text = (x.e ->> 'candidate_user_id')
                 and c.found_at > pg_catalog.now() - interval '60 minutes'
               order by c.found_at desc limit 1) d
        left join public.app_tg_contacts k on k.workspace_id = p_ws and k.peer_kind = 'user' and k.peer_id = d.tg_user_id and k.deleted_at is null
    ) r on true;
  select pg_catalog.string_agg(e ->> 'raw', ',' order by (e ->> 'o')::integer) into v_missing
    from pg_catalog.jsonb_array_elements(v_pick) je(e) where not (e ->> 'ok')::boolean;
  if v_missing is not null then
    raise exception using errcode = 'PT403', message = 'NOT_CONFIRMED', detail = v_missing;
  end if;
  if (select pg_catalog.count(distinct (e ->> 'kind') || ':' || (e ->> 'peer')) from pg_catalog.jsonb_array_elements(v_pick) je(e)) <> v_n then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select pg_catalog.count(*) filter (where e ->> 'kind' <> 'user'),
         bool_or(e ->> 'kind' <> 'user' or not (e ->> 'trusted')::boolean)
    into v_groups, v_strict
    from pg_catalog.jsonb_array_elements(v_pick) je(e);
  -- 단체방은 한 초안에 하나만, 사람과 섞지 않음(설계 4절).
  if v_groups > 0 and v_n <> 1 then
    raise exception using errcode = '22023', message = 'BAD_INPUT', detail = 'GROUP_ALONE';
  end if;
  v_strict := v_strict or v_n > 5 or private.app_tg_send_always(p_ws);
  -- 열린 초안은 하나: 옛 초안은 안 보냄(cancelled). 지난 초안은 expired.
  perform private.app_tg_send_drafts_expire(p_ws);
  update public.app_tg_send_items i set status = 'skipped', reason = 'CANCELLED'
    from public.app_tg_sends s where i.job_id = s.id and s.workspace_id = p_ws and s.status = 'draft' and i.status = 'draft';
  update public.app_tg_sends s set status = 'cancelled', stop_reason = 'CANCELLED', finished_at = pg_catalog.now()
   where s.workspace_id = p_ws and s.status = 'draft';
  -- 같은 글·같은 곳 10분 안(줄 섬·보냄)은 미리 뺀다. 모두 겹치면 초안을 만들지 않는다.
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_text, 'UTF8')), 'hex');
  select pg_catalog.jsonb_agg(e || pg_catalog.jsonb_build_object('dup', exists (
           select 1 from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
            where s.workspace_id = p_ws and s.text_hash = v_hash and i.tg_user_id = (e ->> 'peer')::bigint and i.peer_kind = e ->> 'kind'
              and i.status in ('queued', 'sent') and s.created_at > pg_catalog.now() - interval '10 minutes')) order by (e ->> 'o')::integer)
    into v_pick from pg_catalog.jsonb_array_elements(v_pick) je(e);
  select pg_catalog.count(*) filter (where not (e ->> 'dup')::boolean) into v_new from pg_catalog.jsonb_array_elements(v_pick) je(e);
  if v_new = 0 then
    raise exception using errcode = 'PT409', message = 'DUPLICATE';
  end if;
  -- 하루(서울 날짜) 50통·단체방 10통을 미리 셈(확인 때 다시 셈).
  select pg_catalog.count(*), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_today, v_gtoday
    from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
   where s.workspace_id = p_ws and s.created_at >= v_day_start and i.status in ('queued', 'sent', 'failed');
  if v_today + v_new > 50 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT';
  end if;
  if v_groups > 0 and v_gtoday + v_groups > 10 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT', detail = 'GROUP';
  end if;
  insert into public.app_tg_sends(workspace_id, text, text_hash, recipient_count, status, drafted_at, draft_expires_at, content_hash, confirm_level)
  values (p_ws, p_text, v_hash, v_n, 'draft', pg_catalog.now(), pg_catalog.now() + interval '10 minutes', pg_catalog.repeat('0', 64),
          case when v_strict then 'strict' else 'normal' end)
  returning id into v_job;
  begin
    insert into public.app_tg_send_items(job_id, workspace_id, position, tg_user_id, peer_kind, contact_id, name, username, status, reason)
    select v_job, p_ws, (e ->> 'o')::integer, (e ->> 'peer')::bigint, e ->> 'kind', (e ->> 'contact')::uuid, pg_catalog.left(e ->> 'name', 128),
           case when (e ->> 'username') ~ '^[A-Za-z0-9_]{4,32}$' then e ->> 'username' end,
           case when (e ->> 'dup')::boolean then 'skipped' else 'draft' end, case when (e ->> 'dup')::boolean then 'DUPLICATE' end
      from pg_catalog.jsonb_array_elements(v_pick) je(e);
  exception when check_violation then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end;
  update public.app_tg_sends s set content_hash = private.app_tg_send_hash(v_job) where s.id = v_job;
  return (select pg_catalog.jsonb_build_object('draft_id', s.id, 'content_hash', s.content_hash, 'confirm_level', s.confirm_level,
            'expires_at', s.draft_expires_at, 'preview_text', private.app_tg_send_preview_text(s.id),
            'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'peer_kind', i.peer_kind, 'id_tail', pg_catalog.right(i.tg_user_id::text, 4),
                             'name', i.name, 'contact_id', i.contact_id, 'status', i.status, 'reason', i.reason) order by i.position)
                             from public.app_tg_send_items i where i.job_id = s.id))
            from public.app_tg_sends s where s.id = v_job);
end
$$;
revoke all on function private.app_tg_send_prepare_core(uuid, text, jsonb) from public, anon, service_role;
grant execute on function private.app_tg_send_prepare_core(uuid, text, jsonb) to authenticated;

-- 확인 → 줄 세우기. 자리(p_via)는 부른 열쇠와 맞아야 한다: chat = 위임 열쇠(Claude), app = 일반 로그인(사람 단추). strict는 app만.
-- 한 번만(행 잠금·draft만), 10분, 해시 세 개(입력·저장·다시 계산)가 같아야. 보내는 중 하나·하루 50통·단체방 10통·10분 중복을 다시 본다.
create function private.app_tg_send_confirm_core(p_ws uuid, p_job uuid, p_hash text, p_via text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delegated boolean := coalesce((select auth.jwt()) ->> 'client_id', '') <> '';
  v_s public.app_tg_sends%rowtype;
  v_ready text;
  v_new integer;
  v_today integer;
  v_gtoday integer;
  v_groups integer;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if (select auth.uid()) is null or p_via is null or (p_via = 'chat') <> v_delegated or p_via not in ('chat', 'app') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ready := private.app_tg_send_ready(p_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_job is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select s.* into v_s from public.app_tg_sends s where s.id = p_job and s.workspace_id = p_ws for update;
  if v_s.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_s.status <> 'draft' then
    raise exception using errcode = 'PT409', message = case when v_s.status = 'expired' and v_s.drafted_at is not null then 'DRAFT_EXPIRED'
                                                             when v_s.status = 'cancelled' then 'DRAFT_CANCELLED' else 'DRAFT_USED' end;
  end if;
  if v_s.draft_expires_at <= pg_catalog.now() then
    perform private.app_tg_send_drafts_expire(p_ws);
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'DRAFT_EXPIRED');
  end if;
  if p_hash <> v_s.content_hash or private.app_tg_send_hash(v_s.id) <> v_s.content_hash then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  if p_via = 'chat' and (v_s.confirm_level <> 'normal' or private.app_tg_send_always(p_ws)) then
    raise exception using errcode = 'PT403', message = 'NEEDS_APP_CONFIRM';
  end if;
  -- 오래된 일 정리(1단계 줄 세우기와 같은 규칙) 뒤 보내는 중 하나.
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
  -- 초안 뒤에 같은 글이 나간 곳은 뺀다.
  update public.app_tg_send_items i set status = 'skipped', reason = 'DUPLICATE'
   where i.job_id = v_s.id and i.status = 'draft'
     and exists (select 1 from public.app_tg_send_items j join public.app_tg_sends s on s.id = j.job_id
                  where s.workspace_id = p_ws and s.id <> v_s.id and s.text_hash = v_s.text_hash and j.tg_user_id = i.tg_user_id and j.peer_kind = i.peer_kind
                    and j.status in ('queued', 'sent') and s.created_at > pg_catalog.now() - interval '10 minutes');
  select pg_catalog.count(*), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_new, v_groups
    from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'draft';
  if v_new = 0 then
    raise exception using errcode = 'PT409', message = 'DUPLICATE';
  end if;
  select pg_catalog.count(*), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_today, v_gtoday
    from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
   where s.workspace_id = p_ws and s.created_at >= v_day_start and i.status in ('queued', 'sent', 'failed');
  if v_today + v_new > 50 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT';
  end if;
  if v_groups > 0 and v_gtoday + v_groups > 10 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT', detail = 'GROUP';
  end if;
  -- 줄 세움: created_at은 '줄 선 시각'(1단계 잡기 2분 규칙이 그대로 돈다), 초안 시각은 drafted_at.
  update public.app_tg_send_items i set status = 'queued' where i.job_id = v_s.id and i.status = 'draft';
  update public.app_tg_sends s
     set status = 'queued', created_at = pg_catalog.now(), confirmed_at = pg_catalog.now(), confirm_via = p_via
   where s.id = v_s.id;
  update public.app_tg_contacts c set send_count = c.send_count + 1, last_sent_at = pg_catalog.now()
   where c.workspace_id = p_ws and c.id in (select i.contact_id from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'queued' and i.contact_id is not null);
  return pg_catalog.jsonb_build_object('ok', true, 'job_id', v_s.id, 'confirm_via', p_via,
    'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'peer_kind', i.peer_kind, 'name', i.name, 'username', i.username,
                     'status', case i.status when 'queued' then 'sending' else i.status end, 'reason', i.reason) order by i.position)
                     from public.app_tg_send_items i where i.job_id = v_s.id));
end
$$;
revoke all on function private.app_tg_send_confirm_core(uuid, uuid, text, text) from public, anon, service_role;
grant execute on function private.app_tg_send_confirm_core(uuid, uuid, text, text) to authenticated;

-- 안 보냄: 열린 초안 → cancelled(사람마다 CANCELLED). 내 작업공간 초안만.
create function private.app_tg_send_cancel_core(p_ws uuid, p_job uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if (select auth.uid()) is null or private.app_tg_send_ready(p_ws, false) <> 'ok' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  update public.app_tg_send_items i set status = 'skipped', reason = 'CANCELLED'
    from public.app_tg_sends s where i.job_id = s.id and s.id = p_job and s.workspace_id = p_ws and s.status = 'draft' and i.status = 'draft';
  update public.app_tg_sends s set status = 'cancelled', stop_reason = 'CANCELLED', finished_at = pg_catalog.now()
   where s.id = p_job and s.workspace_id = p_ws and s.status = 'draft';
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'draft_id', p_job, 'status', 'cancelled');
end
$$;
revoke all on function private.app_tg_send_cancel_core(uuid, uuid) from public, anon, service_role;
grant execute on function private.app_tg_send_cancel_core(uuid, uuid) to authenticated;

create function private.app_mcp_w_tg_send_prepare(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_text text;
  v_r jsonb;
begin
  perform private.app_mcp_w_keys(p_args, array['text', 'to']);
  v_ws := private.app_mcp_write_gate('web2_tg_send_prepare');
  v_text := private.app_mcp_w_text(p_args, 'text', 4096, true);
  if v_text is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_r := private.app_tg_send_prepare_core(v_ws, v_text, p_args -> 'to');
  perform private.app_mcp_write_note(v_ws, 'web2_tg_send_prepare', 'tg_send', (v_r ->> 'draft_id')::uuid, null, 'prepare', null,
    pg_catalog.jsonb_array_length(v_r -> 'recipients'), pg_catalog.char_length(v_text), null);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_send', 'action', 'prepare') || v_r);
end
$$;
revoke all on function private.app_mcp_w_tg_send_prepare(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_send_prepare(jsonb) to authenticated;

create function private.app_mcp_w_tg_send_confirm(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_job uuid;
  v_r jsonb;
begin
  perform private.app_mcp_w_keys(p_args, array['draft_id', 'content_hash']);
  v_ws := private.app_mcp_write_gate('web2_tg_send_confirm');
  v_job := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'draft_id', 36, false));
  if v_job is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_r := private.app_tg_send_confirm_core(v_ws, v_job, private.app_mcp_w_text(p_args, 'content_hash', 64, false), 'chat');
  if not (v_r ->> 'ok')::boolean then
    raise exception using errcode = 'PT409', message = v_r ->> 'reason';
  end if;
  perform private.app_mcp_write_note(v_ws, 'web2_tg_send_confirm', 'tg_send', v_job, null, 'confirm', null,
    pg_catalog.jsonb_array_length(v_r -> 'recipients'), null, null);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_send', 'action', 'confirm',
    'job_id', v_r -> 'job_id', 'recipients', v_r -> 'recipients'));
end
$$;
revoke all on function private.app_mcp_w_tg_send_confirm(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_send_confirm(jsonb) to authenticated;

create function private.app_mcp_w_tg_send_cancel(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_job uuid;
  v_r jsonb;
begin
  perform private.app_mcp_w_keys(p_args, array['draft_id']);
  v_ws := private.app_mcp_write_gate('web2_tg_send_cancel');
  v_job := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'draft_id', 36, false));
  if v_job is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_r := private.app_tg_send_cancel_core(v_ws, v_job);
  perform private.app_mcp_write_note(v_ws, 'web2_tg_send_cancel', 'tg_send', v_job, null, 'cancel', null, null, null, null);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_send', 'action', 'cancel', 'draft_id', v_job));
end
$$;
revoke all on function private.app_mcp_w_tg_send_cancel(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_send_cancel(jsonb) to authenticated;

-- 묶음 도구 이름(고정 목록): 앞 일곱 + 텔레그램 2단계 여섯.
create or replace function private.app_mcp_write_ext_tools()
returns text[]
language sql
immutable
security invoker
set search_path = ''
as $$
  select array['web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set',
               'web2_tg_recipients_find', 'web2_tg_send', 'web2_tg_sends_list',
               'web2_tg_contacts_resolve', 'web2_tg_contact_save', 'web2_tg_contact_trash', 'web2_tg_send_prepare', 'web2_tg_send_confirm', 'web2_tg_send_cancel']::text[]
$$;
revoke all on function private.app_mcp_write_ext_tools() from public, anon, service_role;
grant execute on function private.app_mcp_write_ext_tools() to authenticated;

-- 묶음 갈래: 이름 고정 case, 동적 SQL 없음.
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
  elsif p_tool = 'web2_tg_contacts_resolve' then
    return private.app_mcp_w_tg_contacts_resolve(p_args);
  elsif p_tool = 'web2_tg_contact_save' then
    return private.app_mcp_w_tg_contact_save(p_args);
  elsif p_tool = 'web2_tg_contact_trash' then
    return private.app_mcp_w_tg_contact_trash(p_args);
  elsif p_tool = 'web2_tg_send_prepare' then
    return private.app_mcp_w_tg_send_prepare(p_args);
  elsif p_tool = 'web2_tg_send_confirm' then
    return private.app_mcp_w_tg_send_confirm(p_args);
  elsif p_tool = 'web2_tg_send_cancel' then
    return private.app_mcp_w_tg_send_cancel(p_args);
  end if;
  raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
end
$$;
revoke all on function private.app_mcp_write_ext(text, jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_write_ext(text, jsonb) to authenticated;

-- ⑤ 화면 함수(일반 로그인만, 위임 열쇠 거절) ----------------------------------------------------------------------

-- WORK ON+ '보낼 글 확인' [보내기]: strict·normal 모두. 작업공간은 부른 사람 자신(auth.uid())에서만.
create function public.app_tg_send_app_confirm(p_job uuid, p_hash text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ws := private.app_tg_send_my_ws();
  if v_ws is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  return private.app_tg_send_confirm_core(v_ws, p_job, p_hash, 'app');
end
$$;
revoke all on function public.app_tg_send_app_confirm(uuid, text) from public, anon, service_role;
grant execute on function public.app_tg_send_app_confirm(uuid, text) to authenticated;

create function public.app_tg_send_app_cancel(p_job uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ws := private.app_tg_send_my_ws();
  if v_ws is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  return private.app_tg_send_cancel_core(v_ws, p_job);
end
$$;
revoke all on function public.app_tg_send_app_cancel(uuid) from public, anon, service_role;
grant execute on function public.app_tg_send_app_cancel(uuid) to authenticated;

-- 확인 칸: 열린 초안(10분 안) + '늘 WORK ON+에서 확인' 값. 주인 읽기 정책으로 읽는다.
create function public.app_tg_send_drafts_open()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then
    return pg_catalog.jsonb_build_object('allowed', false);
  end if;
  v_ws := private.app_tg_send_my_ws();
  if v_ws is null then
    return pg_catalog.jsonb_build_object('allowed', false);
  end if;
  return pg_catalog.jsonb_build_object('allowed', true, 'always_app', private.app_tg_send_always(v_ws),
    'drafts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('draft_id', s.id, 'content_hash', s.content_hash, 'confirm_level', s.confirm_level,
                 'drafted_at', s.drafted_at, 'expires_at', s.draft_expires_at, 'text', s.text, 'preview', s.preview,
                 'preview_text', private.app_tg_send_preview_text(s.id),
                 'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'peer_kind', i.peer_kind, 'name', i.name,
                                  'contact_id', i.contact_id, 'id_tail', pg_catalog.right(i.tg_user_id::text, 4), 'status', i.status, 'reason', i.reason) order by i.position)
                                  from public.app_tg_send_items i where i.job_id = s.id)) order by s.drafted_at desc)
                 from public.app_tg_sends s
                where s.workspace_id = v_ws and s.status = 'draft' and s.draft_expires_at > pg_catalog.now()), '[]'::jsonb));
end
$$;
revoke all on function public.app_tg_send_drafts_open() from public, anon, service_role;
grant execute on function public.app_tg_send_drafts_open() to authenticated;

-- '늘 WORK ON+에서 확인' 켜기·끄기(사람만 — Claude는 바꿀 수 없다).
create function private.app_tg_send_always_put(p_ws uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' or p_on is null
     or p_ws is null or p_ws is distinct from private.app_tg_send_my_ws() then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  insert into public.app_tg_send_sessions(workspace_id, always_app) values (p_ws, p_on)
  on conflict (workspace_id) do update set always_app = excluded.always_app, updated_at = pg_catalog.now()
    where public.app_tg_send_sessions.workspace_id = p_ws;
  return p_on;
end
$$;
revoke all on function private.app_tg_send_always_put(uuid, boolean) from public, anon, service_role;
grant execute on function private.app_tg_send_always_put(uuid, boolean) to authenticated;

create function public.app_tg_send_always_set(p_on boolean)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' or private.app_tg_send_my_ws() is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'always_app', private.app_tg_send_always_put(private.app_tg_send_my_ws(), p_on));
end
$$;
revoke all on function public.app_tg_send_always_set(boolean) from public, anon, service_role;
grant execute on function public.app_tg_send_always_set(boolean) to authenticated;

-- ⑥ 서버 키(service_role) 전용 -------------------------------------------------------------------------------------

-- Edge가 초안 받는 곳을 텔레그램에서 다시 확인할 자료: 열린 초안(10분 안)·허용·연결일 때만. 작업공간은 초안에서.
create function public.app_tg_send_draft_open(p_job uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.app_tg_sends%rowtype;
  v_ct text;
begin
  select s.* into v_s from public.app_tg_sends s where s.id = p_job and s.status = 'draft' and s.draft_expires_at > pg_catalog.now();
  if v_s.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if not exists (select 1 from public.app_operator_features f where f.workspace_id = v_s.workspace_id and f.feature = 'tg_send') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  select ss.session_ct into v_ct from public.app_tg_send_sessions ss where ss.workspace_id = v_s.workspace_id and ss.status = 'connected';
  if v_ct is null then
    raise exception using errcode = 'PT403', message = 'TG_NOT_CONNECTED';
  end if;
  return pg_catalog.jsonb_build_object('draft_id', v_s.id, 'workspace_id', v_s.workspace_id, 'confirm_level', v_s.confirm_level, 'session_ct', v_ct,
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'peer_kind', i.peer_kind, 'peer_id', i.tg_user_id::text, 'name', i.name,
               'access_hash', coalesce((select c.access_hash::text from public.app_tg_contacts c where c.id = i.contact_id and c.workspace_id = i.workspace_id),
                                       (select c.access_hash::text from public.app_tg_send_candidates c
                                         where c.workspace_id = i.workspace_id and c.tg_user_id = i.tg_user_id order by c.found_at desc limit 1))) order by i.position)
               from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'draft'), '[]'::jsonb));
end
$$;
revoke all on function public.app_tg_send_draft_open(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_draft_open(uuid) to service_role;

-- 미리 보기 채움(Edge가 텔레그램에서 확인한 이름·인원수, 알림 보냈는지): 열린 초안에만. 해시는 바뀌지 않는다(받는 곳·글이 그대로).
-- {recipients: [{item_id, tg_name, member_count, is_admin, slow_mode}], notified}. 서버가 다시 만든 미리 보기 글을 돌려준다.
create function public.app_tg_send_preview_put(p_job uuid, p_preview jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if pg_catalog.jsonb_typeof(p_preview) is distinct from 'object' or pg_catalog.octet_length(p_preview::text) > 20000
     or exists (select 1 from pg_catalog.jsonb_object_keys(p_preview) k where k not in ('recipients', 'notified'))
     or (p_preview ? 'notified' and pg_catalog.jsonb_typeof(p_preview -> 'notified') <> 'boolean')
     or pg_catalog.jsonb_typeof(coalesce(p_preview -> 'recipients', '[]'::jsonb)) <> 'array'
     or pg_catalog.jsonb_array_length(coalesce(p_preview -> 'recipients', '[]'::jsonb)) > 20
     or exists (select 1 from pg_catalog.jsonb_array_elements(coalesce(p_preview -> 'recipients', '[]'::jsonb)) je(e)
                 where pg_catalog.jsonb_typeof(e) <> 'object'
                    or exists (select 1 from pg_catalog.jsonb_object_keys(e) k where k not in ('item_id', 'tg_name', 'member_count', 'is_admin', 'slow_mode'))
                    or pg_catalog.jsonb_typeof(e -> 'item_id') is distinct from 'string'
                    or not exists (select 1 from public.app_tg_send_items i where i.job_id = p_job and i.id::text = (e ->> 'item_id'))
                    or (e ? 'tg_name' and (pg_catalog.jsonb_typeof(e -> 'tg_name') <> 'string' or pg_catalog.char_length(e ->> 'tg_name') not between 1 and 128
                                           or (e ->> 'tg_name') ~ '[\x01-\x1f\x7f]'))
                    or (e ? 'member_count' and pg_catalog.jsonb_typeof(e -> 'member_count') <> 'null'
                        and (pg_catalog.jsonb_typeof(e -> 'member_count') <> 'number' or (e ->> 'member_count') !~ '^[0-9]{1,7}$'))
                    or (e ? 'is_admin' and pg_catalog.jsonb_typeof(e -> 'is_admin') <> 'boolean')
                    or (e ? 'slow_mode' and pg_catalog.jsonb_typeof(e -> 'slow_mode') <> 'boolean')) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  update public.app_tg_sends s set preview = p_preview
   where s.id = p_job and s.status = 'draft' and s.draft_expires_at > pg_catalog.now();
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'preview_text', private.app_tg_send_preview_text(p_job));
end
$$;
revoke all on function public.app_tg_send_preview_put(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_preview_put(uuid, jsonb) to service_role;

-- 일 잡기(같은 서명·같은 권한으로 다시): 줄 선 지 2분 안의 일만. access_hash는 주소록 줄 먼저, 없으면 찾기 후보. peer_kind를 함께 준다.
create or replace function public.app_tg_send_claim(p_job uuid)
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
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'user_id', i.tg_user_id::text, 'peer_kind', i.peer_kind, 'name', i.name,
               'access_hash', coalesce((select c.access_hash::text from public.app_tg_contacts c where c.id = i.contact_id and c.workspace_id = v_s.workspace_id),
                                       (select c.access_hash::text from public.app_tg_send_candidates c
                                         where c.workspace_id = v_s.workspace_id and c.tg_user_id = i.tg_user_id order by c.found_at desc limit 1)))
               order by i.position)
               from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'queued'), '[]'::jsonb));
end
$$;
revoke all on function public.app_tg_send_claim(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_claim(uuid) to service_role;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261217140000', 'tg_send_2_db', array['TGSEND2 PR2: new RLS table app_tg_contacts (owner select and column-limited update plus restrictive tg_send feature policy, access_hash server-only, inserts only through functions, touch trigger marks Claude edits untrusted for 24 hours); app_tg_sends gains draft columns and draft/cancelled states, app_tg_send_items gains draft state, peer_kind and contact_id, app_tg_send_sessions gains always_app; Claude write bundle tools web2_tg_contacts_resolve, web2_tg_contact_save, web2_tg_contact_trash, web2_tg_send_prepare, web2_tg_send_confirm (normal level only), web2_tg_send_cancel through private.app_mcp_write_ext behind the existing gate; server-enforced draft: 10 minutes, one use, content hash recomputed, server-decided confirm level, strict needs the normal-login screen function app_tg_send_app_confirm; screen functions app_tg_send_app_cancel, app_tg_send_drafts_open, app_tg_send_always_set (normal login only); service_role-only app_tg_send_draft_open, app_tg_send_preview_put, app_tg_send_claim recreated with contact access_hash and peer_kind; app_mcp_write_log checks add six tools, kind tg_contact, actions prepare confirm cancel; no anon or PUBLIC grant, no RLS weakening, no collab path, no L1 change']);
commit;
