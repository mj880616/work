begin;
-- WORKNOTE PR-1 DB(요청 #4393, 설계 docs/design/work-notes-library.md 5절, 사용자 결정 2026-12-14 질문 1·2·3).
-- 무엇: 노트 맨 위 폴더 하나('업무 메모')를 서버 표시 work_root로 알아보고, 그 아래를 업무 자료(자료실) 폴더 나무의 '같은 거래 거울'로 맞춘다.
--   업무 자료 폴더를 만들기·이름 바꾸기·옮기기·순서·색·휴지통·되살리기·영구 삭제하면, 같은 거래 안에서 서버가 노트 쪽 거울 폴더(work)를 맞춘다.
--   노트 화면에서 거울 폴더를 손질하면(질문 3 ② 양방향) 서버 함수 하나(app_note_work_folder_edit)가 업무 자료 폴더를 고치고, 거울은 같은 거래에서 따라간다.
--   두 곳에서 동시에 고치면 늦은 쪽은 판 확인(p_base: 화면이 본 이름·위치)에서 'WORK_FOLDER_CHANGED'로 거절된다(화면이 '다른 곳에서 바뀌었어요, 다시 불러옴').
--   업무 자료 폴더를 휴지통에 넣을 때(질문 1) 안 노트를 함께 노트 휴지통에 넣을지(trash) 한 단 위로 올릴지(keep)를 고른다(app_library_folder_trash).
--   어느 쪽이든 노트에 '원래 업무 자료 폴더 id'(metadata.work_from)를 남겨, 폴더를 되살리면 노트도 원래 폴더로(휴지통에 함께 넣은 노트는 휴지통에서도) 돌아온다.
--   지금 길(자료실 화면의 폴더 DELETE)은 그대로 되고, 고르지 않은 지우기는 keep(노트는 한 단 위로, 사라지지 않음)으로 본다.
-- 바꾸는 것:
--   1) app_note_folders.record_role 값 둘 더함: work_root(맨 위, 작업공간에 하나, record_ref 없음), work(record_ref = 업무 자료 폴더 id, 하나에 거울 하나).
--      모양 검사 교체(같은 이름·더 넓은 값만), 새 부분 유일 색인 둘. record_role·record_ref 칸에는 지금처럼 API 역할 넣기·고치기 권한이 없다.
--   2) 표 둘(RLS 켜짐·정책 없음·API 역할 권한 없음 — 서버 함수만): app_work_note_pending(거울 실패한 작업공간·오류 코드만), app_work_note_trash_marks(이 거래의 노트 처리 고름).
--   3) private 함수 일곱(DEFINER·search_path ''·실행권 없음): 거울 맞추기 apply·sync, 휴지통 넣기 도우미, 트리거 함수 넷.
--      기존 private.app_record_note_folder_guard()를 같은 서명으로 다시 만든다(기록 폴더 동작은 그대로, work_root는 이름·색·순서를 사람도, work는 이름·자리·색·순서·지우기 모두 서버만).
--   4) 트리거 여섯: 업무 자료 폴더 표(넣기·고치기·지우기, 문장 단위로 바뀐 작업공간마다 한 번), 노트 폴더(work_root 표시가 붙으면 거울 만들기, 거울 아래 새 폴더·끌어 넣기 거절),
--      노트(사람이 폴더를 옮기거나 휴지통에서 되살리면 표시 지움).
--   5) public 함수 넷(DEFINER·search_path ''·authenticated만 실행, 작업공간 주인만, 작업공간은 서버가 행에서 읽음):
--      app_note_work_root_set(폴더, 켜기/끄기), app_library_folder_trash(폴더, trash|keep), app_library_folder_note_count(폴더), app_note_work_folder_edit(…).
-- 안 하는 것: 기존 정책·표 권한·RLS·기존 트리거 변경, anon·PUBLIC 권한, 기존 행 변경(켜기 전에는 아무 작업공간도 거울이 돌지 않는다), 드라이브(Edge) 변경, rtw 객체.
--   드라이브 폴더 맞추기는 지금처럼 화면이 저장 뒤 drive-mirror를 부른다(노트 화면에서 고친 뒤에도 같은 길, 화면 PR).
-- 거울이 실패해도 업무 자료 저장은 막지 않는다: 그 작업공간을 app_work_note_pending에 적고(개수만 봄) 다음 폴더 변경이 처음부터 다시 맞춘다(맞추기는 몇 번 해도 결과 같음).
-- 앞 단계: 20261210100000_record_notes_mirror(record_role 칸·지킴이·거울 표시), 20261025180000_trash_library_folder_db, 20261028113000_library_folder_depth_100,
--   20261104213000_library_folder_color, 20261104200500_note_folder_color, 20261209170000_note_subnote_depth3(하위 노트 휴지통 함께).
-- 짝 파일: docs/20261214090000_work_notes_mirror.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_library_folders, public.app_note_folders, public.app_notes in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261214090000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210100000' and name = 'record_notes_mirror') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261028113000' and name = 'library_folder_depth_100') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261104213000' and name = 'library_folder_color') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261104200500' and name = 'note_folder_color') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261209170000' and name = 'note_subnote_depth3') <> 1
     or to_regclass('public.app_work_note_pending') is not null or to_regclass('public.app_work_note_trash_marks') is not null
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('private', 'public') and p.proname like 'app\_work\_note\_%')
     or to_regprocedure('public.app_note_work_root_set(uuid,boolean)') is not null
     or to_regprocedure('public.app_library_folder_trash(uuid,text)') is not null
     or to_regprocedure('public.app_library_folder_note_count(uuid)') is not null
     or exists (select 1 from pg_trigger where tgname like 'app\_work\_note\_%')
     or to_regclass('public.app_note_folders_work_root_unique') is not null or to_regclass('public.app_note_folders_work_ref_unique') is not null
     -- 기록 폴더 지킴이·거울 표시가 NTR2 원문 모양이어야 한다(같은 서명으로 다시 만든다).
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_folder_guard()') and prosecdef
         and prosrc like '%RECORD_FOLDER_SERVER_PART%' and prosrc not like '%work_root%') <> 1
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_record_note_syncing()') and prosecdef)
     or to_regclass('public.app_record_note_sync_marks') is null
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_note_folders') and tgname = 'app_record_note_folder_guard' and tgenabled = 'O') <> 1
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_note_folders') and conname = 'app_note_folders_record_shape_check') <> 1
     -- 쓰는 칸과 그 모양.
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_note_folders') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_id', 'record_ref') and atttypid = 'uuid'::regtype)
           or (attname in ('name', 'record_role') and atttypid = 'text'::regtype) or (attname = 'sort_order' and atttypid = 'integer'::regtype)
           or (attname = 'color' and atttypid = 'smallint'::regtype))) <> 8
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_library_folders') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_id', 'project_id', 'deleted_root_id') and atttypid = 'uuid'::regtype)
           or (attname = 'name' and atttypid = 'text'::regtype) or (attname = 'sort_order' and atttypid = 'integer'::regtype)
           or (attname = 'color' and atttypid = 'smallint'::regtype) or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 9
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_note_id') and atttypid = 'uuid'::regtype)
           or (attname in ('kind', 'record_kind') and atttypid = 'text'::regtype)
           or (attname = 'metadata' and atttypid = 'jsonb'::regtype) or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 7
     -- 업무 자료 폴더 휴지통 가로채기·한 단 위로·나무 검사, 노트 폴더 나무 검사·한 단 위로, 노트 휴지통 함께가 켜져 있어야 한다.
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_library_folders') and tgenabled = 'O'
         and tgname in ('app_library_folders_a_trash_before_delete', 'app_library_folders_lift_on_delete', 'app_library_folders_tree_guard')) <> 3
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_note_folders') and tgenabled = 'O'
         and tgname in ('app_note_folders_tree_guard', 'app_note_folders_lift_on_delete')) <> 2
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_notes') and tgenabled = 'O'
         and tgname in ('app_notes_trash_cascade', 'app_notes_a_trash_before_delete')) <> 2
     -- 세 표 RLS 켜짐·anon 권한 없음, 노트 폴더 넣기·고치기는 칸 단위 권한뿐.
     or (select count(*) from pg_class where relrowsecurity and not relforcerowsecurity and oid in (to_regclass('public.app_library_folders'),
         to_regclass('public.app_note_folders'), to_regclass('public.app_notes'))) <> 3
     or has_table_privilege('anon', 'public.app_library_folders', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_note_folders', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_note_folders', 'insert')
     or has_table_privilege('authenticated', 'public.app_note_folders', 'update')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'record_role', 'insert,update')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'record_ref', 'insert,update')
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     -- 이 작업을 하는 역할이 세 표의 주인 또는 RLS를 건너뛰는 역할이어야 한다(거울·함수가 그 권한으로 돈다).
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid in (to_regclass('public.app_library_folders'), to_regclass('public.app_note_folders'), to_regclass('public.app_notes'))) <> 3
     -- 아직 아무 폴더에도 업무 표시가 없어야 한다.
     or exists (select 1 from public.app_note_folders where record_role in ('work_root', 'work')) then
    raise exception 'WORK_NOTES_MIRROR_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 노트 폴더 표시 값 둘(모양 검사를 같은 이름으로 다시 — 기존 값 셋은 그대로 통과), 유일 색인 둘.
