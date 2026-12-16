begin;
-- TRASH-사업기록 ②(이슈 #3636 3단계): 사업 기록 줄·진행 기록·진행상황의 [삭제]를 휴지통으로 보낸다. 앞 단계 ①(20261210300000_project_record_trash_cols)이
-- 세 표(app_business_records·app_project_progress_updates·app_project_workstreams)에 deleted_at 칸과 숨김 정책(restrictive, PUBLIC)을 더했고,
-- 그 표를 읽는 길(INVOKER 함수 8·Edge 3)이 휴지통 행을 이미 거른다(drive-summary 배포 확인 뒤 이 파일). 틀은 조직 기록 ②(20261208200000)와 같다.
--  1) 삭제 가로채기 트리거 `<표>_a_trash_before_delete` 3개(함수 하나 private.app_trash_project_record_before_delete, DEFINER, search_path 고정, 실행권 없음):
--     DELETE는 실제로 지우지 않고 deleted_at만 채운다. 화면의 지우기 요청(owner RLS REST DELETE)은 그대로 두고 서버가 휴지통으로 바꾼다.
--     이미 휴지통인 행의 DELETE(영구 삭제)와 다른 삭제에 딸려 지워지는 행(사업영역 영구 삭제·작업공간 삭제 cascade, 트리거 깊이 2 이상)은 지금처럼 지운다.
--     본문·연결은 건드리지 않는다(표시 칸 하나만). 사업 기록 줄은 기존 지킴이 트리거(app_business_records_guard)가 고칠 때마다 updated_at을 서버 시각으로 바꾸므로
--     휴지통에 넣기·되살리기도 updated_at이 바뀐다(지킴이는 그대로 둔다).
--  2) 같은 원래 줄 다시 넣기: 사업 기록 줄에는 고유 색인 app_business_records_source_once(작업공간·출처 종류·원래 줄)가 있어, 휴지통에 든 줄과 같은 원래 줄을
--     다시 [사업]으로 넣으면 고유 색인이 막고 화면은 '이미 들어감'으로 보아 아무 줄도 보이지 않게 된다(휴지통 줄은 숨어 있으므로).
--     그래서 넣기 전 트리거 app_business_records_a_trash_dup_before_insert(함수 private.app_trash_business_record_dup_before_insert, DEFINER, 실행권 없음)가
--     넣는 사람이 그 작업공간 주인일 때만, 같은 작업공간·같은 출처의 '휴지통에 든' 줄을 먼저 영구 삭제한다(휴지통 행만 — 살아 있는 줄·남의 작업공간은 건드리지 않음).
--     원래 줄이 그대로 있어 같은 내용을 다시 넣는 경우라 잃는 것이 없다. 색인 자체는 바꾸지 않는다(승인형 workflow는 색인 지우기를 받지 않음).
--  3) 색인 `<표>_trash_idx` 3개(사업영역, deleted_at) — 휴지통 행만.
--  4) 휴지통 RPC 3개(app_trash_list/restore/purge)를 저장소 마지막 원문(20261208200000)에서 같은 서명으로 교체해 종류 'project_record'
--     (세 표 묶음, 줄마다 table = record·progress·workstream)를 더한다. 앞 종류 동작은 그대로다(원문 그대로 두고 분기 하나만 더함).
--     주인 확인은 기록이 달린 사업영역(app_spaces)의 작업공간(private.app_is_workspace_owner)으로 한다. 되살리기는 표시만 비운다.
--     사업영역이 휴지통이면 TRASH_PARENT_IN_TRASH로 거절(사업영역부터 되살린다). 영구 삭제는 휴지통 행만, 사람이 휴지통에서 누를 때만.
--  5) Claude 연결 되돌리기(app_mcp_write_undo, INVOKER)를 같은 서명·같은 권한으로 교체: 사업 기록 줄 '만들기' 되돌리기는 이제 휴지통으로 간다
--     (가로챈 삭제는 0줄로 세어지므로 지우기 전에 세고, 지운 뒤에도 보이면 CHANGED — 조직 기록과 같은 판정). 다른 종류·동작은 원문 그대로.
-- 새 정책·표 권한·anon·PUBLIC 권한 없음. 기존 정책·칸·행은 바꾸지 않는다(적용 때 휴지통 행 0개 — ①이 칸만 더했으므로).
-- 짝 파일: docs/20261212003000_project_record_trash_db.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
-- 확인과 바꾸기 사이에 다른 저장이 끼어들지 않게 쓰기만 잠근다(읽기는 그대로).
lock table public.app_business_records, public.app_project_progress_updates, public.app_project_workstreams in share row exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212003000')
     -- 앞 단계 ①이 적용돼 있어야 한다(칸·숨김 정책).
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210300000' and name = 'project_record_trash_cols') <> 1
     or (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_business_records'),
         to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
         and attname = 'deleted_at' and atttypid = 'timestamptz'::regtype and not attisdropped) <> 3
     or (select count(*) from pg_policy where polrelid in (to_regclass('public.app_business_records'),
         to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
         and polname in ('app_business_records_trash_hidden', 'app_project_progress_updates_trash_hidden', 'app_project_workstreams_trash_hidden')
         and not polpermissive) <> 3
     -- 이번에 만들 것이 아직 없어야 한다.
     or to_regprocedure('private.app_trash_project_record_before_delete()') is not null
     or to_regprocedure('private.app_trash_business_record_dup_before_insert()') is not null
     or exists (select 1 from pg_trigger where tgrelid in (to_regclass('public.app_business_records'),
         to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
         and tgname like '%trash%')
     or to_regclass('public.app_business_records_trash_idx') is not null
     or to_regclass('public.app_project_progress_updates_trash_idx') is not null
     or to_regclass('public.app_project_workstreams_trash_idx') is not null
     -- 세 표에 삭제 때 도는 다른 사용자 트리거가 없어야 한다(가로채기가 맨 앞에서 실제 삭제를 건너뛰므로).
     or exists (select 1 from pg_trigger where tgrelid in (to_regclass('public.app_business_records'),
         to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
         and not tgisinternal and (tgtype::integer & 8) <> 0)
     -- 쓰는 칸이 있어야 한다(목록 미리보기·사업영역 이름·주인 확인·같은 원래 줄 찾기).
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_business_records') and not attisdropped
         and attname in ('id', 'workspace_id', 'space_id', 'body', 'day', 'updated_at', 'source_kind', 'source_id')) <> 8
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_project_progress_updates') and not attisdropped
         and attname in ('id', 'project_id', 'summary', 'effective_on')) <> 4
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_project_workstreams') and not attisdropped
         and attname in ('id', 'project_id', 'title')) <> 3
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_spaces') and not attisdropped
         and attname in ('id', 'workspace_id', 'name', 'deleted_at')) <> 4
     -- 휴지통 행이 아직 없어야 한다(①은 칸만 더했다).
     or exists (select 1 from public.app_business_records where deleted_at is not null)
     or exists (select 1 from public.app_project_progress_updates where deleted_at is not null)
     or exists (select 1 from public.app_project_workstreams where deleted_at is not null)
     -- 교체하는 함수 4개가 저장소의 마지막 원문(20261208200000) 그대로여야 한다(본문 해시·권한 모양). 다르면 운영에 저장소 밖 변경이 있는 것이라 멈춘다.
     or to_regprocedure('private.app_is_workspace_owner(uuid)') is null
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_trash_list(text)') and prosecdef
         and proconfig = array['search_path=""'] and pg_catalog.md5(prosrc) = '2950a58bbd763f2eb0632548ac59fca3') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_trash_restore(text,uuid)') and prosecdef
         and proconfig = array['search_path=""'] and pg_catalog.md5(prosrc) = '20aec823630d4f1fdcb96359f2ae5709') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_trash_purge(text,uuid)') and prosecdef
         and proconfig = array['search_path=""'] and pg_catalog.md5(prosrc) = '4c905a79a5f7830972a77e167f4b7694') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_write_undo(uuid)') and not prosecdef
         and proconfig = array['search_path=""'] and pg_catalog.md5(prosrc) = '727f81308f7fa49165b8e5d82e9493a4') <> 1
     -- RLS 켜짐·force 꺼짐(트리거·RPC가 소유자 권한으로 표시 칸을 쓴다).
     or (select count(*) from pg_class where oid in (to_regclass('public.app_business_records'),
         to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
         and relrowsecurity and not relforcerowsecurity) <> 3
     -- 적용하는 역할이 세 표·사업영역 표의 소유자이거나 RLS를 건너뛴다(트리거·RPC의 소유자가 된다).
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid in (to_regclass('public.app_business_records'), to_regclass('public.app_project_progress_updates'),
           to_regclass('public.app_project_workstreams'), to_regclass('public.app_spaces'))) <> 4 then
    raise exception 'PROJECT_RECORD_TRASH_DB_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

