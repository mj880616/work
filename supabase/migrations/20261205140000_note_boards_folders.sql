begin;
-- NOTE-보드폴더 1/2 DB(명진 요청 2026-12-05 14:54, 시안 결정 15:25): 노트 › 보드 목록을 폴더로 정리하고 100개까지 담는다.
-- 지금 보드 목록은 서버 화면 기억 한 칸(app_profiles.view_prefs.note_boards, 12개·전체 4000바이트 상한)이라 폴더·40개 이상이 못 들어간다.
-- 바꾸는 것: 새 표 2개와 그 표의 트리거 함수 3개. 기존 표·정책·권한·자료(app_profiles·app_notes 포함)는 한 줄도 바꾸지 않는다.
--  1) app_note_board_folders: 보드 폴더(작업공간, 상위 폴더, 이름 1~40자, 순서). 노트 폴더 표(app_note_folders)와 섞이지 않게 따로 둔다.
--  2) app_note_boards: 보드(보드 id는 지금과 같은 'b'+소문자 영문·숫자 6~12자 그대로 → 선·글 상자·가지·노트 자리 같은 보드 안 내용은 손대지 않음),
--     폴더, 이름 1~20자, 순서, 바탕색(정해진 여덟 이름 또는 비움).
--  3) 트리거: 폴더는 같은 작업공간·자기 안으로 넣기(돌고 도는 폴더) 금지·100단(app_note_folders와 같은 규칙), 폴더를 지우면 안의 폴더·보드는 한 단 위로.
--     보드는 같은 작업공간 폴더에만, 작업공간마다 100개까지(서버가 거절).
--  4) 옛 목록 옮기기: 지금 view_prefs.note_boards 의 보드(id·이름)와 note_board_bg 바탕색을 새 표에 한 번 넣는다(옛 칸은 읽기만 하고 지우지 않음).
--     보드 칸 순서 = 순서 값. 개수만 확인하고 이름은 읽어 보지 않는다.
-- 권한: owner만(private.app_is_workspace_owner). anon·PUBLIC·service_role 권한 없음. workspace_id·id는 고칠 수 없다.
-- 짝: docs/20261205140000_note_boards_folders.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261205140000')
     or to_regclass('public.app_note_boards') is not null
     or to_regclass('public.app_note_board_folders') is not null
     or to_regprocedure('private.app_note_board_folder_tree_guard()') is not null
     or to_regprocedure('private.app_note_board_folder_lift()') is not null
     or to_regprocedure('private.app_note_board_guard()') is not null
     or to_regprocedure('private.app_note_board_lift_boards()') is not null
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_workspace_members') is null
     or to_regclass('public.app_profiles') is null
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_profiles') and attname = 'view_prefs'
         and atttypid = 'jsonb'::regtype and not attisdropped)
     or not exists (select 1 from pg_proc
         where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'NOTE_BOARDS_FOLDERS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 보드 폴더. 상위 폴더를 지우면(트리거가 먼저 한 단 위로 올림) 남은 것만 함께 지움, 작업공간을 지우면 함께 지움.
create table public.app_note_board_folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  parent_id uuid references public.app_note_board_folders(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint app_note_board_folders_name_check check (
    char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  constraint app_note_board_folders_parent_check check (parent_id is null or parent_id <> id)
);
create index app_note_board_folders_scope_idx on public.app_note_board_folders(workspace_id, parent_id, sort_order);
create index app_note_board_folders_parent_idx on public.app_note_board_folders(parent_id) where parent_id is not null;

-- 보드. 보드 id는 화면이 만든 글자 그대로(선·글 상자 표들의 board_id 와 같은 모양). 폴더를 지워도 보드는 지우지 않는다(set null, 트리거가 먼저 한 단 위로).
create table public.app_note_boards (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  id text not null,
  folder_id uuid references public.app_note_board_folders(id) on delete set null,
  name text not null,
  sort_order integer not null default 0,
  bg text,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id),
  constraint app_note_boards_id_check check (id ~ '^b[0-9a-z]{6,12}$'),
  constraint app_note_boards_name_check check (char_length(name) between 1 and 20 and name !~ '[[:cntrl:]]'),
  constraint app_note_boards_bg_check check (bg is null or bg in ('sand', 'sage', 'sky', 'lilac', 'peach', 'mint', 'rose', 'gray'))
);
create index app_note_boards_folder_idx on public.app_note_boards(workspace_id, folder_id, sort_order);
create index app_note_boards_folder_ref_idx on public.app_note_boards(folder_id) where folder_id is not null;

-- 권한: 호스팅 기본 권한을 모두 걷어 낸다. authenticated: 읽기·지우기, 넣기·고치기는 필요한 칸만.
-- 폴더 넣기 칸에 id가 있는 까닭: 폴더 지우기의 [되돌리기]가 같은 id로 다시 만든다.
alter table public.app_note_board_folders enable row level security;
alter table public.app_note_boards enable row level security;
revoke all on table public.app_note_board_folders from public, anon, authenticated, service_role;
revoke all on table public.app_note_boards from public, anon, authenticated, service_role;
grant select, delete on table public.app_note_board_folders to authenticated;
grant insert (id, workspace_id, parent_id, name, sort_order) on table public.app_note_board_folders to authenticated;
grant update (parent_id, name, sort_order) on table public.app_note_board_folders to authenticated;
grant select, delete on table public.app_note_boards to authenticated;
grant insert (id, workspace_id, folder_id, name, sort_order, bg) on table public.app_note_boards to authenticated;
grant update (folder_id, name, sort_order, bg) on table public.app_note_boards to authenticated;

create policy note_board_folders_owner_all on public.app_note_board_folders for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
create policy note_boards_owner_all on public.app_note_boards for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

-- 폴더 상위 검사: 같은 작업공간, 자기 아래로 옮기기 금지, 100단까지(app_note_folders와 같은 규칙·같은 숫자).
-- 거절 오류(고정): SQLSTATE 23514, 문구 앞머리 'BOARD_FOLDER_SCOPE:' / 'BOARD_FOLDER_CYCLE:' / 'BOARD_FOLDER_DEPTH:'.
create function private.app_note_board_folder_tree_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $guard$
declare
  v_cursor uuid := new.parent_id;
  v_above integer := 0;
  v_height integer;
begin
  if new.parent_id is null or (tg_op = 'UPDATE' and new.parent_id is not distinct from old.parent_id) then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_note_board_folders_tree:' || new.workspace_id::text, 0));
  if not exists (
    select 1 from public.app_note_board_folders f
    where f.id = new.parent_id and f.workspace_id = new.workspace_id
  ) then
    raise exception using errcode = '23514',
      message = 'BOARD_FOLDER_SCOPE: a folder must stay in the same workspace as its parent';
  end if;
  while v_cursor is not null loop
    if v_cursor = new.id then
      raise exception using errcode = '23514',
        message = 'BOARD_FOLDER_CYCLE: a folder cannot be placed under itself or a folder below it';
    end if;
    v_above := v_above + 1;
    if v_above >= 100 then
      raise exception using errcode = '23514', message = 'BOARD_FOLDER_DEPTH: folders are limited to 100 levels';
    end if;
    select f.parent_id into v_cursor from public.app_note_board_folders f where f.id = v_cursor;
  end loop;
  with recursive d(id, lvl, path) as (
    select new.id, 1, array[new.id]
    union all
    select f.id, d.lvl + 1, d.path || f.id
    from public.app_note_board_folders f join d on f.parent_id = d.id
    where f.id <> all(d.path) and d.lvl < 101
  )
  select max(d.lvl) into v_height from d;
  if v_above + v_height > 100 then
    raise exception using errcode = '23514', message = 'BOARD_FOLDER_DEPTH: folders are limited to 100 levels';
  end if;
  return new;
end
$guard$;
revoke all on function private.app_note_board_folder_tree_guard() from public, anon, authenticated, service_role;

-- 폴더를 지우면 안의 폴더·보드는 한 단 위로(맨 위 폴더였으면 맨 위로). 작업공간 삭제 등에 딸려 지워질 때는 아무것도 하지 않는다.
create function private.app_note_board_folder_lift()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $lift$
begin
  if pg_catalog.pg_trigger_depth() > 1 then
    return old;
  end if;
  update public.app_note_board_folders set parent_id = old.parent_id
    where parent_id = old.id;
  update public.app_note_boards set folder_id = old.parent_id
    where folder_id = old.id and workspace_id = old.workspace_id;
  return old;
end
$lift$;
revoke all on function private.app_note_board_folder_lift() from public, anon, authenticated, service_role;

-- 보드 검사: 폴더는 같은 작업공간 것만, 작업공간마다 100개까지. 거절 오류(고정): SQLSTATE 23514, 앞머리 'BOARD_SCOPE:' / 'BOARD_LIMIT:'.
create function private.app_note_board_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $bguard$
begin
  if new.folder_id is not null and (tg_op = 'INSERT' or new.folder_id is distinct from old.folder_id) then
    if not exists (
      select 1 from public.app_note_board_folders f
      where f.id = new.folder_id and f.workspace_id = new.workspace_id
    ) then
      raise exception using errcode = '23514',
        message = 'BOARD_SCOPE: a board must stay in a folder of the same workspace';
    end if;
  end if;
  if tg_op = 'INSERT' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_note_boards_count:' || new.workspace_id::text, 0));
    if (select count(*) from public.app_note_boards b where b.workspace_id = new.workspace_id) >= 100 then
      raise exception using errcode = '23514', message = 'BOARD_LIMIT: a workspace can hold 100 boards';
    end if;
  end if;
  return new;
end
$bguard$;
revoke all on function private.app_note_board_guard() from public, anon, authenticated, service_role;

create trigger app_note_board_folders_tree_guard
before insert or update of parent_id on public.app_note_board_folders
for each row execute function private.app_note_board_folder_tree_guard();

create trigger app_note_board_folders_lift_on_delete
before delete on public.app_note_board_folders
for each row execute function private.app_note_board_folder_lift();

create trigger app_note_boards_guard
before insert or update of folder_id on public.app_note_boards
for each row execute function private.app_note_board_guard();

-- 옛 보드 목록 옮기기(한 번): 각 작업공간 소유자의 view_prefs.note_boards 를 새 표에 넣는다. 읽기만 하고 옛 칸은 그대로 둔다.
-- 같은 작업공간 같은 id는 한 번만, 칸 순서대로 순서 값을 매긴다. 바탕색은 note_board_bg 의 같은 id 값(정해진 이름만).
insert into public.app_note_boards (workspace_id, id, name, sort_order, bg)
select s.workspace_id, s.id, s.name, (s.pos * 1024)::integer, s.bg
from (
  select distinct on (wm.workspace_id, e.value ->> 'id')
         wm.workspace_id, e.value ->> 'id' as id, e.value ->> 'name' as name, e.ord as pos,
         case when p.view_prefs -> 'note_board_bg' ->> (e.value ->> 'id') in ('sand', 'sage', 'sky', 'lilac', 'peach', 'mint', 'rose', 'gray')
              then p.view_prefs -> 'note_board_bg' ->> (e.value ->> 'id') end as bg
  from public.app_profiles p
  join public.app_workspace_members wm on wm.user_id = p.user_id and wm.role = 'owner'
  cross join lateral jsonb_array_elements(p.view_prefs -> 'note_boards') with ordinality as e(value, ord)
  where jsonb_typeof(p.view_prefs -> 'note_boards') = 'array'
    and jsonb_typeof(e.value) = 'object'
    and (e.value ->> 'id') ~ '^b[0-9a-z]{6,12}$'
    and char_length(e.value ->> 'name') between 1 and 20
    and (e.value ->> 'name') !~ '[[:cntrl:]]'
  order by wm.workspace_id, e.value ->> 'id', e.ord
) s;

-- 사후 확인: RLS 켜짐, 표마다 정책 1개(authenticated만), anon·PUBLIC·service_role 권한 없음, id·workspace_id 고칠 수 없음, 트리거 3개(폴더 2·보드 1),
-- 옮겨 담은 보드 수 = 옛 목록의 서로 다른 보드 수. 다르면 전체 취소.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.app_note_board_folders'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.app_note_boards'::regclass)
     or exists (select 1 from pg_class where oid in ('public.app_note_board_folders'::regclass, 'public.app_note_boards'::regclass)
             and relacl::text ~ '(^|[{,])(anon|service_role)?=')
     or exists (select 1 from pg_attribute where attrelid in ('public.app_note_board_folders'::regclass, 'public.app_note_boards'::regclass)
             and attacl::text ~ '(^|[{,])(anon|service_role)?=')
     or has_table_privilege('anon', 'public.app_note_board_folders', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('anon', 'public.app_note_boards', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('authenticated', 'public.app_note_board_folders', 'truncate,references,trigger')
     or has_table_privilege('authenticated', 'public.app_note_boards', 'truncate,references,trigger')
     or has_column_privilege('authenticated', 'public.app_note_board_folders', 'workspace_id', 'update')
     or has_column_privilege('authenticated', 'public.app_note_boards', 'workspace_id', 'update')
     or has_column_privilege('authenticated', 'public.app_note_boards', 'id', 'update')
     or not has_column_privilege('authenticated', 'public.app_note_boards', 'name', 'update')
     or (select count(*) from pg_policy where polrelid = 'public.app_note_board_folders'::regclass) <> 1
     or (select count(*) from pg_policy where polrelid = 'public.app_note_boards'::regclass) <> 1
     or (select count(*) from pg_policy where polrelid in ('public.app_note_board_folders'::regclass, 'public.app_note_boards'::regclass)
         and polroles = array['authenticated'::regrole]::oid[]) <> 2
     or (select count(*) from pg_trigger where tgrelid = 'public.app_note_board_folders'::regclass and not tgisinternal) <> 2
     or (select count(*) from pg_trigger where tgrelid = 'public.app_note_boards'::regclass and not tgisinternal) <> 1
     or (select count(*) from public.app_note_board_folders) <> 0
     or (select count(*) from public.app_note_boards) <> (
         select count(*) from (
           select distinct wm.workspace_id, e.value ->> 'id'
           from public.app_profiles p
           join public.app_workspace_members wm on wm.user_id = p.user_id and wm.role = 'owner'
           cross join lateral jsonb_array_elements(p.view_prefs -> 'note_boards') with ordinality as e(value, ord)
           where jsonb_typeof(p.view_prefs -> 'note_boards') = 'array'
             and jsonb_typeof(e.value) = 'object'
             and (e.value ->> 'id') ~ '^b[0-9a-z]{6,12}$'
             and char_length(e.value ->> 'name') between 1 and 20
             and (e.value ->> 'name') !~ '[[:cntrl:]]') s) then
    raise exception 'NOTE_BOARDS_FOLDERS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261205140000', 'note_boards_folders', array['NOTE-보드폴더: app_note_board_folders + app_note_boards (owner RLS, folder tree guard 100 levels, lift on delete, 100 boards per workspace) + copy old view_prefs.note_boards and note_board_bg into the new tables']);
commit;
