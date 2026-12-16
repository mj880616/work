// Synthetic shape for WORKNOTE PR-1(20261214090000_work_notes_mirror). No production connection; all names are fake('A 폴더').
// 노트·노트 폴더·조직 기록·사업 보고 모양은 record-notes-mirror-db.test.mjs와 같고(그 위에 NTR2 거울 migration을 그대로 올린다),
// 업무 자료(자료실) 폴더는 운영 표 모양 중 이 migration이 쓰는 칸·트리거만 합성한다(나무 검사·휴지통 가로채기·한 단 위로 — 운영 함수 본문 그대로).
import {OWNER,STRANGER,WS_A,PROJECT_A,PROJECT_A2,ORG_A,ORG_B} from './basket4-fixture.mjs';

export const recordShape = `
  insert into supabase_migrations.schema_migrations(version,name) values ('20261026100000','trash_notes_db');
  create table public.app_notes(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    kind text not null default 'note',title text,raw_text text not null default '',doc jsonb,metadata jsonb not null default '{}'::jsonb,
    occurred_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
    constraint app_notes_title_check check (kind <> 'note' or char_length(title) between 1 and 200),
    constraint app_notes_raw_text_check check (length(raw_text) <= 100000));
  alter table public.app_notes enable row level security;
  revoke all on public.app_notes from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_notes to authenticated;
  create policy notes_owner_all on public.app_notes for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy app_notes_trash_hidden on public.app_notes as restrictive for all to authenticated using (deleted_at is null) with check (deleted_at is null);
  create function private.app_trash_note_before_delete() returns trigger language plpgsql security definer set search_path = '' as $$
  begin
    if old.deleted_at is not null or old.kind not in ('basket', 'note') or pg_catalog.pg_trigger_depth() > 1 then return old; end if;
    update public.app_notes set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
    return null;
  end $$;
  revoke all on function private.app_trash_note_before_delete() from public, anon, authenticated, service_role;
  create trigger app_notes_a_trash_before_delete before delete on public.app_notes for each row execute function private.app_trash_note_before_delete();
  create table public.app_note_folders(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    parent_id uuid references public.app_note_folders(id) on delete cascade,name text not null,sort_order integer not null default 0,color smallint,note_sort text,
    constraint app_note_folders_name_check check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
    constraint app_note_folders_color_check check (color is null or color between 1 and 8));
  alter table public.app_note_folders enable row level security;
  revoke all on public.app_note_folders from public,anon,authenticated,service_role;
  grant select,delete on public.app_note_folders to authenticated;
  grant insert (id,workspace_id,parent_id,name,sort_order) on public.app_note_folders to authenticated;
  grant update (parent_id,name,sort_order,color,note_sort) on public.app_note_folders to authenticated;
  create policy note_folders_owner_all on public.app_note_folders for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  alter table public.app_suborganizations add column deleted_at timestamptz;
  create table public.app_suborganization_updates(id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.app_suborganizations(id) on delete cascade,
    occurred_at timestamptz not null default now(),raw_text text not null,detail_text text,doc jsonb,deleted_at timestamptz);
  alter table public.app_suborganization_updates enable row level security;
  revoke all on public.app_suborganization_updates from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_suborganization_updates,public.app_suborganizations to authenticated;
  create function private.app_is_owner_organization(p uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
    select exists (select 1 from public.app_suborganizations o where o.id = p and private.app_is_workspace_owner(o.workspace_id)) $$;
  grant execute on function private.app_is_owner_organization(uuid) to authenticated;
  create policy task12a_owner_all on public.app_suborganization_updates for all to authenticated
    using (private.app_is_owner_organization(organization_id)) with check (private.app_is_owner_organization(organization_id));
  alter table public.app_meetings add column series_name text, add column meeting_at timestamptz, add column round_no integer, add column location text,
    add column project_id uuid references public.app_spaces(id), add column business_area_id uuid references public.app_spaces(id),
    add column business_area_none boolean not null default false, add column transcript_text text, add column transcript_doc jsonb,
    add column notes text, add column notes_doc jsonb, add column next_plan text, add column deleted_at timestamptz;
  alter table public.app_meetings enable row level security;
  revoke all on public.app_meetings from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_meetings to authenticated;
  create policy task12a_owner_all on public.app_meetings for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  alter table public.app_spaces add column parent_id uuid references public.app_spaces(id), add column name text;
  update public.app_spaces set name = '가상 사업';
  update public.app_spaces set name = '세부 과제', parent_id = '${PROJECT_A}' where id = '${PROJECT_A2}';
  update public.app_suborganizations set name = 'A 조직' where id = '${ORG_A}';
  update public.app_suborganizations set name = 'B 조직' where id = '${ORG_B}';
  create table public.app_profiles(user_id uuid primary key, custom_words jsonb);
  create table public.app_operator_features(workspace_id uuid not null, feature text not null);
  alter table public.app_profiles enable row level security; alter table public.app_operator_features enable row level security;
  revoke all on public.app_profiles, public.app_operator_features from public, anon, authenticated, service_role;
  insert into public.app_profiles values ('${OWNER}', null), ('${STRANGER}', null);
  insert into public.app_operator_features values ('${WS_A}', 'nojo_words');`;