create index app_business_records_trash_idx on public.app_business_records (space_id, deleted_at) where deleted_at is not null;
create index app_project_progress_updates_trash_idx on public.app_project_progress_updates (project_id, deleted_at) where deleted_at is not null;
create index app_project_workstreams_trash_idx on public.app_project_workstreams (project_id, deleted_at) where deleted_at is not null;

-- 삭제 가로채기: 표시만 하고 실제 삭제를 건너뛴다. 영구 삭제(이미 휴지통 행)와 딸린 cascade 삭제는 지금처럼 지운다.
-- 본문은 세 표 이름으로만 가른다(동적 SQL 없음). public 표만 직접 부른다(private 함수 호출 없음).
create function private.app_trash_project_record_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is not null or pg_catalog.pg_trigger_depth() > 1 or tg_table_schema <> 'public' then
    return old;
  end if;
  if tg_table_name = 'app_business_records' then
    update public.app_business_records set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
  elsif tg_table_name = 'app_project_progress_updates' then
    update public.app_project_progress_updates set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
  elsif tg_table_name = 'app_project_workstreams' then
    update public.app_project_workstreams set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
  else
    return old;
  end if;
  return null;
end
$$;
revoke all on function private.app_trash_project_record_before_delete() from public, anon, authenticated, service_role;

create trigger app_business_records_a_trash_before_delete
before delete on public.app_business_records
for each row execute function private.app_trash_project_record_before_delete();
create trigger app_project_progress_updates_a_trash_before_delete
before delete on public.app_project_progress_updates
for each row execute function private.app_trash_project_record_before_delete();
create trigger app_project_workstreams_a_trash_before_delete
before delete on public.app_project_workstreams
for each row execute function private.app_trash_project_record_before_delete();

-- 같은 원래 줄 다시 넣기(위 2): 넣는 사람이 그 작업공간 주인일 때만, 같은 작업공간·같은 출처의 휴지통 줄을 먼저 영구 삭제한다.
-- 휴지통 행이라 삭제 가로채기가 통과시킨다. 출처 없는 줄(user)·살아 있는 줄·다른 작업공간 줄은 건드리지 않는다. 넣기 자체는 그대로 지킴이·소유자 정책·고유 색인을 지난다.
create function private.app_trash_business_record_dup_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.source_id is not null and private.app_is_workspace_owner(new.workspace_id) then
    delete from public.app_business_records r
     where r.workspace_id = new.workspace_id and r.source_kind = new.source_kind and r.source_id = new.source_id
       and r.deleted_at is not null;
  end if;
  return new;
end
$$;
revoke all on function private.app_trash_business_record_dup_before_insert() from public, anon, authenticated, service_role;

create trigger app_business_records_a_trash_dup_before_insert
before insert on public.app_business_records
for each row execute function private.app_trash_business_record_dup_before_insert();

