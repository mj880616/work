begin;
-- FORGETWORK ①-a(요청 4411, 설계 docs/design/forget-work-repurpose.md 2절): 업무 '잊지 말기'의 새 쓰임 ① '기다리는 것' — 텔레그램·통화에서
-- 상대가 나에게 '보내 드릴게요·회신하겠습니다'처럼 약속한 것 한 줄을 담는 새 표. 사용자 결정(2026-12-14 19:02): 기한 없는 약속은 3일 뒤 '기다리는 것'.
-- 앱·Edge 변경은 이 migration에 없다(collector-feed가 줄을 넣는 것은 ①-b, 화면은 ①-c — 이 DB 적용 뒤).
--
-- 무엇:
--   새 표 public.app_waiting_items: 누가(이름표 열쇠·표시 이름 40자)·무엇(100자)·기한(없으면 비움)·말한 날·출처(telegram/call, 수집 항목 id)·
--     상태(waiting 기다림 / received 받음 / dropped 됐어)·저절로 닫힘 표시·다시 알림 시각. 대화 원문 칸이 없다.
--   RLS 켬. 정책: 소유자 읽기·소유자 고치기(authenticated만, private.app_is_workspace_owner) + restrictive(운영자 기능 calls|telegram, 출처별).
--   authenticated: 읽기 + status·remind_at·decided_at·updated_at 고치기만(넣기·지우기 없음).
--   service_role(collector-feed): 칸별 넣기 + 열 칸 읽기(같은 약속 다시 넣지 않기·저절로 닫힘 재료) + status·auto_closed·decided_at·updated_at 고치기(상대가 보냄 → 받음).
--   새 트리거 함수 private.app_waiting_feature_guard()(SECURITY DEFINER, 빈 search_path, 실행권 전부 회수) + BEFORE INSERT OR UPDATE 트리거:
--     출처의 운영자 기능(calls|telegram)이 허용되지 않은 작업공간에는 어떤 역할로도 줄을 넣거나 고치지 못한다(가족 기록 표와 같은 방식).
-- 안 하는 것: 기존 표·칸·정책·권한·함수 변경, 기존 줄 변경, anon·PUBLIC 권한, RLS 약화, rtw_* 객체, 지우기 권한.
-- 짝: docs/20261216200000_waiting_items.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261216200000')
     or to_regclass('public.app_waiting_items') is not null
     or to_regprocedure('private.app_waiting_feature_guard()') is not null
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_feed_items') is null
     or to_regclass('public.app_operator_features') is null
     or to_regprocedure('private.app_workspace_has_feature(uuid,text)') is null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'WAITING_ITEMS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create table public.app_waiting_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  origin text not null,
  who_key text,
  who_name text not null,
  what text not null,
  due_day date,
  said_day date not null,
  feed_item_id uuid references public.app_feed_items(id) on delete set null,
  source_ref text not null,
  status text not null default 'waiting',
  auto_closed boolean not null default false,
  remind_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_waiting_items_ref_unique unique (workspace_id, source_ref),
  constraint app_waiting_items_origin_check check (origin in ('telegram', 'call')),
  constraint app_waiting_items_who_key_check check (who_key is null or who_key ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  constraint app_waiting_items_who_name_check check (char_length(who_name) between 1 and 40 and who_name !~ '[[:cntrl:]]'),
  constraint app_waiting_items_what_check check (char_length(what) between 1 and 100 and what !~ '[[:cntrl:]]'),
  constraint app_waiting_items_source_ref_check check (source_ref ~ '^wait:(tg|call):[A-Za-z0-9_.:-]{1,190}$'),
  constraint app_waiting_items_status_check check (status in ('waiting', 'received', 'dropped')),
  constraint app_waiting_items_decided_check check ((status = 'waiting') = (decided_at is null)),
  constraint app_waiting_items_auto_check check (not auto_closed or status = 'received')
);
create index app_waiting_items_status_idx on public.app_waiting_items (workspace_id, status, said_day desc);
create index app_waiting_items_who_idx on public.app_waiting_items (workspace_id, who_key) where status = 'waiting';
alter table public.app_waiting_items enable row level security;
revoke all on table public.app_waiting_items from public, anon, authenticated, service_role;
create policy app_waiting_items_owner_select on public.app_waiting_items
  for select to authenticated using (private.app_is_workspace_owner(workspace_id));
create policy app_waiting_items_owner_update on public.app_waiting_items
  for update to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
create policy op_feature_all on public.app_waiting_items as restrictive for all to authenticated
  using (private.app_workspace_has_feature(workspace_id, case origin when 'call' then 'calls' else 'telegram' end))
  with check (private.app_workspace_has_feature(workspace_id, case origin when 'call' then 'calls' else 'telegram' end));