// 노트 폴더 나무 검사·한 단 위로(20261028170000 원문 본문).
export const noteFolderTree = `
  create function private.app_note_folder_tree_guard() returns trigger language plpgsql security invoker set search_path = '' as $guard$
  declare v_cursor uuid := new.parent_id; v_above integer := 0; v_height integer;
  begin
    if new.parent_id is null or (tg_op = 'UPDATE' and new.parent_id is not distinct from old.parent_id) then return new; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_note_folders_tree:' || new.workspace_id::text, 0));
    if not exists (select 1 from public.app_note_folders f where f.id = new.parent_id and f.workspace_id = new.workspace_id) then
      raise exception using errcode = '23514', message = 'NOTE_FOLDER_SCOPE: a folder must stay in the same workspace as its parent';
    end if;
    while v_cursor is not null loop
      if v_cursor = new.id then raise exception using errcode = '23514', message = 'NOTE_FOLDER_CYCLE: a folder cannot be placed under itself or a folder below it'; end if;
      v_above := v_above + 1;
      if v_above >= 100 then raise exception using errcode = '23514', message = 'NOTE_FOLDER_DEPTH: folders are limited to 100 levels'; end if;
      select f.parent_id into v_cursor from public.app_note_folders f where f.id = v_cursor;
    end loop;
    with recursive d(id, lvl, path) as (select new.id, 1, array[new.id] union all
      select f.id, d.lvl + 1, d.path || f.id from public.app_note_folders f join d on f.parent_id = d.id where f.id <> all(d.path) and d.lvl < 101)
    select max(d.lvl) into v_height from d;
    if v_above + v_height > 100 then raise exception using errcode = '23514', message = 'NOTE_FOLDER_DEPTH: folders are limited to 100 levels'; end if;
    return new;
  end $guard$;
  revoke all on function private.app_note_folder_tree_guard() from public, anon, authenticated, service_role;
  create function private.app_note_folder_lift() returns trigger language plpgsql security invoker set search_path = '' as $lift$
  begin
    if pg_catalog.pg_trigger_depth() > 1 then return old; end if;
    update public.app_note_folders set parent_id = old.parent_id where parent_id = old.id;
    return old;
  end $lift$;
  revoke all on function private.app_note_folder_lift() from public, anon, authenticated, service_role;
  create trigger app_note_folders_tree_guard before insert or update of parent_id on public.app_note_folders for each row execute function private.app_note_folder_tree_guard();
  create trigger app_note_folders_lift_on_delete before delete on public.app_note_folders for each row execute function private.app_note_folder_lift();`;