-- 휴지통 목록: 종류별로 소유한 작업공간만. 'project'·'library_folder'는 묶음의 맨 위 행만, 나머지('note'·'share_page'·'org_record'·'project_record' 포함)는 휴지통 행 전부.
create or replace function public.app_trash_list(p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_kind = 'project' then
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'project',
               'id', s.id,
               'workspace_id', s.workspace_id,
               'name', s.name,
               'parent_id', s.parent_id,
               'deleted_at', s.deleted_at,
               'child_count', (select pg_catalog.count(*) from public.app_spaces c
                                where c.deleted_root_id = s.id and c.id <> s.id),
               'parent_in_trash', coalesce((select p.deleted_at is not null from public.app_spaces p where p.id = s.parent_id), false))
             order by s.deleted_at desc, s.id)
      from public.app_spaces s
      where s.deleted_at is not null
        and s.deleted_root_id = s.id
        and private.app_is_workspace_owner(s.workspace_id)
    ), '[]'::jsonb);
  elsif p_kind = 'organization' then
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'organization',
               'id', o.id,
               'workspace_id', o.workspace_id,
               'name', o.name,
               'deleted_at', o.deleted_at)
             order by o.deleted_at desc, o.id)
      from public.app_suborganizations o
      where o.deleted_at is not null
        and private.app_is_workspace_owner(o.workspace_id)
    ), '[]'::jsonb);
  elsif p_kind = 'report' then
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'report',
               'id', m.id,
               'workspace_id', m.workspace_id,
               'title', m.title,
               'series_name', m.series_name,
               'round_no', m.round_no,
               'meeting_at', m.meeting_at,
               'activity_kind', m.activity_kind,
               'deleted_at', m.deleted_at)
             order by m.deleted_at desc, m.id)
      from public.app_meetings m
      where m.deleted_at is not null
        and private.app_is_workspace_owner(m.workspace_id)
    ), '[]'::jsonb);
  elsif p_kind = 'library_folder' then
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'library_folder',
               'id', f.id,
               'workspace_id', f.workspace_id,
               'name', f.name,
               'project_id', f.project_id,
               'project_name', (select sp.name from public.app_spaces sp where sp.id = f.project_id),
               'parent_id', f.parent_id,
               'deleted_at', f.deleted_at,
               'child_count', (select pg_catalog.count(*) from public.app_library_folders c
                                where c.deleted_root_id = f.id and c.id <> f.id),
               'file_count', (select pg_catalog.count(*) from public.app_library_folder_items i
                               join public.app_library_folders c on c.id = i.folder_id
                              where c.deleted_root_id = f.id),
               'parent_in_trash', coalesce((select p.deleted_at is not null from public.app_library_folders p where p.id = f.parent_id), false))
             order by f.deleted_at desc, f.id)
      from public.app_library_folders f
      where f.deleted_at is not null
        and f.deleted_root_id = f.id
        and private.app_is_workspace_owner(f.workspace_id)
    ), '[]'::jsonb);
  elsif p_kind = 'note' then
    -- 노트·업데이트(app_notes 종류 basket·note): 휴지통 행 전부. 본문 앞부분만 미리보기로 준다(소유자 본인에게만).
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'note',
               'id', n.id,
               'workspace_id', n.workspace_id,
               'note_kind', n.kind,
               'title', n.title,
               'preview', pg_catalog.left(pg_catalog.regexp_replace(n.raw_text, '\s+', ' ', 'g'), 80),
               'occurred_at', n.occurred_at,
               'deleted_at', n.deleted_at,
               'file_count', case when pg_catalog.jsonb_typeof(n.attachments) = 'array' then pg_catalog.jsonb_array_length(n.attachments) else 0 end,
               'link_count', (select pg_catalog.count(*) from public.app_record_links l where l.note_id = n.id))
             order by n.deleted_at desc, n.id)
      from public.app_notes n
      where n.deleted_at is not null
        and private.app_is_workspace_owner(n.workspace_id)
    ), '[]'::jsonb);
  elsif p_kind = 'share_page' then
    -- 공유 페이지: 휴지통 행 전부. status는 휴지통에 있는 동안 'archived'로 닫혀 있고(공개 링크가 열리지 않음), 넣기 전 상태는 deleted_status에 있다.
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'share_page',
               'id', g.id,
               'workspace_id', g.workspace_id,
               'title', g.title,
               'prev_status', g.deleted_status,
               'deleted_at', g.deleted_at,
               'file_count', (select pg_catalog.count(*) from public.app_share_page_media m where m.page_id = g.id),
               'link_count', (select pg_catalog.count(*) from public.app_share_page_links l where l.page_id = g.id))
             order by g.deleted_at desc, g.id)
      from public.app_share_pages g
      where g.deleted_at is not null
        and private.app_is_workspace_owner(g.workspace_id)
    ), '[]'::jsonb);
  elsif p_kind = 'org_record' then
    -- 조직 기록·조직 메모·조직 타임라인(세 표 묶음, 20261208200000): 휴지통 행 전부. 줄마다 어느 표인지(table), 조직 이름, 조직이 휴지통이면 parent_in_trash.
    -- 본문은 앞부분만 미리보기로 준다(소유자 본인에게만). 주인 확인은 그 기록이 달린 조직의 작업공간으로 한다(세 표의 소유자 정책과 같은 기준).
    return coalesce((
      select pg_catalog.jsonb_agg(r.j order by r.deleted_at desc, r.id)
      from (
        select u.id, u.deleted_at, pg_catalog.jsonb_build_object(
                 'kind', 'org_record',
                 'id', u.id,
                 'workspace_id', o.workspace_id,
                 'table', 'update',
                 'organization_id', u.organization_id,
                 'organization_name', o.name,
                 'title', ''::text,
                 'preview', pg_catalog.left(pg_catalog.regexp_replace(coalesce(u.raw_text, ''), '\s+', ' ', 'g'), 80),
                 'occurred_at', u.occurred_at,
                 'deleted_at', u.deleted_at,
                 'parent_in_trash', o.deleted_at is not null) as j
          from public.app_suborganization_updates u
          join public.app_suborganizations o on o.id = u.organization_id
         where u.deleted_at is not null
           and private.app_is_workspace_owner(o.workspace_id)
        union all
        select s.id, s.deleted_at, pg_catalog.jsonb_build_object(
                 'kind', 'org_record',
                 'id', s.id,
                 'workspace_id', o.workspace_id,
                 'table', 'memo',
                 'organization_id', s.organization_id,
                 'organization_name', o.name,
                 'title', coalesce(s.title, ''),
                 'preview', pg_catalog.left(pg_catalog.regexp_replace(coalesce(s.body, ''), '\s+', ' ', 'g'), 80),
                 'occurred_at', null::timestamptz,
                 'deleted_at', s.deleted_at,
                 'parent_in_trash', o.deleted_at is not null)
          from public.app_suborganization_status_items s
          join public.app_suborganizations o on o.id = s.organization_id
         where s.deleted_at is not null
           and private.app_is_workspace_owner(o.workspace_id)
        union all
        select t.id, t.deleted_at, pg_catalog.jsonb_build_object(
                 'kind', 'org_record',
                 'id', t.id,
                 'workspace_id', o.workspace_id,
                 'table', 'timeline',
                 'organization_id', t.organization_id,
                 'organization_name', o.name,
                 'title', coalesce(t.title, ''),
                 'preview', pg_catalog.left(pg_catalog.regexp_replace(coalesce(t.summary, ''), '\s+', ' ', 'g'), 80),
                 'occurred_at', t.event_date,
                 'deleted_at', t.deleted_at,
                 'parent_in_trash', o.deleted_at is not null)
          from public.app_suborganization_timeline t
          join public.app_suborganizations o on o.id = t.organization_id
         where t.deleted_at is not null
           and private.app_is_workspace_owner(o.workspace_id)
      ) r
    ), '[]'::jsonb);
  elsif p_kind = 'project_record' then
    -- 사업 기록 줄·진행 기록·진행상황(세 표 묶음, 20261212003000): 휴지통 행 전부. 줄마다 어느 표인지(table = record·progress·workstream), 사업영역 이름, 사업영역이 휴지통이면 parent_in_trash.
    -- 본문은 앞부분만 미리보기로 준다(소유자 본인에게만). 주인 확인은 그 기록이 달린 사업영역(app_spaces)의 작업공간으로 한다.
    return coalesce((
      select pg_catalog.jsonb_agg(r.j order by r.deleted_at desc, r.id)
      from (
        select b.id, b.deleted_at, pg_catalog.jsonb_build_object(
                 'kind', 'project_record',
                 'id', b.id,
                 'workspace_id', s.workspace_id,
                 'table', 'record',
                 'project_id', b.space_id,
                 'project_name', s.name,
                 'title', ''::text,
                 'preview', pg_catalog.left(pg_catalog.regexp_replace(coalesce(b.body, ''), '\s+', ' ', 'g'), 80),
                 'occurred_at', b.day,
                 'deleted_at', b.deleted_at,
                 'parent_in_trash', s.deleted_at is not null) as j
          from public.app_business_records b
          join public.app_spaces s on s.id = b.space_id and s.workspace_id = b.workspace_id
         where b.deleted_at is not null
           and private.app_is_workspace_owner(s.workspace_id)
        union all
        select u.id, u.deleted_at, pg_catalog.jsonb_build_object(
                 'kind', 'project_record',
                 'id', u.id,
                 'workspace_id', s.workspace_id,
                 'table', 'progress',
                 'project_id', u.project_id,
                 'project_name', s.name,
                 'title', ''::text,
                 'preview', pg_catalog.left(pg_catalog.regexp_replace(coalesce(u.summary, ''), '\s+', ' ', 'g'), 80),
                 'occurred_at', u.effective_on,
                 'deleted_at', u.deleted_at,
                 'parent_in_trash', s.deleted_at is not null)
          from public.app_project_progress_updates u
          join public.app_spaces s on s.id = u.project_id
         where u.deleted_at is not null
           and private.app_is_workspace_owner(s.workspace_id)
        union all
        select w.id, w.deleted_at, pg_catalog.jsonb_build_object(
                 'kind', 'project_record',
                 'id', w.id,
                 'workspace_id', s.workspace_id,
                 'table', 'workstream',
                 'project_id', w.project_id,
                 'project_name', s.name,
                 'title', coalesce(w.title, ''),
                 'preview', ''::text,
                 'occurred_at', null::date,
                 'deleted_at', w.deleted_at,
                 'parent_in_trash', s.deleted_at is not null)
          from public.app_project_workstreams w
          join public.app_spaces s on s.id = w.project_id
         where w.deleted_at is not null
           and private.app_is_workspace_owner(s.workspace_id)
      ) r
    ), '[]'::jsonb);
  end if;
  raise exception using errcode = '22023', message = 'TRASH_KIND_UNKNOWN';