alter table public.app_note_folders
  drop constraint app_note_folders_record_shape_check,
  add constraint app_note_folders_record_shape_check check (
    (record_role is null and record_ref is null)
    or (record_role in ('org_root', 'report_root', 'work_root') and record_ref is null)
    or (record_role in ('area', 'work') and record_ref is not null));
create unique index app_note_folders_work_root_unique on public.app_note_folders (workspace_id)
  where record_role = 'work_root';
create unique index app_note_folders_work_ref_unique on public.app_note_folders (workspace_id, record_ref)
  where record_role = 'work';

-- 2) 표 둘(서버 함수만 읽고 씀).
--   다시 맞출 일: 거울이 실패한 작업공간과 오류 코드뿐(폴더 이름·노트 내용 없음).
create table public.app_work_note_pending (
  workspace_id uuid primary key,
  code text not null,
  at timestamptz not null default now()
);
alter table public.app_work_note_pending enable row level security;
revoke all on table public.app_work_note_pending from public, anon, authenticated, service_role;
--   이 거래에서 업무 자료 폴더를 휴지통에 넣을 때 안 노트를 어떻게 할지(app_library_folder_trash가 넣고 바로 지움). 사람은 쓸 수 없다.
create table public.app_work_note_trash_marks (
  tx bigint primary key,
  mode text not null check (mode in ('trash', 'keep'))
);
alter table public.app_work_note_trash_marks enable row level security;
revoke all on table public.app_work_note_trash_marks from public, anon, authenticated, service_role;

