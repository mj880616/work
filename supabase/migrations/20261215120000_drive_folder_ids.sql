begin;
-- DRVFIX(사용자 12/15 요청): 앱이 드라이브 폴더를 못 찾아 새로 만들던 문제를 구조로 고친다 — DB 부분.
-- 무엇:
--  ① public.app_drive_settings에 앱 폴더 id 칸 넷(모두 비어 있을 수 있음, 드라이브 id 모양만): backup_folder_id(내 기록 백업 맨 위),
--     read_copy_folder_id(읽기용 사본), ledger_backup_folder_id(원장 백업), edit_backup_folder_id(편집 백업). 값은 Edge 함수가 서버 키로 쓴다
--     (_shared/app-folder-store.mjs). 기존 칸·정책·표 권한은 바꾸지 않는다(새 칸은 기존 표 권한을 그대로 따른다).
--  ② 새 표 public.app_drive_folder_locks(작업공간·열쇠마다 한 줄, 시간이 지나면 풀리는 잠금). RLS 켬·정책 없음·API 역할 권한 없음.
--  ③ 서버 키(service_role) 전용 함수 둘: app_drive_folder_lock_take(잡으면 잠금표, 남이 잡고 있으면 null)·app_drive_folder_lock_free.
--     SECURITY DEFINER + search_path '' + anon·authenticated·PUBLIC 실행권 없음. 작업공간 id는 Edge가 로그인 확인 뒤 정한 값만 넘긴다.
-- 안 하는 것: anon·PUBLIC 권한, RLS 끄기, 기존 정책·권한 변경, 기존 자료 변경, rtw_*.
-- 짝: docs/20261215120000_drive_folder_ids.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261215120000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261010180000' and name = 'basket2_drive_folder') <> 1
     or to_regclass('public.app_drive_settings') is null
     or to_regclass('public.app_workspaces') is null
     or not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
          where i.indrelid = to_regclass('public.app_drive_settings') and a.attname = 'workspace_id'
            and i.indisunique and i.indimmediate and i.indisvalid and i.indnkeyatts = 1 and i.indpred is null)
     or exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.app_drive_settings') and not a.attisdropped
          and a.attname in ('backup_folder_id', 'read_copy_folder_id', 'ledger_backup_folder_id', 'edit_backup_folder_id'))
     or to_regclass('public.app_drive_folder_locks') is not null
     or to_regprocedure('public.app_drive_folder_lock_take(uuid,text,integer)') is not null
     or to_regprocedure('public.app_drive_folder_lock_free(uuid,text,uuid)') is not null then
    raise exception 'DRIVE_FOLDER_IDS_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- ① 앱 폴더 id 칸 -----------------------------------------------------------------------------------------
alter table public.app_drive_settings add column backup_folder_id text;
alter table public.app_drive_settings add column read_copy_folder_id text;
alter table public.app_drive_settings add column ledger_backup_folder_id text;
alter table public.app_drive_settings add column edit_backup_folder_id text;
alter table public.app_drive_settings add constraint app_drive_settings_app_folder_ids_check check (
  (backup_folder_id is null or backup_folder_id ~ '^[A-Za-z0-9_-]{10,200}$')
  and (read_copy_folder_id is null or read_copy_folder_id ~ '^[A-Za-z0-9_-]{10,200}$')
  and (ledger_backup_folder_id is null or ledger_backup_folder_id ~ '^[A-Za-z0-9_-]{10,200}$')
  and (edit_backup_folder_id is null or edit_backup_folder_id ~ '^[A-Za-z0-9_-]{10,200}$'));

-- ② 잠금 표 -------------------------------------------------------------------------------------------------
create table public.app_drive_folder_locks (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  lock_key text not null,
  ticket uuid not null,
  locked_until timestamptz not null,
  constraint app_drive_folder_locks_pkey primary key (workspace_id, lock_key),
  constraint app_drive_folder_locks_key_check check (lock_key ~ '^[a-z_]{1,24}(:[a-z_]{1,24})?$')
);
alter table public.app_drive_folder_locks enable row level security;
revoke all on table public.app_drive_folder_locks from public, anon, authenticated, service_role;

-- ③ 잠금 함수(서버 키 전용) --------------------------------------------------------------------------------
create function public.app_drive_folder_lock_take(p_workspace uuid, p_key text, p_seconds integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket uuid;
begin
  if p_workspace is null or p_key is null or p_key !~ '^[a-z_]{1,24}(:[a-z_]{1,24})?$' or p_seconds is null or p_seconds < 10 or p_seconds > 900 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  insert into public.app_drive_folder_locks as l (workspace_id, lock_key, ticket, locked_until)
  values (p_workspace, p_key, pg_catalog.gen_random_uuid(), pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => p_seconds))
  on conflict (workspace_id, lock_key) do update
    set ticket = excluded.ticket, locked_until = excluded.locked_until
    where l.locked_until < pg_catalog.clock_timestamp()
  returning l.ticket into v_ticket;
  return v_ticket;
end
$$;
revoke all on function public.app_drive_folder_lock_take(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.app_drive_folder_lock_take(uuid, text, integer) to service_role;

create function public.app_drive_folder_lock_free(p_workspace uuid, p_key text, p_ticket uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_workspace is null or p_key is null or p_ticket is null then
    return false;
  end if;
  delete from public.app_drive_folder_locks l where l.workspace_id = p_workspace and l.lock_key = p_key and l.ticket = p_ticket;
  return found;
end
$$;
revoke all on function public.app_drive_folder_lock_free(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.app_drive_folder_lock_free(uuid, text, uuid) to service_role;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261215120000', 'drive_folder_ids', array['DRVFIX: app_drive_settings adds nullable drive id columns backup_folder_id, read_copy_folder_id, ledger_backup_folder_id, edit_backup_folder_id with a shape check (existing grants and policies unchanged); new table app_drive_folder_locks (RLS on, no policies, no API role grants); service_role-only security definer functions app_drive_folder_lock_take and app_drive_folder_lock_free with fixed search path; no anon or PUBLIC grant, no RLS weakening, no data change']);
commit;