end
$$;
revoke all on function public.app_trash_list(text) from public, anon, service_role;
grant execute on function public.app_trash_list(text) to authenticated;

-- 되돌리기: 표시만 비운다. 'project'·'library_folder'는 같은 묶음 전체(상위가 아직 휴지통이면 거절), 나머지는 그 한 행('org_record'는 조직이, 'project_record'는 사업영역이 휴지통이면 거절).
create or replace function public.app_trash_restore(p_kind text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_root public.app_spaces%rowtype;
  v_lf public.app_library_folders%rowtype;
  v_ws uuid;
  v_count integer;
  v_above integer;
  v_height integer;
  v_pdel timestamptz;
  v_proot uuid;
  v_tab text;
  v_odel timestamptz;
begin
  if p_kind = 'project' then
    select * into v_root from public.app_spaces s
     where s.id = p_id and s.deleted_at is not null and s.deleted_root_id = s.id
     for update;
    if not found or not private.app_is_workspace_owner(v_root.workspace_id) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    if exists (select 1 from public.app_spaces p where p.id = v_root.parent_id and p.deleted_at is not null) then
      raise exception using errcode = '23514', message = 'TRASH_PARENT_IN_TRASH';
    end if;
    update public.app_spaces s
       set deleted_at = null, deleted_root_id = null
     where s.deleted_root_id = v_root.id
       and s.workspace_id = v_root.workspace_id;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'project', 'id', v_root.id, 'restored', v_count);
  elsif p_kind = 'organization' then
    select o.workspace_id into v_ws from public.app_suborganizations o
     where o.id = p_id and o.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    update public.app_suborganizations o set deleted_at = null where o.id = p_id and o.deleted_at is not null;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'organization', 'id', p_id, 'restored', v_count);
  elsif p_kind = 'report' then
    select m.workspace_id into v_ws from public.app_meetings m
     where m.id = p_id and m.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    update public.app_meetings m set deleted_at = null where m.id = p_id and m.deleted_at is not null;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'report', 'id', p_id, 'restored', v_count);
  elsif p_kind = 'library_folder' then
    -- 폴더 묶음 전체를 되돌린다(맨 위 폴더 + 함께 들어간 하위 폴더). 안의 자료는 폴더 안에 그대로 있었으므로 폴더가 보이면 함께 돌아온다.
    select * into v_lf from public.app_library_folders f
     where f.id = p_id and f.deleted_at is not null and f.deleted_root_id = f.id
     for update;
    if not found or not private.app_is_workspace_owner(v_lf.workspace_id) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    -- 같은 작업공간의 폴더 옮기기·휴지통 이동·되돌리기를 한 번에 하나씩(순환·100단 검사와 같은 잠금).
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_library_folders_tree:' || v_lf.workspace_id::text, 0));
    if exists (select 1 from public.app_library_folders p where p.id = v_lf.parent_id and p.deleted_at is not null) then
      raise exception using errcode = '23514', message = 'TRASH_PARENT_IN_TRASH';
    end if;
    -- 휴지통에 있는 동안 위 폴더가 더 깊은 곳으로 옮겨졌을 수 있으니 100단을 넘지 않는지 본다.
    with recursive up(id, lvl) as (
      select v_lf.parent_id, 1 where v_lf.parent_id is not null
      union all
      select f.parent_id, up.lvl + 1 from public.app_library_folders f join up on f.id = up.id
       where f.parent_id is not null and up.lvl < 101
    )
    select coalesce(pg_catalog.max(up.lvl), 0) into v_above from up;
    with recursive d(id, lvl) as (
      select v_lf.id, 1
      union all
      select f.id, d.lvl + 1 from public.app_library_folders f join d on f.parent_id = d.id
       where f.deleted_root_id = v_lf.id and d.lvl < 101
    )
    select pg_catalog.max(d.lvl) into v_height from d;
    if v_above + v_height > 100 then
      raise exception using errcode = '23514', message = 'LIB_FOLDER_DEPTH: folders are limited to 100 levels';
    end if;
    update public.app_library_folders f
       set deleted_at = null, deleted_root_id = null
     where f.deleted_root_id = v_lf.id
       and f.workspace_id = v_lf.workspace_id;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'library_folder', 'id', v_lf.id, 'restored', v_count);
  elsif p_kind = 'note' then
    -- 표시만 비운다. 연결·첨부·본문은 지운 적이 없으므로 그대로 돌아온다(updated_at도 바꾸지 않는다).
    select n.workspace_id into v_ws from public.app_notes n
     where n.id = p_id and n.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    update public.app_notes n set deleted_at = null where n.id = p_id and n.deleted_at is not null;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'note', 'id', p_id, 'restored', v_count);
  elsif p_kind = 'share_page' then
    -- 표시만 비우고 넣기 전 상태(초안·게시·보관)를 그대로 되돌린다. 게시 상태였으면 같은 링크가 다시 열린다. updated_at은 바꾸지 않는다.
    select g.workspace_id into v_ws from public.app_share_pages g
     where g.id = p_id and g.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    update public.app_share_pages g
       set status = g.deleted_status, deleted_at = null, deleted_status = null
     where g.id = p_id and g.deleted_at is not null;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'share_page', 'id', p_id, 'restored', v_count);
  elsif p_kind = 'org_record' then
    -- 조직 기록·메모·타임라인: 표시만 비운다(본문·연결·메모는 지운 적이 없으므로 그대로 돌아온다). 조직이 휴지통이면 조직부터 되돌리게 한다.
    -- 세 표 중 그 id가 휴지통에 있는 표 하나를 찾아 잠근다. 주인 확인은 그 기록이 달린 조직의 작업공간으로 한다.
    select 'update', o.workspace_id, o.deleted_at into v_tab, v_ws, v_odel
      from public.app_suborganization_updates u
      join public.app_suborganizations o on o.id = u.organization_id
     where u.id = p_id and u.deleted_at is not null
     for update of u;
    if not found then
      select 'memo', o.workspace_id, o.deleted_at into v_tab, v_ws, v_odel
        from public.app_suborganization_status_items s
        join public.app_suborganizations o on o.id = s.organization_id
       where s.id = p_id and s.deleted_at is not null
       for update of s;
    end if;
    if not found then
      select 'timeline', o.workspace_id, o.deleted_at into v_tab, v_ws, v_odel
        from public.app_suborganization_timeline t
        join public.app_suborganizations o on o.id = t.organization_id
       where t.id = p_id and t.deleted_at is not null
       for update of t;
    end if;
    if v_tab is null or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    if v_odel is not null then
      raise exception using errcode = '23514', message = 'TRASH_PARENT_IN_TRASH';
    end if;
    if v_tab = 'update' then
      update public.app_suborganization_updates u set deleted_at = null where u.id = p_id and u.deleted_at is not null;
    elsif v_tab = 'memo' then
      update public.app_suborganization_status_items s set deleted_at = null where s.id = p_id and s.deleted_at is not null;
    else
      update public.app_suborganization_timeline t set deleted_at = null where t.id = p_id and t.deleted_at is not null;
    end if;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'org_record', 'id', p_id, 'table', v_tab, 'restored', v_count);
  elsif p_kind = 'project_record' then
    -- 사업 기록 줄·진행 기록·진행상황: 표시만 비운다(본문·연결은 지운 적이 없으므로 그대로 돌아온다). 사업영역이 휴지통이면 사업영역부터 되돌리게 한다.
    -- 세 표 중 그 id가 휴지통에 있는 표 하나를 찾아 잠근다. 주인 확인은 그 기록이 달린 사업영역의 작업공간으로 한다.
    select 'record', s.workspace_id, s.deleted_at into v_tab, v_ws, v_odel
      from public.app_business_records b
      join public.app_spaces s on s.id = b.space_id and s.workspace_id = b.workspace_id
     where b.id = p_id and b.deleted_at is not null
     for update of b;
    if not found then
      select 'progress', s.workspace_id, s.deleted_at into v_tab, v_ws, v_odel
        from public.app_project_progress_updates u
        join public.app_spaces s on s.id = u.project_id
       where u.id = p_id and u.deleted_at is not null
       for update of u;
    end if;
    if not found then
      select 'workstream', s.workspace_id, s.deleted_at into v_tab, v_ws, v_odel
        from public.app_project_workstreams w
        join public.app_spaces s on s.id = w.project_id
       where w.id = p_id and w.deleted_at is not null
       for update of w;
    end if;
    if v_tab is null or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    if v_odel is not null then
      raise exception using errcode = '23514', message = 'TRASH_PARENT_IN_TRASH';
    end if;
    if v_tab = 'record' then
      update public.app_business_records b set deleted_at = null where b.id = p_id and b.deleted_at is not null;
    elsif v_tab = 'progress' then
      update public.app_project_progress_updates u set deleted_at = null where u.id = p_id and u.deleted_at is not null;
    else
      update public.app_project_workstreams w set deleted_at = null where w.id = p_id and w.deleted_at is not null;
    end if;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'project_record', 'id', p_id, 'table', v_tab, 'restored', v_count);
  end if;
  raise exception using errcode = '22023', message = 'TRASH_KIND_UNKNOWN';
