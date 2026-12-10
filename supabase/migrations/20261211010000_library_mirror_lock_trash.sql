begin;
-- LIBX2(요청 #4000, 사용자 원칙 12/10 "드라이브 폴더 = DB = 화면, 셋이 늘 같아야"): 자료실 드라이브 맞추기(Edge workspace-drive drive-mirror)의 구조 문제 1~3.
-- 무엇:
--  1) 새 함수 public.app_library_trashed_drive_folders(p_workspace uuid) -> jsonb [{id, drive_folder_id}]
--     휴지통에 든 자료실 폴더 중 짝 드라이브 폴더가 있는 것의 id만(이름·내용 없음). 맞추기가 그 짝 드라이브 폴더를 드라이브 휴지통으로 보낼 때 쓴다.
--     휴지통 폴더는 숨김 정책(app_library_folders_trash_hidden)으로 화면 조회에서 빠지므로, 주인 확인을 하는 DEFINER 함수로만 id를 돌려준다.
--  2) 새 표 public.app_library_mirror_leases(작업공간 하나에 한 줄: 잡은 쪽 holder, 풀리는 시각 until) + 함수 public.app_library_mirror_lock(p_workspace, p_holder, p_release) -> boolean
--     맞추기는 작업공간마다 한 번에 하나(겹쳐 돌면 같은 이름 새 드라이브 폴더가 두 번 생겼다). 120초가 지나면 저절로 풀린다(Edge가 중간에 끊겨도 막히지 않음).
--     표는 RLS 켜짐·정책 없음·API 역할 표 권한 없음(함수로만 쓴다).
--  3) 새 트리거 함수 private.app_library_trash_target_guard() + 트리거 2개:
--     자료 연결 줄(app_library_folder_items)을 휴지통 폴더로 넣거나 옮기는 것, 휴지통 폴더 아래에 보이는 폴더를 만들거나 옮기는 것을 서버에서 거절한다
--     (오류 23514 'LIB_FOLDER_TRASHED:'). 화면 길은 숨김 정책이 이미 막지만, DEFINER 함수·다른 서버 길에서도 '보이지 않는 폴더를 가리키는 줄'이 새로 생기지 않게.
--     휴지통 넣기·되살리기·영구 삭제(안의 것을 한 단 위로 — 트리거 깊이 2 이상)는 그대로 돈다.
-- 세 함수 모두 SECURITY DEFINER·빈 search_path. 1)·2)는 authenticated만 실행, 작업공간 주인(private.app_is_workspace_owner)만. 트리거 함수는 실행권 없음.
-- 안 하는 것: 기존 정책·표 권한·기존 트리거·기존 함수 변경, 기존 줄 내용 변경, anon·PUBLIC 권한, RLS 약화, rtw_* 객체.
-- 앞 단계: 20261124100000_library_folder_drive(drive_folder_id 칸), 20261025180000_trash_library_folder_db(deleted_at 칸).
-- 짝 파일: docs/20261211010000_library_mirror_lock_trash.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211010000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261124100000' and name = 'library_folder_drive') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261025180000' and name = 'trash_library_folder_db') <> 1
     or to_regclass('public.app_library_mirror_leases') is not null
     or to_regprocedure('public.app_library_trashed_drive_folders(uuid)') is not null
     or to_regprocedure('public.app_library_mirror_lock(uuid,uuid,boolean)') is not null
     or to_regprocedure('private.app_library_trash_target_guard()') is not null
     or exists (select 1 from pg_trigger where tgname in ('app_library_folder_items_trash_target_guard', 'app_library_folders_trash_target_guard'))
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_library_folders') and not attisdropped
         and attname in ('id', 'workspace_id', 'parent_id', 'deleted_at', 'drive_folder_id')) <> 5
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_library_folder_items') and not attisdropped
         and attname in ('document_id', 'folder_id', 'workspace_id')) <> 3
     or to_regclass('public.app_workspaces') is null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'LIBRARY_MIRROR_LOCK_TRASH_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 휴지통 폴더의 짝 드라이브 id(주인만, id만).
create function public.app_library_trashed_drive_folders(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_workspace is null or not private.app_is_workspace_owner(p_workspace) then
    raise exception using errcode = '42501', message = 'LIBRARY_TRASHED_DRIVE_FORBIDDEN';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', f.id, 'drive_folder_id', f.drive_folder_id) order by f.id)
      from public.app_library_folders f
     where f.workspace_id = p_workspace and f.deleted_at is not null and f.drive_folder_id is not null
  ), '[]'::jsonb);