-- 3) 함수.
-- 거울 맞추기(한 작업공간). 업무 자료 폴더 나무(휴지통 밖) = '업무 메모' 아래 work 폴더 나무가 되게 한다. 몇 번 불러도 결과가 같다.
--  ① 업무 자료 폴더마다(위에서 아래로) 거울을 만들거나 이름·위치·순서·색을 맞춘다. 업무 자료 99단까지(노트 폴더 100단 한도 — work_root가 1단).
--  ② 짝이 사라진 거울(휴지통·영구 삭제·너무 깊음): 안 노트를 휴지통 밖의 가장 가까운 위 거울(없으면 work_root)로 올리고,
--     짝이 휴지통이면 노트에 work_from(원래 업무 자료 폴더 id)을 적는다. 이 거래의 고름이 trash면 그 노트(맨 위 노트만 — 하위 노트는 휴지통 함께 트리거가 따라감)를
--     노트 휴지통에 넣고 work_trashed를 적는다. 그 뒤 거울 폴더를 아래부터 지운다.
--  ③ work_from의 업무 자료 폴더가 다시 보이면(되살리기) 노트를 그 거울로 되돌리고 work_from을 지운다. work_trashed 노트는 휴지통에서도 되살린다.
--  ④ work_from의 업무 자료 폴더가 아예 없으면(영구 삭제) 표시만 지운다(노트는 그 자리, 휴지통 노트는 노트 휴지통에 그대로).
--  ⑤ 거울 폴더 안 노트의 폴더 이름 글자(metadata.folder)를 폴더 이름과 같게.
create function private.app_work_note_apply(p_ws uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_root uuid;
  v_keep uuid[] := '{}';
  v_gone uuid[];
  v_mode text;
  v_parent uuid;
  v_target uuid;
  v_tname text;
  v_lib_trashed boolean;
  v_guard integer;
  v_n integer;
  v_made integer := 0;
  v_fixed integer := 0;
  v_removed integer := 0;
  v_moved integer := 0;
  v_trashed integer := 0;
  v_back integer := 0;
  r record;
  m record;
begin
  select f.id into v_root from public.app_note_folders f where f.workspace_id = p_ws and f.record_role = 'work_root';
  if v_root is null then
    return pg_catalog.jsonb_build_object('ok', true, 'on', false);
  end if;
  -- 업무 자료 폴더 나무 검사와 같은 잠금을 먼저, 그다음 노트 폴더 나무 잠금(순서 하나).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_library_folders_tree:' || p_ws::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_note_folders_tree:' || p_ws::text, 0));
  v_mode := coalesce((select k.mode from public.app_work_note_trash_marks k where k.tx = pg_catalog.txid_current()), 'keep');

  -- ① 만들기·맞추기(위 단부터).
  for r in
    with recursive t(id, parent_id, name, sort_order, color, lvl, path) as (
      select f.id, f.parent_id, f.name, f.sort_order, f.color, 1, array[f.id]
        from public.app_library_folders f
       where f.workspace_id = p_ws and f.deleted_at is null and f.parent_id is null
      union all
      select c.id, c.parent_id, c.name, c.sort_order, c.color, t.lvl + 1, t.path || c.id
        from public.app_library_folders c join t on c.parent_id = t.id
       where c.workspace_id = p_ws and c.deleted_at is null and c.id <> all (t.path) and t.lvl < 99
    )
    select t.id, t.parent_id, t.name, t.sort_order, t.color from t order by t.lvl, t.sort_order, t.id
  loop
    if r.parent_id is null then
      v_parent := v_root;
    else
      v_parent := (select n.id from public.app_note_folders n where n.workspace_id = p_ws and n.record_role = 'work' and n.record_ref = r.parent_id);
      if v_parent is null then
        continue;
      end if;
    end if;
    select n.id, n.name, n.parent_id, n.sort_order, n.color into m from public.app_note_folders n
     where n.workspace_id = p_ws and n.record_role = 'work' and n.record_ref = r.id;
    if found then
      if m.name is distinct from r.name or m.parent_id is distinct from v_parent
         or m.sort_order is distinct from r.sort_order or m.color is distinct from r.color then
        update public.app_note_folders set name = r.name, parent_id = v_parent, sort_order = r.sort_order, color = r.color where id = m.id;
        v_fixed := v_fixed + 1;
      end if;
    else
      insert into public.app_note_folders (workspace_id, parent_id, name, sort_order, color, record_role, record_ref)
      values (p_ws, v_parent, r.name, r.sort_order, r.color, 'work', r.id);
      v_made := v_made + 1;
    end if;
    v_keep := v_keep || r.id;
  end loop;

  -- ② 짝이 사라진 거울.
  v_gone := array(select n.id from public.app_note_folders n
                   where n.workspace_id = p_ws and n.record_role = 'work' and n.record_ref <> all (v_keep));
  if pg_catalog.cardinality(v_gone) > 0 then
    for m in
      with recursive d(id, lvl) as (
        select v_root, 0
        union all
        select c.id, d.lvl + 1 from public.app_note_folders c join d on c.parent_id = d.id
         where c.workspace_id = p_ws and d.lvl < 101
      )
      select n.id, n.record_ref, n.parent_id, coalesce(d.lvl, 0) as lvl
        from public.app_note_folders n left join d on d.id = n.id
       where n.id = any (v_gone)
       order by coalesce(d.lvl, 0) desc, n.id
    loop
      -- 갈 곳: 위로 올라가며 지워지지 않는 첫 폴더(남는 거울 또는 work_root).
      v_target := m.parent_id;
      v_guard := 0;
      while v_target is not null and v_target = any (v_gone) and v_guard < 200 loop
        v_target := (select n.parent_id from public.app_note_folders n where n.id = v_target);
        v_guard := v_guard + 1;
      end loop;
      if v_target is null or v_target = any (v_gone) then
        v_target := v_root;
      end if;
      v_tname := (select n.name from public.app_note_folders n where n.id = v_target);
      v_lib_trashed := exists (select 1 from public.app_library_folders f where f.id = m.record_ref and f.workspace_id = p_ws and f.deleted_at is not null);
      -- 함께 지우기(trash): 맨 위 노트만 넣는다(하위 노트는 휴지통 함께 트리거가 같은 시각으로 따라간다).
      if v_lib_trashed and v_mode = 'trash' then
        update public.app_notes n
           set deleted_at = pg_catalog.now(), metadata = n.metadata || pg_catalog.jsonb_build_object('work_trashed', true)
         where n.workspace_id = p_ws and n.kind = 'note' and n.record_kind is null and n.deleted_at is null
           and n.metadata ->> 'folder_id' = m.id::text
           and (n.parent_note_id is null or not exists (select 1 from public.app_notes p where p.id = n.parent_note_id and p.metadata ->> 'folder_id' = m.id::text));
        get diagnostics v_n = row_count;
        v_trashed := v_trashed + v_n;
      end if;
      update public.app_notes n
         set metadata = case when v_lib_trashed
                             then n.metadata || pg_catalog.jsonb_build_object('folder_id', v_target, 'folder', v_tname, 'work_from', m.record_ref)
                             else (n.metadata - 'work_from' - 'work_trashed') || pg_catalog.jsonb_build_object('folder_id', v_target, 'folder', v_tname) end
       where n.workspace_id = p_ws and n.kind = 'note' and n.record_kind is null and n.metadata ->> 'folder_id' = m.id::text;
      get diagnostics v_n = row_count;
      v_moved := v_moved + v_n;
      -- 거울 아래에 남은 다른 폴더가 있으면(있을 수 없지만) 갈 곳으로 올린 뒤 지운다.
      update public.app_note_folders c set parent_id = v_target where c.parent_id = m.id and c.id <> all (v_gone);
      delete from public.app_note_folders n where n.id = m.id and n.workspace_id = p_ws and n.record_role = 'work';
      v_removed := v_removed + 1;
    end loop;
  end if;

  -- ③ 되살린 업무 자료 폴더로 노트 되돌리기(폴더 자리 먼저, 휴지통은 다음 문장 — 하위 노트는 휴지통 함께 트리거가 되살림).
  update public.app_notes n
     set metadata = (n.metadata - 'work_from') || pg_catalog.jsonb_build_object('folder_id', f.id, 'folder', f.name)
    from public.app_note_folders f
   where n.workspace_id = p_ws and n.kind = 'note' and n.record_kind is null and n.metadata ? 'work_from'
     and f.workspace_id = p_ws and f.record_role = 'work' and f.record_ref::text = n.metadata ->> 'work_from';
  get diagnostics v_back = row_count;
  update public.app_notes n
     set deleted_at = null, metadata = n.metadata - 'work_trashed'
   where n.workspace_id = p_ws and n.kind = 'note' and n.metadata ? 'work_trashed' and not n.metadata ? 'work_from'
     and n.deleted_at is not null;
  update public.app_notes n
     set metadata = n.metadata - 'work_trashed'
   where n.workspace_id = p_ws and n.kind = 'note' and n.metadata ? 'work_trashed' and not n.metadata ? 'work_from';

  -- ④ 영구 삭제된 업무 자료 폴더를 가리키는 표시는 지운다.
  update public.app_notes n
     set metadata = n.metadata - 'work_from' - 'work_trashed'
   where n.workspace_id = p_ws and n.kind = 'note' and n.metadata ? 'work_from'
     and not exists (select 1 from public.app_library_folders f where f.workspace_id = p_ws and f.id::text = n.metadata ->> 'work_from');

  -- ⑤ 폴더 이름 글자.
  update public.app_notes n
     set metadata = pg_catalog.jsonb_set(n.metadata, '{folder}', pg_catalog.to_jsonb(f.name))
    from public.app_note_folders f
   where n.workspace_id = p_ws and n.kind = 'note' and n.record_kind is null
     and f.workspace_id = p_ws and f.record_role in ('work', 'work_root')
     and n.metadata ->> 'folder_id' = f.id::text and (n.metadata ->> 'folder') is distinct from f.name;

  return pg_catalog.jsonb_build_object('ok', true, 'on', true, 'made', v_made, 'fixed', v_fixed, 'removed', v_removed,
    'moved', v_moved, 'trashed', v_trashed, 'back', v_back);