end
$$;
revoke all on function public.app_trash_restore(text, uuid) from public, anon, service_role;
grant execute on function public.app_trash_restore(text, uuid) to authenticated;

-- 영구 삭제: 휴지통 행만 지운다. 기존 연결 해제 트리거(프로젝트)와 cascade·set null이 지금의 삭제와 똑같이 돈다.
create or replace function public.app_trash_purge(p_kind text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_root public.app_spaces%rowtype;
  v_lf public.app_library_folders%rowtype;
  v_ws uuid;
  v_count integer;
  v_above integer;
  v_height integer;
  v_pdel timestamptz;
  v_proot uuid;
  v_tab text;
  v_odel timestamptz;
begin
  if p_kind = 'project' then
    select * into v_root from public.app_spaces s
     where s.id = p_id and s.deleted_at is not null and s.deleted_root_id = s.id
     for update;
    if not found or not private.app_is_workspace_owner(v_root.workspace_id) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    delete from public.app_spaces s
     where s.id = v_root.id and s.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'project', 'id', v_root.id);
  elsif p_kind = 'organization' then
    select o.workspace_id into v_ws from public.app_suborganizations o
     where o.id = p_id and o.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    delete from public.app_suborganizations o where o.id = p_id and o.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'organization', 'id', p_id);
  elsif p_kind = 'report' then
    select m.workspace_id into v_ws from public.app_meetings m
     where m.id = p_id and m.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    delete from public.app_meetings m where m.id = p_id and m.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'report', 'id', p_id);
  elsif p_kind = 'library_folder' then
    -- 영구 삭제는 지금의 폴더 지우기와 같다: 이 폴더만 지우고 안의 폴더·자료는 한 단 위로 올린다(기존 lift 트리거).
    -- 함께 숨겨져 있던 하위 폴더는 올라가는 자리의 상태를 따른다(그 자리가 보이면 다시 보이고, 그 자리도 휴지통이면 그 묶음에 들어간다).
    select * into v_lf from public.app_library_folders f
     where f.id = p_id and f.deleted_at is not null and f.deleted_root_id = f.id
     for update;
    if not found or not private.app_is_workspace_owner(v_lf.workspace_id) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_library_folders_tree:' || v_lf.workspace_id::text, 0));
    select p.deleted_at, p.deleted_root_id into v_pdel, v_proot from public.app_library_folders p
     where p.id = v_lf.parent_id and p.deleted_at is not null;
    update public.app_library_folders f
       set deleted_at = v_pdel, deleted_root_id = v_proot
     where f.deleted_root_id = v_lf.id and f.id <> v_lf.id
       and f.workspace_id = v_lf.workspace_id;
    delete from public.app_library_folders f
     where f.id = v_lf.id and f.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'library_folder', 'id', v_lf.id);
  elsif p_kind = 'note' then
    -- 영구 삭제는 지금의 노트 지우기와 같다: 행을 지우면 연결 표의 cascade가 그 노트의 연결을 함께 지운다. Drive 파일은 건드리지 않는다.
    select n.workspace_id into v_ws from public.app_notes n
     where n.id = p_id and n.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    delete from public.app_notes n where n.id = p_id and n.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'note', 'id', p_id);
  elsif p_kind = 'share_page' then
    -- 영구 삭제: 휴지통 행만. 사진 기록이 남아 있으면 거절한다(비공개 버킷의 사진 파일이 주인 없이 남지 않게: 서버 함수 share-page-media가 파일·기록을 먼저 지운 뒤 이 함수를 부른다).
    -- 행을 지우면 링크·사진 기록은 외래키 cascade로 함께 지워진다.
    select g.workspace_id into v_ws from public.app_share_pages g
     where g.id = p_id and g.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    if exists (select 1 from public.app_share_page_media m where m.page_id = p_id) then
      raise exception using errcode = '23514', message = 'TRASH_SHARE_PAGE_FILES';
    end if;
    delete from public.app_share_pages g where g.id = p_id and g.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'share_page', 'id', p_id);
  elsif p_kind = 'org_record' then
    -- 영구 삭제: 휴지통 행만 지운다(지금의 조직 기록 지우기와 같다 — 이미 휴지통 행이라 삭제 가로채기 트리거가 통과시키고, 딸린 행은 외래키대로).
    -- 조직이 휴지통이어도 기록만 영구 삭제할 수 있다.
    -- 세 표 중 그 id가 휴지통에 있는 표 하나를 찾아 잠근다. 주인 확인은 그 기록이 달린 조직의 작업공간으로 한다.
    select 'update', o.workspace_id, o.deleted_at into v_tab, v_ws, v_odel
      from public.app_suborganization_updates u
      join public.app_suborganizations o on o.id = u.organization_id
     where u.id = p_id and u.deleted_at is not null
     for update of u;
    if not found then
      select 'memo', o.workspace_id, o.deleted_at into v_tab, v_ws, v_odel
        from public.app_suborganization_status_items s
        join public.app_suborganizations o on o.id = s.organization_id
       where s.id = p_id and s.deleted_at is not null
       for update of s;
    end if;
    if not found then
      select 'timeline', o.workspace_id, o.deleted_at into v_tab, v_ws, v_odel
        from public.app_suborganization_timeline t
        join public.app_suborganizations o on o.id = t.organization_id
       where t.id = p_id and t.deleted_at is not null
       for update of t;
    end if;
    if v_tab is null or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    if v_tab = 'update' then
      delete from public.app_suborganization_updates u where u.id = p_id and u.deleted_at is not null;
    elsif v_tab = 'memo' then
      delete from public.app_suborganization_status_items s where s.id = p_id and s.deleted_at is not null;
    else
      delete from public.app_suborganization_timeline t where t.id = p_id and t.deleted_at is not null;
    end if;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'org_record', 'id', p_id, 'table', v_tab);
  elsif p_kind = 'project_record' then
    -- 영구 삭제: 휴지통 행만 지운다(지금의 사업 기록 지우기와 같다 — 이미 휴지통 행이라 삭제 가로채기 트리거가 통과시키고, 딸린 행은 외래키대로).
    -- 사업영역이 휴지통이어도 기록만 영구 삭제할 수 있다.
    -- 세 표 중 그 id가 휴지통에 있는 표 하나를 찾아 잠근다. 주인 확인은 그 기록이 달린 사업영역의 작업공간으로 한다.
    select 'record', s.workspace_id, s.deleted_at into v_tab, v_ws, v_odel
      from public.app_business_records b
      join public.app_spaces s on s.id = b.space_id and s.workspace_id = b.workspace_id
     where b.id = p_id and b.deleted_at is not null
     for update of b;
    if not found then
      select 'progress', s.workspace_id, s.deleted_at into v_tab, v_ws, v_odel
        from public.app_project_progress_updates u
        join public.app_spaces s on s.id = u.project_id
       where u.id = p_id and u.deleted_at is not null
       for update of u;
    end if;
    if not found then
      select 'workstream', s.workspace_id, s.deleted_at into v_tab, v_ws, v_odel
        from public.app_project_workstreams w
        join public.app_spaces s on s.id = w.project_id
       where w.id = p_id and w.deleted_at is not null
       for update of w;
    end if;
    if v_tab is null or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    if v_tab = 'record' then
      delete from public.app_business_records b where b.id = p_id and b.deleted_at is not null;
    elsif v_tab = 'progress' then
      delete from public.app_project_progress_updates u where u.id = p_id and u.deleted_at is not null;
    else
      delete from public.app_project_workstreams w where w.id = p_id and w.deleted_at is not null;
    end if;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'project_record', 'id', p_id, 'table', v_tab);
  end if;
  raise exception using errcode = '22023', message = 'TRASH_KIND_UNKNOWN';