// 업무 자료(자료실) 폴더: 칸·권한·정책·트리거 셋(20261022120000·20261025180000·20261026170000·20261028113000·20261104213000 본문).
export const libraryShape = `
  insert into supabase_migrations.schema_migrations(version,name) values ('20261028113000','library_folder_depth_100'),
    ('20261104213000','library_folder_color'),('20261104200500','note_folder_color');
  create table public.app_library_folders(id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    project_id uuid references public.app_spaces(id) on delete set null,
    parent_id uuid references public.app_library_folders(id) on delete cascade,
    name text not null, sort_order integer not null default 0, created_at timestamptz not null default now(), color smallint,
    deleted_at timestamptz, deleted_root_id uuid, organization_id uuid,
    constraint app_library_folders_name_check check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
    constraint app_library_folders_parent_check check (parent_id is null or parent_id <> id),
    constraint app_library_folders_color_check check (color is null or color between 1 and 8),
    constraint app_library_folders_trash_pair_check check ((deleted_at is null) = (deleted_root_id is null)));
  alter table public.app_library_folders enable row level security;
  revoke all on table public.app_library_folders from public, anon, authenticated, service_role;
  grant select, delete on table public.app_library_folders to authenticated;
  grant insert (workspace_id, project_id, parent_id, name, sort_order) on table public.app_library_folders to authenticated;
  grant update (parent_id, name, sort_order) on table public.app_library_folders to authenticated;
  create policy library_folders_owner_all on public.app_library_folders for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy app_library_folders_trash_hidden on public.app_library_folders as restrictive for all to authenticated
    using (deleted_at is null) with check (deleted_at is null and deleted_root_id is null);
  create function private.app_library_folder_tree_guard() returns trigger language plpgsql security invoker set search_path = '' as $guard$
  declare v_cursor uuid := new.parent_id; v_above integer := 0; v_height integer;
  begin
    if new.parent_id is null or (tg_op = 'UPDATE' and new.parent_id is not distinct from old.parent_id) then return new; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_library_folders_tree:' || new.workspace_id::text, 0));
    if not exists (select 1 from public.app_library_folders f where f.id = new.parent_id and f.workspace_id = new.workspace_id) then
      raise exception using errcode = '23514', message = 'LIB_FOLDER_SCOPE: a folder must stay in the same workspace as its parent';
    end if;
    while v_cursor is not null loop
      if v_cursor = new.id then raise exception using errcode = '23514', message = 'LIB_FOLDER_CYCLE: a folder cannot be placed under itself or a folder below it'; end if;
      v_above := v_above + 1;
      if v_above >= 100 then raise exception using errcode = '23514', message = 'LIB_FOLDER_DEPTH: folders are limited to 100 levels'; end if;
      select f.parent_id into v_cursor from public.app_library_folders f where f.id = v_cursor;
    end loop;
    with recursive d(id, lvl, path) as (select new.id, 1, array[new.id] union all
      select f.id, d.lvl + 1, d.path || f.id from public.app_library_folders f join d on f.parent_id = d.id where f.id <> all(d.path) and d.lvl < 101)
    select max(d.lvl) into v_height from d;
    if v_above + v_height > 100 then raise exception using errcode = '23514', message = 'LIB_FOLDER_DEPTH: folders are limited to 100 levels'; end if;
    return new;
  end $guard$;
  revoke all on function private.app_library_folder_tree_guard() from public, anon;
  create trigger app_library_folders_tree_guard before insert or update of parent_id on public.app_library_folders
    for each row execute function private.app_library_folder_tree_guard();
  create function private.app_library_folder_lift() returns trigger language plpgsql security invoker set search_path = '' as $lift$
  begin
    if pg_catalog.pg_trigger_depth() > 1 then return old; end if;
    update public.app_library_folders set parent_id = old.parent_id where parent_id = old.id;
    return old;
  end $lift$;
  revoke all on function private.app_library_folder_lift() from public, anon, authenticated, service_role;
  create trigger app_library_folders_lift_on_delete before delete on public.app_library_folders
    for each row execute function private.app_library_folder_lift();
  create function private.app_trash_library_folder_before_delete() returns trigger language plpgsql security definer set search_path = '' as $$
  begin
    if old.deleted_at is not null or pg_catalog.pg_trigger_depth() > 1 then return old; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_library_folders_tree:' || old.workspace_id::text, 0));
    update public.app_library_folders f set deleted_at = pg_catalog.now(), deleted_root_id = old.id
     where f.deleted_at is null and f.workspace_id = old.workspace_id and f.id in (
       with recursive tree(id, path) as (select old.id, array[old.id] union all
         select c.id, t.path || c.id from public.app_library_folders c join tree t on c.parent_id = t.id
          where c.id <> all (t.path) and pg_catalog.array_length(t.path, 1) < 101)
       select tree.id from tree);
    return null;
  end $$;
  revoke all on function private.app_trash_library_folder_before_delete() from public, anon, authenticated, service_role;
  create trigger app_library_folders_a_trash_before_delete before delete on public.app_library_folders
    for each row execute function private.app_trash_library_folder_before_delete();`;

export const WS = WS_A;