end
$$;

-- 거울 맞추기 감싸기: 서버 쓰기 표시(기록 거울과 같은 표 — 노트 폴더 지킴이가 알아봄)를 걸고, 실패해도 업무 자료 저장은 막지 않는다.
create function private.app_work_note_sync(p_ws uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mine boolean;
  v_out jsonb;
begin
  if p_ws is null or not exists (select 1 from public.app_note_folders f where f.workspace_id = p_ws and f.record_role = 'work_root') then
    return null;
  end if;
  insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
  v_mine := found;
  begin
    v_out := private.app_work_note_apply(p_ws);
    delete from public.app_work_note_pending where workspace_id = p_ws;
  exception when others then
    delete from public.app_work_note_pending where workspace_id = p_ws;
    insert into public.app_work_note_pending (workspace_id, code) values (p_ws, sqlstate);
    v_out := pg_catalog.jsonb_build_object('ok', false, 'code', sqlstate);
  end;
  if v_mine then
    delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
  end if;
  return v_out;
end
$$;

-- 업무 자료 폴더 표: 문장 하나가 바꾼 작업공간마다 한 번 맞춘다(거울에 쓰이는 칸이 바뀐 줄만).
create function private.app_work_note_on_library()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
begin
  -- 전환 표 이름은 그 트리거에 있는 것만 쓸 수 있어 문장 종류마다 따로 읽는다.
  if tg_op = 'INSERT' then
    for v_ws in select distinct n.workspace_id from new_rows n loop
      perform private.app_work_note_sync(v_ws);
    end loop;
  elsif tg_op = 'UPDATE' then
    for v_ws in select distinct n.workspace_id from new_rows n join old_rows o on o.id = n.id
                 where n.name is distinct from o.name or n.parent_id is distinct from o.parent_id or n.sort_order is distinct from o.sort_order
                    or n.color is distinct from o.color or n.deleted_at is distinct from o.deleted_at or n.workspace_id is distinct from o.workspace_id loop
      perform private.app_work_note_sync(v_ws);
    end loop;
  else
    for v_ws in select distinct o.workspace_id from old_rows o loop
      perform private.app_work_note_sync(v_ws);
    end loop;
  end if;
  return null;
end
$$;

-- 노트 폴더: 어느 폴더가 work_root로 표시되면(켜기 함수, 또는 CC의 한 번 정리 SQL) 같은 거래에서 거울을 만든다.
create function private.app_work_note_on_root()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.app_work_note_sync(new.workspace_id);
  return null;
end
$$;

-- 노트 폴더: 거울 나무(work_root·work) 아래에 사람이 폴더를 만들거나 끌어 넣는 것은 거절한다(거울 나무 = 업무 자료 나무).
-- 노트 화면의 [새 폴더]는 app_note_work_folder_edit('create')로 업무 자료 폴더를 만들고, 거울이 저절로 생긴다.
-- 폴더 지우기에 딸려 아래 폴더가 한 단 위로 오르는 것(트리거 깊이 2 이상)과 서버 거울은 그대로 둔다.
create function private.app_work_note_folder_insert_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.app_record_note_syncing() or pg_catalog.pg_trigger_depth() > 1 then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.parent_id is not distinct from old.parent_id then
    return new;
  end if;
  if new.parent_id is not null and exists (select 1 from public.app_note_folders p
       where p.id = new.parent_id and p.record_role in ('work_root', 'work')) then
    raise exception using errcode = '42501', message = 'WORK_FOLDER_SERVER_PART: folders under the work notes folder follow the library folders';
  end if;
  return new;
end
$$;

-- 노트: 사람이 그 노트를 다른 폴더로 옮기거나 휴지통에서 되살리면, 업무 자료 폴더를 되살릴 때 따라갈 표시(work_from·work_trashed)를 지운다.
create function private.app_work_note_mark_clear()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.app_record_note_syncing() then
    return new;
  end if;
  if (new.metadata ->> 'folder_id') is distinct from (old.metadata ->> 'folder_id')
     or (old.deleted_at is not null and new.deleted_at is null) then
    new.metadata := new.metadata - 'work_from' - 'work_trashed';
  end if;
  return new;
end
$$;

-- 업무 자료 폴더 휴지통 넣기 도우미(질문 1): 이 거래의 노트 처리(trash|keep)를 적고 지금과 같은 폴더 DELETE를 보낸다(가로채기 트리거가 휴지통 표시).
create function private.app_work_note_trash(p_lib uuid, p_notes text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_n integer;
begin
  if p_notes is null or p_notes not in ('trash', 'keep') then
    raise exception using errcode = '22023', message = 'WORK_NOTES_CHOICE';
  end if;
  select f.workspace_id into v_ws from public.app_library_folders f where f.id = p_lib and f.deleted_at is null;
  if v_ws is null or not private.app_is_workspace_owner(v_ws) then
    raise exception using errcode = 'P0002', message = 'LIB_FOLDER_NOT_FOUND';
  end if;
  delete from public.app_work_note_trash_marks where tx = pg_catalog.txid_current();
  insert into public.app_work_note_trash_marks (tx, mode) values (pg_catalog.txid_current(), p_notes);
  delete from public.app_library_folders f where f.id = p_lib and f.workspace_id = v_ws and f.deleted_at is null;
  get diagnostics v_n = row_count;
  delete from public.app_work_note_trash_marks where tx = pg_catalog.txid_current();
  if not exists (select 1 from public.app_library_folders f where f.id = p_lib and f.deleted_at is not null) then
    raise exception using errcode = 'P0002', message = 'LIB_FOLDER_NOT_FOUND';
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'id', p_lib, 'notes', p_notes,
    'pending', exists (select 1 from public.app_work_note_pending w where w.workspace_id = v_ws));
end
$$;

-- 기록 폴더 지킴이(같은 서명으로 다시): 기록 폴더(org_root·report_root·area)는 지금과 같다.
-- work_root: 이름·색·순서는 사람도 바꾼다(표시로 알아보므로). 자리·표시·지우기는 서버만(끄기는 app_note_work_root_set).
-- work(업무 자료 거울): 이름·자리·색·순서·표시·지우기 모두 서버만(노트 화면에서는 app_note_work_folder_edit — 업무 자료 폴더를 고치면 거울이 따라감).
--   노트 전용 설정(노트 정렬·속성 칸·표 보기·잠금)은 사람이 그대로 바꾼다.
create or replace function private.app_record_note_folder_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.app_record_note_syncing() or old.record_role is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if old.record_role = 'work_root' then
    if tg_op = 'DELETE' or new.parent_id is distinct from old.parent_id
       or new.record_role is distinct from old.record_role or new.record_ref is distinct from old.record_ref
       or new.workspace_id is distinct from old.workspace_id then
      raise exception 'WORK_FOLDER_SERVER_PART: the work notes folder stays on top; turn it off instead' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.record_role = 'work' then
    if tg_op = 'DELETE' or new.name is distinct from old.name or new.parent_id is distinct from old.parent_id
       or new.record_role is distinct from old.record_role or new.record_ref is distinct from old.record_ref
       or new.workspace_id is distinct from old.workspace_id or new.color is distinct from old.color
       or new.sort_order is distinct from old.sort_order then
      raise exception 'WORK_FOLDER_SERVER_PART: work note folders follow the library folders' using errcode = '42501';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' or new.name is distinct from old.name or new.parent_id is distinct from old.parent_id
     or new.record_role is distinct from old.record_role or new.record_ref is distinct from old.record_ref
     or new.workspace_id is distinct from old.workspace_id then
    raise exception 'RECORD_FOLDER_SERVER_PART: record folders follow their records' using errcode = '42501';
  end if;
  return new;
end
$$;

-- 켜기·끄기: 노트 맨 위 폴더 하나를 '업무 메모'(work_root)로 표시하고 거울을 만든다. 끄면 표시만 풀고 폴더·노트는 그대로.
-- 켜기는 맨 위·표시 없는 폴더만, 작업공간에 하나만. 그 아래 이미 있던 폴더·노트는 건드리지 않는다(옛 하위 폴더 정리는 CC가 따로).
create function public.app_note_work_root_set(p_folder uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.app_note_folders%rowtype;
  v_mine boolean;
  v_out jsonb;
  v_n integer;
begin
  select * into v from public.app_note_folders f where f.id = p_folder for update;
  if not found or not private.app_is_workspace_owner(v.workspace_id) then
    raise exception using errcode = 'P0002', message = 'WORK_ROOT_NOT_FOUND';
  end if;
  if p_on is null then
    raise exception using errcode = '22023', message = 'WORK_ROOT_CHOICE';
  end if;
  if p_on then
    if v.record_role = 'work_root' then
      return pg_catalog.jsonb_build_object('ok', true, 'id', v.id, 'on', true, 'made', 0);
    end if;
    if v.parent_id is not null or v.record_role is not null then
      raise exception using errcode = '23514', message = 'WORK_ROOT_SHAPE: only a plain top folder';
    end if;
    if exists (select 1 from public.app_note_folders f where f.workspace_id = v.workspace_id and f.record_role = 'work_root') then
      raise exception using errcode = '23514', message = 'WORK_ROOT_TAKEN';
    end if;
  elsif v.record_role is distinct from 'work_root' then
    raise exception using errcode = 'P0002', message = 'WORK_ROOT_NOT_FOUND';
  end if;
  insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
  v_mine := found;
  if p_on then
    -- 표시를 붙이면 트리거(app_work_note_root)가 같은 거래에서 거울을 만든다.
    update public.app_note_folders f set record_role = 'work_root', record_ref = null where f.id = v.id;
    v_out := pg_catalog.jsonb_build_object('ok', true, 'on', true,
      'made', (select pg_catalog.count(*) from public.app_note_folders f where f.workspace_id = v.workspace_id and f.record_role = 'work'),
      'pending', exists (select 1 from public.app_work_note_pending w where w.workspace_id = v.workspace_id));
  else
    update public.app_note_folders f set record_role = null, record_ref = null
     where f.workspace_id = v.workspace_id and f.record_role in ('work_root', 'work');
    get diagnostics v_n = row_count;
    update public.app_notes n set metadata = n.metadata - 'work_from' - 'work_trashed'
     where n.workspace_id = v.workspace_id and n.kind = 'note' and (n.metadata ? 'work_from' or n.metadata ? 'work_trashed');
    delete from public.app_work_note_pending where workspace_id = v.workspace_id;
    v_out := pg_catalog.jsonb_build_object('ok', true, 'on', false, 'released', v_n);
  end if;
  if v_mine then
    delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
  end if;
  return v_out || pg_catalog.jsonb_build_object('id', v.id);
end
$$;

-- 업무 자료 폴더 휴지통 넣기(질문 1): p_notes = 'trash'(안 노트도 노트 휴지통에, 폴더를 되살리면 함께 되살림) | 'keep'(노트는 한 단 위로, 되살리면 돌아옴).
create function public.app_library_folder_trash(p_id uuid, p_notes text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.app_work_note_trash(p_id, p_notes);
end
$$;

-- 지우기 전에 물을 숫자: 그 업무 자료 폴더(와 아래 폴더)의 거울 안 휴지통 밖 노트 수(맨 위 노트만 — 하위 노트는 함께 움직임). 이름·내용 없음.
create function public.app_library_folder_note_count(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_n integer;
begin
  select f.workspace_id into v_ws from public.app_library_folders f where f.id = p_id and f.deleted_at is null;
  if v_ws is null or not private.app_is_workspace_owner(v_ws) then
    raise exception using errcode = 'P0002', message = 'LIB_FOLDER_NOT_FOUND';
  end if;
  with recursive sub(id, lvl) as (
    select p_id, 1
    union all
    select c.id, sub.lvl + 1 from public.app_library_folders c join sub on c.parent_id = sub.id
     where c.workspace_id = v_ws and c.deleted_at is null and sub.lvl < 101
  ), mirrors as (
    select n.id from public.app_note_folders n join sub on sub.id = n.record_ref
     where n.workspace_id = v_ws and n.record_role = 'work'
  )
  select pg_catalog.count(*)::integer into v_n from public.app_notes x
   where x.workspace_id = v_ws and x.kind = 'note' and x.deleted_at is null and x.record_kind is null and x.parent_note_id is null
     and x.metadata ->> 'folder_id' in (select mirrors.id::text from mirrors);
  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'notes', v_n,
    'on', exists (select 1 from public.app_note_folders f where f.workspace_id = v_ws and f.record_role = 'work_root'));
end
$$;

-- 노트 화면에서 거울 폴더 손질(질문 3 ② 양방향): 업무 자료 폴더를 고치고, 거울은 같은 거래에서 트리거가 따라간다.
-- p_action: rename(p_name) | move(p_target = 새 위 폴더: work 또는 work_root, p_sort 비우면 맨 끝) | create(p_folder = 위 폴더, p_name, p_sort)
--           | color(p_color 1~8 또는 비움) | trash(p_notes = trash|keep).
-- p_base(판 확인, 비우면 건너뜀): 화면이 본 그 노트 폴더의 {name, parent_id}. 지금과 다르면 'WORK_FOLDER_CHANGED'(다른 곳에서 바뀜 — 다시 불러옴).
-- work_root의 rename은 노트 폴더 이름만(업무 자료에는 맨 위 폴더가 없다).
create function public.app_note_work_folder_edit(p_folder uuid, p_action text, p_name text, p_target uuid, p_sort integer,
  p_color smallint, p_notes text, p_base jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.app_note_folders%rowtype;
  t public.app_note_folders%rowtype;
  v_lib public.app_library_folders%rowtype;
  v_parent_lib uuid;
  v_new uuid;
  v_sort integer;
  v_mine boolean;
  v_lid uuid;
begin
  select * into v from public.app_note_folders f where f.id = p_folder;
  if not found or not private.app_is_workspace_owner(v.workspace_id) or v.record_role is null or v.record_role not in ('work_root', 'work') then
    raise exception using errcode = 'P0002', message = 'WORK_FOLDER_NOT_FOUND';
  end if;
  if p_base is not null and ((p_base ? 'name' and (p_base ->> 'name') is distinct from v.name)
     or (p_base ? 'parent_id' and coalesce(p_base ->> 'parent_id', '') is distinct from coalesce(v.parent_id::text, ''))) then
    raise exception using errcode = '40001', message = 'WORK_FOLDER_CHANGED';
  end if;
  if v.record_role = 'work' then
    select * into v_lib from public.app_library_folders f
     where f.id = v.record_ref and f.workspace_id = v.workspace_id and f.deleted_at is null for update;
    if not found then
      raise exception using errcode = '40001', message = 'WORK_FOLDER_CHANGED';
    end if;
  end if;
  if p_action = 'rename' then
    if v.record_role = 'work_root' then
      insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
      v_mine := found;
      update public.app_note_folders f set name = pg_catalog.btrim(coalesce(p_name, '')) where f.id = v.id;
      if v_mine then
        delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
      end if;
      perform private.app_work_note_sync(v.workspace_id);
    else
      update public.app_library_folders f set name = pg_catalog.btrim(coalesce(p_name, '')) where f.id = v_lib.id;
    end if;
    v_lid := v_lib.id;
  elsif p_action = 'move' then
    if v.record_role <> 'work' then
      raise exception using errcode = '22023', message = 'WORK_FOLDER_ACTION';
    end if;
    select * into t from public.app_note_folders f where f.id = p_target and f.workspace_id = v.workspace_id and f.record_role in ('work_root', 'work');
    if not found then
      raise exception using errcode = 'P0002', message = 'WORK_FOLDER_NOT_FOUND';
    end if;
    v_parent_lib := case when t.record_role = 'work' then t.record_ref end;
    v_sort := coalesce(p_sort, (select coalesce(pg_catalog.max(s.sort_order), 0) + 1 from public.app_library_folders s
                                 where s.workspace_id = v.workspace_id and s.deleted_at is null and s.parent_id is not distinct from v_parent_lib and s.id <> v_lib.id));
    update public.app_library_folders f set parent_id = v_parent_lib, sort_order = v_sort where f.id = v_lib.id;
    v_lid := v_lib.id;
  elsif p_action = 'create' then
    v_parent_lib := case when v.record_role = 'work' then v_lib.id end;
    v_sort := coalesce(p_sort, (select coalesce(pg_catalog.max(s.sort_order), 0) + 1 from public.app_library_folders s
                                 where s.workspace_id = v.workspace_id and s.deleted_at is null and s.parent_id is not distinct from v_parent_lib));
    insert into public.app_library_folders (workspace_id, project_id, parent_id, name, sort_order)
    values (v.workspace_id, case when v.record_role = 'work' then v_lib.project_id end, v_parent_lib, pg_catalog.btrim(coalesce(p_name, '')), v_sort)
    returning id into v_new;
    v_lid := v_new;
  elsif p_action = 'color' then
    if v.record_role <> 'work' then
      raise exception using errcode = '22023', message = 'WORK_FOLDER_ACTION';
    end if;
    update public.app_library_folders f set color = p_color where f.id = v_lib.id;
    v_lid := v_lib.id;
  elsif p_action = 'trash' then
    if v.record_role <> 'work' then
      raise exception using errcode = '22023', message = 'WORK_FOLDER_ACTION';
    end if;
    perform private.app_work_note_trash(v_lib.id, p_notes);
    v_lid := v_lib.id;
  else
    raise exception using errcode = '22023', message = 'WORK_FOLDER_ACTION';
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'action', p_action, 'library_id', v_lid,
    'folder_id', case when v_lid is null then v.id
                      else (select n.id from public.app_note_folders n where n.workspace_id = v.workspace_id and n.record_role = 'work' and n.record_ref = v_lid) end,
    'pending', exists (select 1 from public.app_work_note_pending w where w.workspace_id = v.workspace_id));
end
$$;

revoke all on function private.app_work_note_apply(uuid), private.app_work_note_sync(uuid), private.app_work_note_on_library(), private.app_work_note_on_root(),
  private.app_work_note_folder_insert_guard(), private.app_work_note_mark_clear(), private.app_work_note_trash(uuid, text),
  private.app_record_note_folder_guard()
  from public, anon, authenticated, service_role;
revoke all on function public.app_note_work_root_set(uuid, boolean), public.app_library_folder_trash(uuid, text),
  public.app_library_folder_note_count(uuid),
  public.app_note_work_folder_edit(uuid, text, text, uuid, integer, smallint, text, jsonb)
  from public, anon, service_role;
grant execute on function public.app_note_work_root_set(uuid, boolean), public.app_library_folder_trash(uuid, text),
  public.app_library_folder_note_count(uuid),
  public.app_note_work_folder_edit(uuid, text, text, uuid, integer, smallint, text, jsonb)
  to authenticated;

-- 4) 트리거.
create trigger app_work_note_library_ins after insert on public.app_library_folders
  referencing new table as new_rows for each statement execute function private.app_work_note_on_library();
create trigger app_work_note_library_upd after update on public.app_library_folders
  referencing old table as old_rows new table as new_rows for each statement execute function private.app_work_note_on_library();
create trigger app_work_note_library_del after delete on public.app_library_folders
  referencing old table as old_rows for each statement execute function private.app_work_note_on_library();
create trigger app_work_note_root after update of record_role on public.app_note_folders
  for each row when (new.record_role = 'work_root' and old.record_role is distinct from 'work_root')
  execute function private.app_work_note_on_root();
create trigger app_work_note_folder_insert_guard before insert or update of parent_id on public.app_note_folders
  for each row execute function private.app_work_note_folder_insert_guard();
create trigger app_work_note_mark_clear before update of metadata, deleted_at on public.app_notes
  for each row when (old.metadata ? 'work_from' or old.metadata ? 'work_trashed')
  execute function private.app_work_note_mark_clear();

-- 사후 확인: private 함수 일곱·public 함수 넷 모두 DEFINER·search_path 고정, private은 실행권 없음, public은 authenticated만,
-- 지킴이 새 본문, 트리거 여섯 켜짐, 새 표 둘 RLS·정책 없음·권한 없음, 세 표 RLS·anon 권한 그대로, 표시 칸 권한 없음, 아직 아무 폴더도 표시 없음. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and (p.proname like 'app\_work\_note\_%' or p.proname = 'app_record_note_folder_guard')
         and p.prosecdef and p.proconfig = array['search_path=""']
         and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) <> 8
     or (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname like 'app\_work\_note\_%') <> 7
     or (select count(*) from pg_proc where oid in (to_regprocedure('public.app_note_work_root_set(uuid,boolean)'),
           to_regprocedure('public.app_library_folder_trash(uuid,text)'), to_regprocedure('public.app_library_folder_note_count(uuid)'),
           to_regprocedure('public.app_note_work_folder_edit(uuid,text,text,uuid,integer,smallint,text,jsonb)'))
         and prosecdef and proconfig = array['search_path=""'] and has_function_privilege('authenticated', oid, 'execute')
         and not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('service_role', oid, 'execute')) <> 4
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_folder_guard()')
         and prosrc like '%RECORD_FOLDER_SERVER_PART%' and prosrc like '%WORK_FOLDER_SERVER_PART%') <> 1
     or (select count(*) from pg_trigger where tgname like 'app\_work\_note\_%' and tgenabled = 'O') <> 6
     or (select count(*) from pg_trigger where tgname = 'app_record_note_folder_guard' and tgenabled = 'O') <> 1
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_work_note_pending'), to_regclass('public.app_work_note_trash_marks'))) <> 2
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_work_note_pending'), to_regclass('public.app_work_note_trash_marks')))
     or has_table_privilege('authenticated', 'public.app_work_note_pending', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_work_note_pending', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_work_note_pending', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_work_note_trash_marks', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_work_note_trash_marks', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_work_note_trash_marks', 'select,insert,update,delete')
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_library_folders'),
         to_regclass('public.app_note_folders'), to_regclass('public.app_notes'))) <> 3
     or has_table_privilege('anon', 'public.app_library_folders', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_note_folders', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'record_role', 'insert,update')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'record_ref', 'insert,update')
     or exists (select 1 from public.app_note_folders where record_role in ('work_root', 'work')) then
    raise exception 'WORK_NOTES_MIRROR_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261214090000', 'work_notes_mirror', array['WORKNOTE PR-1: app_note_folders record_role adds work_root (one per workspace) and work (record_ref = library folder id, one mirror each); same-transaction mirror of the library folder tree under work_root (create, rename, move, order, color, trash with notes trash or keep, restore brings notes back, purge clears marks); tables app_work_note_pending and app_work_note_trash_marks (RLS on, no policies, no API grants); seven private definer functions without execute grants and six triggers; app_record_note_folder_guard recreated with the same signature (record folders unchanged, work folders server-only, work_root name/color/order by owner); SECURITY DEFINER app_note_work_root_set(uuid,boolean), app_library_folder_trash(uuid,text), app_library_folder_note_count(uuid), app_note_work_folder_edit(uuid,text,text,uuid,integer,smallint,text,jsonb) (empty search_path, authenticated execute only, owner of the row workspace only); no policy, table grant or RLS change; no existing row changed']);
commit;