end
$$;
revoke all on function public.app_trash_purge(text, uuid) from public, anon, service_role;
grant execute on function public.app_trash_purge(text, uuid) to authenticated;

-- Claude 연결 되돌리기: 저장소 마지막 본문(20261208200000)에서 사업 기록 줄 '만들기' 되돌리기만 휴지통 길에 맞춘다(아래 business_record 줄).
create or replace function public.app_mcp_write_undo(p_log_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_log public.app_mcp_write_log%rowtype;
  v_vals jsonb;
  v_n integer := 0;
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  select l.* into v_log from public.app_mcp_write_log l
   where l.id = p_log_id and l.action <> 'read' and l.undone_at is null
   for update;
  if v_log.id is null or not private.app_is_workspace_owner(v_log.workspace_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  -- MCP-Claude쓰기 ③: 첨부 행은 글 되돌리기가 아니다(첨부 [삭제] 길 + app_mcp_attach_undone).
  if v_log.action = 'attach' then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  select b.vals into v_vals from public.app_mcp_write_before b where b.log_id = v_log.id;
  if v_log.action in ('edit', 'append') and v_vals is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;

  if v_log.kind in ('note', 'update') then
    if v_log.action = 'create' then
      -- 만든 노트·업데이트는 휴지통으로(트리거가 deleted_at만 채움).
      delete from public.app_notes n
       where n.id = v_log.target_id and n.workspace_id = v_log.workspace_id and n.updated_at = v_log.after_version;
      if exists (select 1 from public.app_notes n where n.id = v_log.target_id) then
        raise exception using errcode = '40001', message = 'CHANGED';
      end if;
      v_n := 1;
    elsif v_log.action = 'trash' then
      perform public.app_trash_restore('note', v_log.target_id);
      v_n := 1;
    else
      update public.app_notes n
         set title = case when n.kind = 'note' then v_vals ->> 'title' else n.title end,
             raw_text = v_vals ->> 'raw_text',
             doc = case when pg_catalog.jsonb_typeof(v_vals -> 'doc') = 'object' then v_vals -> 'doc' end,
             metadata = case when n.kind = 'note' then
               pg_catalog.jsonb_strip_nulls((n.metadata - 'folder_id' - 'folder')
                 || pg_catalog.jsonb_build_object('folder_id', v_vals -> 'folder_id', 'folder', v_vals -> 'folder'))
               || (n.metadata - 'folder_id' - 'folder')
               else n.metadata end,
             updated_at = pg_catalog.clock_timestamp()
       where n.id = v_log.target_id and n.workspace_id = v_log.workspace_id and n.updated_at = v_log.after_version;
      get diagnostics v_n = row_count;
    end if;
  elsif v_log.kind = 'work' then
    if v_vals -> 'raw_text' is null or pg_catalog.jsonb_typeof(v_vals -> 'raw_text') = 'null' then
      delete from public.app_notes n
       where n.id = v_log.target_id and n.workspace_id = v_log.workspace_id and n.kind = 'work' and n.updated_at = v_log.after_version;
    else
      update public.app_notes n set raw_text = v_vals ->> 'raw_text', updated_at = pg_catalog.clock_timestamp()
       where n.id = v_log.target_id and n.workspace_id = v_log.workspace_id and n.kind = 'work' and n.updated_at = v_log.after_version;
    end if;
    get diagnostics v_n = row_count;
  elsif v_log.kind = 'org_record' then
    if v_log.action = 'create' then
      -- TRASH-조직기록 ②(20261208200000): 만든 조직 기록은 휴지통으로(삭제 가로채기 트리거가 deleted_at만 채움 — 노트·업데이트와 같은 길).
      -- 가로챈 삭제는 0줄로 세어지므로, 지우기 전에 그 판의 기록이 보이는지 세고, 지운 뒤에도 보이면 바뀐 것으로 본다.
      select pg_catalog.count(*)::integer into v_n from public.app_suborganization_updates u
       where u.id = v_log.target_id and u.updated_at = v_log.after_version;
      delete from public.app_suborganization_updates u
       where u.id = v_log.target_id and u.updated_at = v_log.after_version;
      if exists (select 1 from public.app_suborganization_updates u where u.id = v_log.target_id) then
        raise exception using errcode = '40001', message = 'CHANGED';
      end if;
    else
      update public.app_suborganization_updates u
         set raw_text = v_vals ->> 'raw_text',
             doc = case when pg_catalog.jsonb_typeof(v_vals -> 'doc') = 'object' then v_vals -> 'doc' end,
             one_line = v_vals ->> 'one_line',
             updated_at = pg_catalog.clock_timestamp()
       where u.id = v_log.target_id and u.updated_at = v_log.after_version;
      get diagnostics v_n = row_count;
    end if;
  elsif v_log.kind = 'business_record' then
    if v_log.action = 'create' then
      -- TRASH-사업기록 ②(20261212003000): 만든 사업 기록 줄은 휴지통으로(삭제 가로채기 트리거가 deleted_at만 채움 — 조직 기록과 같은 길).
      -- 가로챈 삭제는 0줄로 세어지므로, 지우기 전에 그 판의 줄이 보이는지 세고, 지운 뒤에도 보이면 바뀐 것으로 본다.
      select pg_catalog.count(*)::integer into v_n from public.app_business_records r
       where r.id = v_log.target_id and r.workspace_id = v_log.workspace_id and r.updated_at = v_log.after_version;
      delete from public.app_business_records r
       where r.id = v_log.target_id and r.workspace_id = v_log.workspace_id and r.updated_at = v_log.after_version;
      if exists (select 1 from public.app_business_records r where r.id = v_log.target_id) then
        raise exception using errcode = '40001', message = 'CHANGED';
      end if;
    else
      update public.app_business_records r set body = v_vals ->> 'body'
       where r.id = v_log.target_id and r.workspace_id = v_log.workspace_id and r.updated_at = v_log.after_version;
      get diagnostics v_n = row_count;
    end if;
  end if;

  if v_n <> 1 then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  update public.app_mcp_write_log l set undone_at = pg_catalog.now() where l.id = v_log.id;
  return pg_catalog.jsonb_build_object('ok', true, 'kind', v_log.kind, 'id', v_log.target_id);
end
$$;
revoke all on function public.app_mcp_write_undo(uuid) from public, anon, service_role;
grant execute on function public.app_mcp_write_undo(uuid) to authenticated;
-- 적용 뒤 모양 확인(읽기만).
do $$
begin
  if (select count(*) from pg_trigger where tgrelid in (to_regclass('public.app_business_records'),
        to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
        and tgname like 'app_%_a_trash_before_delete' and tgenabled = 'O'
        and tgfoid = to_regprocedure('private.app_trash_project_record_before_delete()')) <> 3
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_business_records')
        and tgname = 'app_business_records_a_trash_dup_before_insert' and tgenabled = 'O'
        and tgfoid = to_regprocedure('private.app_trash_business_record_dup_before_insert()')) <> 1
     or (select count(*) from pg_proc where oid in (to_regprocedure('private.app_trash_project_record_before_delete()'),
        to_regprocedure('private.app_trash_business_record_dup_before_insert()')) and prosecdef
        and proconfig = array['search_path=""'] and proacl is not null and not pg_catalog.has_function_privilege('authenticated', oid, 'execute')
        and not pg_catalog.has_function_privilege('anon', oid, 'execute')) <> 2
     or (select count(*) from pg_proc where oid in (to_regprocedure('public.app_trash_list(text)'), to_regprocedure('public.app_trash_restore(text,uuid)'),
        to_regprocedure('public.app_trash_purge(text,uuid)')) and prosecdef and proconfig = array['search_path=""']
        and prosrc like '%project_record%' and prosrc like '%app_project_workstreams%' and prosrc like '%org_record%'
        and pg_catalog.has_function_privilege('authenticated', oid, 'execute') and not pg_catalog.has_function_privilege('anon', oid, 'execute')) <> 3
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_write_undo(uuid)') and not prosecdef
        and pg_catalog.has_function_privilege('authenticated', oid, 'execute') and not pg_catalog.has_function_privilege('anon', oid, 'execute')) <> 1
     or (select count(*) from pg_class where oid in (to_regclass('public.app_business_records_trash_idx'),
        to_regclass('public.app_project_progress_updates_trash_idx'), to_regclass('public.app_project_workstreams_trash_idx'))) <> 3 then
    raise exception 'PROJECT_RECORD_TRASH_DB_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212003000', 'project_record_trash_db', array['TRASH-사업기록 ②: delete-to-trash trigger on app_business_records/app_project_progress_updates/app_project_workstreams (definer, no grants), trashed same-source duplicate purge before insert on app_business_records (definer, owner only), trash indexes, app_trash_list/restore/purge kind project_record (owner via project workspace, project in trash blocks restore), app_mcp_write_undo business_record create goes to trash']);
commit;