end
$$;
revoke all on function public.app_library_trashed_drive_folders(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_library_trashed_drive_folders(uuid) to authenticated;

-- 2) 맞추기 잠금(작업공간 하나에 한 줄).
create table public.app_library_mirror_leases (
  workspace_id uuid primary key references public.app_workspaces(id) on delete cascade,
  holder uuid not null,
  until timestamptz not null
);
alter table public.app_library_mirror_leases enable row level security;
revoke all on table public.app_library_mirror_leases from public, anon, authenticated, service_role;

create function public.app_library_mirror_lock(p_workspace uuid, p_holder uuid, p_release boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if p_workspace is null or p_holder is null or p_release is null then
    raise exception using errcode = '22023', message = 'LIBRARY_MIRROR_LOCK_ARGS';
  end if;
  if not private.app_is_workspace_owner(p_workspace) then
    raise exception using errcode = '42501', message = 'LIBRARY_MIRROR_LOCK_FORBIDDEN';
  end if;
  if p_release then
    delete from public.app_library_mirror_leases l where l.workspace_id = p_workspace and l.holder = p_holder;
    return true;
  end if;
  insert into public.app_library_mirror_leases as l (workspace_id, holder, until)
  values (p_workspace, p_holder, pg_catalog.clock_timestamp() + interval '120 seconds')
  on conflict (workspace_id) do update set holder = excluded.holder, until = excluded.until
   where l.until < pg_catalog.clock_timestamp() or l.holder = excluded.holder;
  get diagnostics n = row_count;
  return n = 1;
end
$$;
revoke all on function public.app_library_mirror_lock(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.app_library_mirror_lock(uuid, uuid, boolean) to authenticated;

-- 3) 휴지통 폴더를 가리키는 줄이 새로 생기지 않게(휴지통 넣기·되살리기·영구 삭제의 안쪽 갱신 — 트리거 깊이 2 이상 — 은 그대로).
create function private.app_library_trash_target_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  if pg_catalog.pg_trigger_depth() > 1 then
    return new;
  end if;
  if tg_table_name = 'app_library_folder_items' then
    target := new.folder_id;
  else
    if new.deleted_at is not null then
      return new;
    end if;
    target := new.parent_id;
  end if;
  if target is not null and exists (select 1 from public.app_library_folders f where f.id = target and f.deleted_at is not null) then
    raise exception using errcode = '23514', message = 'LIB_FOLDER_TRASHED: target folder is in trash';
  end if;
  return new;
end
$$;
revoke all on function private.app_library_trash_target_guard() from public, anon, authenticated, service_role;

create trigger app_library_folder_items_trash_target_guard
before insert or update of folder_id on public.app_library_folder_items
for each row execute function private.app_library_trash_target_guard();

create trigger app_library_folders_trash_target_guard
before insert or update of parent_id on public.app_library_folders
for each row execute function private.app_library_trash_target_guard();

do $$
begin
  if not exists (select 1 from pg_class where oid = 'public.app_library_mirror_leases'::regclass and relrowsecurity)
     or exists (select 1 from pg_policy where polrelid = 'public.app_library_mirror_leases'::regclass)
     or has_table_privilege('authenticated', 'public.app_library_mirror_leases', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_library_mirror_leases', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_library_mirror_leases', 'select,insert,update,delete')
     or (select count(*) from pg_proc where oid in (to_regprocedure('public.app_library_trashed_drive_folders(uuid)'), to_regprocedure('public.app_library_mirror_lock(uuid,uuid,boolean)'))
         and prosecdef and proconfig = array['search_path=""'] and has_function_privilege('authenticated', oid, 'execute')
         and not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('service_role', oid, 'execute')) <> 2
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_library_trash_target_guard()') and prosecdef and proconfig = array['search_path=""']
         and not has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute'))
     or (select count(*) from pg_trigger where tgfoid = to_regprocedure('private.app_library_trash_target_guard()') and tgenabled = 'O') <> 2 then
    raise exception 'LIBRARY_MIRROR_LOCK_TRASH_POSTCONDITION_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211010000', 'library_mirror_lock_trash', array['LIBX2: SECURITY DEFINER app_library_trashed_drive_folders(uuid) (owner only, ids of trashed library folders with a Drive pair); new table app_library_mirror_leases (RLS on, no policies, no API grants) + SECURITY DEFINER app_library_mirror_lock(uuid,uuid,boolean) (owner only, 120s lease per workspace); DEFINER trigger function private.app_library_trash_target_guard with triggers on app_library_folder_items (insert/update of folder_id) and app_library_folders (insert/update of parent_id) refusing a trashed target at trigger depth 1; authenticated execute only; no existing policy, grant, trigger or function change']);
commit;