grant select on table public.app_waiting_items to authenticated;
grant update (status, remind_at, decided_at, updated_at) on table public.app_waiting_items to authenticated;
grant insert (workspace_id, origin, who_key, who_name, what, due_day, said_day, feed_item_id, source_ref) on table public.app_waiting_items to service_role;
grant select (id, workspace_id, origin, who_key, what, due_day, said_day, source_ref, status, created_at) on table public.app_waiting_items to service_role;
grant update (status, auto_closed, decided_at, updated_at) on table public.app_waiting_items to service_role;

-- 쓰기 길목: 출처의 운영자 기능이 없는 작업공간에는 어떤 역할로도 넣거나 고치지 못한다.
create function private.app_waiting_feature_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.app_operator_features f
                  where f.workspace_id = new.workspace_id
                    and f.feature = case new.origin when 'call' then 'calls' else 'telegram' end) then
    raise exception using errcode = '42501', message = 'OPERATOR_FEATURE_REQUIRED';
  end if;
  return new;
end
$$;
revoke all on function private.app_waiting_feature_guard() from public, anon, authenticated, service_role;
create trigger trg_waiting_feature_guard before insert or update on public.app_waiting_items
  for each row execute function private.app_waiting_feature_guard();

-- 마지막 확인: 어긋나면 전체 취소.
do $$
begin
  if not exists (select 1 from pg_class where oid = 'public.app_waiting_items'::regclass and relrowsecurity and not relforcerowsecurity)
     or (select count(*) from pg_policy where polrelid = 'public.app_waiting_items'::regclass) <> 3
     or (select count(*) from pg_policy where polrelid = 'public.app_waiting_items'::regclass and polroles = array['authenticated'::regrole]::oid[]) <> 3
     or (select count(*) from pg_policy where polrelid = 'public.app_waiting_items'::regclass and not polpermissive) <> 1
     or exists (select 1 from pg_class where oid = 'public.app_waiting_items'::regclass and coalesce(relacl::text, '') ~ '(^|[{,])(anon)?=')
     or exists (select 1 from pg_attribute where attrelid = 'public.app_waiting_items'::regclass and attacl::text ~ '(^|[{,])(anon)?=')
     or has_table_privilege('anon', 'public.app_waiting_items', 'select,insert,update,delete')
     or has_any_column_privilege('anon', 'public.app_waiting_items', 'select,insert,update')
     or has_table_privilege('authenticated', 'public.app_waiting_items', 'insert')
     or has_table_privilege('authenticated', 'public.app_waiting_items', 'delete')
     or has_column_privilege('authenticated', 'public.app_waiting_items', 'what', 'update')
     or has_column_privilege('authenticated', 'public.app_waiting_items', 'workspace_id', 'update')
     or has_column_privilege('authenticated', 'public.app_waiting_items', 'auto_closed', 'update')
     or not has_column_privilege('authenticated', 'public.app_waiting_items', 'status', 'update')
     or has_table_privilege('service_role', 'public.app_waiting_items', 'delete')
     or has_column_privilege('service_role', 'public.app_waiting_items', 'status', 'insert')
     or has_column_privilege('service_role', 'public.app_waiting_items', 'what', 'update')
     or has_column_privilege('service_role', 'public.app_waiting_items', 'who_name', 'select')
     or not has_column_privilege('service_role', 'public.app_waiting_items', 'source_ref', 'select')
     or not has_column_privilege('service_role', 'public.app_waiting_items', 'status', 'update')
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_waiting_feature_guard()') and prosecdef
         and proconfig = array['search_path=""'] and coalesce(proacl::text, '') !~ '(^|[{,])=') <> 1
     or has_function_privilege('authenticated', to_regprocedure('private.app_waiting_feature_guard()'), 'execute')
     or has_function_privilege('service_role', to_regprocedure('private.app_waiting_feature_guard()'), 'execute')
     or (select count(*) from pg_trigger where tgrelid = 'public.app_waiting_items'::regclass and not tgisinternal) <> 1 then
    raise exception 'WAITING_ITEMS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261216200000', 'waiting_items', array['FORGETWORK ①-a: new table app_waiting_items (a promise someone made to the owner in telegram/call, one line, no raw text column; owner select/update policies and restrictive op_feature_all (calls|telegram by origin) for authenticated; authenticated select + update of status/remind_at/decided_at/updated_at only; service_role column insert + ten-column select + update of status/auto_closed/decided_at/updated_at); new SECURITY DEFINER trigger function private.app_waiting_feature_guard (empty search_path, nobody executes) blocking writes outside calls/telegram workspaces; no anon/PUBLIC, no delete, no change to existing tables, policies, grants, functions or rows']);
commit;
