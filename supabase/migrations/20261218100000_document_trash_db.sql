begin;
-- TRASH-자료실자료 ②(요청 #3636 마지막, 설계 docs/design/library-document-trash.md 5절 ②): 자료실 자료를 다른 휴지통과 같은 공용 휴지통 길에 올린다.
-- 칸 deleted_at·숨김 정책 app_documents_trash_hidden은 ①(20261217150000)이 이미 만들었다. 휴지통 함수의 앞 판은 교섭 건(20261217160000)이다.
--  1) 삭제 가로채기 트리거 app_documents_a_trash_before_delete(함수 private.app_trash_document_before_delete, DEFINER, search_path 고정, 실행권 없음):
--     로그인한 사람의 요청(auth.uid() 있음)이 살아 있는 자료를 바로 지우면 실제로 지우지 않고 deleted_at만 채운다(다른 종류와 같은 이름·같은 틀).
--     그대로 지우는 것: 이미 휴지통인 행(영구 삭제), 다른 삭제에 딸려 지워지는 행(계정·작업공간 삭제 — 트리거 깊이 2 이상), 서버 키 요청(auth.uid() 없음).
--     서버 키를 통과시키는 까닭: 서버 키로 지우는 길은 document-actions의 영구 삭제와 회의 합치기 되돌리기(app_meeting_join_undo — 합치기가 만든 자료 행만 없애고
--     Drive 녹음은 남긴다)뿐이고, 뒤의 것을 휴지통으로 돌리면 30일 뒤 남겨야 할 녹음 원본까지 Drive 휴지통으로 간다. 앞 판 Edge가 아직 떠 있는 동안에도 동작이 어긋나지 않는다.
--     화면의 [삭제]는 서버 함수 document-actions가 주인을 확인한 뒤 deleted_at을 채운다(같은 PR).
--  2) 색인 app_documents_trash_idx(작업공간, deleted_at — 휴지통 행만). 목록·30일 비우기가 쓴다.
--  3) 휴지통 RPC 3개(app_trash_list/restore/purge)를 저장소 마지막 원문(20261217160000)에서 같은 서명·같은 권한으로 교체해 종류 'document'를 더한다. 앞 종류 동작은 그대로다.
--     주인 확인은 자료의 작업공간(private.app_is_workspace_owner). 영구 삭제는 Drive 파일이 달린 자료면 TRASH_DOCUMENT_FILES로 거절한다(Edge가 원본까지 처리).
-- 하지 않는 것: 30일 자동 비우기(Drive 원본을 다뤄야 해 SQL 예약이 아니라 서버 함수로, ④). 정책·칸·행·표 권한·anon·PUBLIC 권한 변경 없음.
-- 짝 파일: docs/20261218100000_document_trash_db.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_documents in share row exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261218100000')
     or not ((select count(*) from supabase_migrations.schema_migrations where version='20261217150000' and name='document_trash_cols')=1)
     or not ((select count(*) from supabase_migrations.schema_migrations where version='20261217160000' and name='bargaining_trash')=1)
     or not ((select count(*) from pg_attribute where attrelid=to_regclass('public.app_documents') and not attisdropped and attname in ('id','workspace_id','title','file_name','file_id','deleted_at'))=6)
     or not ((select count(*) from pg_policy where polrelid=to_regclass('public.app_documents'))=2 and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_documents') and polname='app_documents_trash_hidden' and not polpermissive) and exists(select 1 from pg_class where oid=to_regclass('public.app_documents') and relrowsecurity and not relforcerowsecurity))
     or to_regprocedure('private.app_trash_document_before_delete()') is not null
     or to_regclass('public.app_documents_trash_idx') is not null
     -- 다른 삭제 트리거가 없어야 한다(가로채기가 실제 삭제를 건너뛰므로 순서가 섞이지 않게).
     or not (not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_documents') and not tgisinternal and (tgtype & 8)<>0))
     or to_regprocedure('private.app_is_workspace_owner(uuid)') is null
     or to_regprocedure('auth.uid()') is null
     -- 교체하는 함수 3개가 저장소의 마지막 원문 그대로여야 한다.
     or (select count(*) from pg_proc where (oid=to_regprocedure('public.app_trash_list(text)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='ab96bf288ed7993741b22e72583dfe83') or (oid=to_regprocedure('public.app_trash_restore(text,uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='7371365d01784e5f7f83cb8a99e4d077') or (oid=to_regprocedure('public.app_trash_purge(text,uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='fcf96c24dfd6b48cba5e412f47cd4ac8')) <> 3 then
    raise exception 'DOCUMENT_TRASH_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

create index app_documents_trash_idx on public.app_documents (workspace_id, deleted_at) where deleted_at is not null;

create function private.app_trash_document_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is not null or pg_catalog.pg_trigger_depth() > 1 or (select auth.uid()) is null then
    return old;
  end if;
  update public.app_documents set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
  return null;
end
$$;
revoke all on function private.app_trash_document_before_delete() from public, anon, authenticated, service_role;

create trigger app_documents_a_trash_before_delete
before delete on public.app_documents
for each row execute function private.app_trash_document_before_delete();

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
  elsif p_kind = 'repeat_track' then
    -- 꾸준히 항목(app_repeat_tracks, 20261213030000): 이름·모양·지운 날 + 함께 숨은 '했음' 날 수(child_count, 영구 삭제 확인 글에 씀).
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'repeat_track',
               'id', t.id,
               'workspace_id', t.workspace_id,
               'name', t.name,
               'shape', t.shape,
               'deleted_at', t.deleted_at,
               'child_count', (select pg_catalog.count(*) from public.app_repeat_checks c where c.track_id = t.id))
             order by t.deleted_at desc, t.id)
      from public.app_repeat_tracks t
      where t.deleted_at is not null
        and private.app_is_workspace_owner(t.workspace_id)
    ), '[]'::jsonb);
  elsif p_kind = 'reading' then
    -- 저장한 글(app_reading_items, 20261213100000): 휴지통 행 전부. 제목·매체·주소만 준다(본문 사본은 주지 않음, 소유자 본인에게만).
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'reading',
               'id', r.id,
               'workspace_id', r.workspace_id,
               'title', coalesce(r.title, ''),
               'site', coalesce(r.site, ''),
               'url', r.url,
               'saved_at', r.saved_at,
               'deleted_at', r.deleted_at)
             order by r.deleted_at desc, r.id)
      from public.app_reading_items r
      where r.deleted_at is not null
        and private.app_is_workspace_owner(r.workspace_id)
    ), '[]'::jsonb);
  elsif p_kind = 'bargaining_case' then
    -- 교섭 건(app_bargaining_cases, 20261217160000): 교섭 기능이 켜진 작업공간의 주인만. 건 이름·연도·구분과 지운 시각만 준다(요구·결과 요약 글은 주지 않음).
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'bargaining_case',
               'id', b.id,
               'workspace_id', b.workspace_id,
               'title', b.title,
               'year', b.year,
               'case_kind', b.kind,
               'deleted_at', b.deleted_at)
             order by b.deleted_at desc, b.id)
      from public.app_bargaining_cases b
      where b.deleted_at is not null
        and private.app_is_workspace_owner(b.workspace_id)
        and private.app_workspace_has_feature(b.workspace_id, 'bargaining')
    ), '[]'::jsonb);
  elsif p_kind = 'document' then
    -- 자료실 자료(app_documents, 20261218100000): 휴지통 행 전부. 제목·파일 이름·파일이 있는지·지운 시각만 준다(본문 글자·설명·Drive 주소는 주지 않음, 소유자 본인에게만).
    return coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', 'document',
               'id', d.id,
               'workspace_id', d.workspace_id,
               'title', coalesce(d.title, ''),
               'file_name', coalesce(d.file_name, ''),
               'has_file', d.file_id is not null,
               'deleted_at', d.deleted_at)
             order by d.deleted_at desc, d.id)
      from public.app_documents d
      where d.deleted_at is not null
        and private.app_is_workspace_owner(d.workspace_id)
    ), '[]'::jsonb);
  end if;
  raise exception using errcode = '22023', message = 'TRASH_KIND_UNKNOWN';
end
$$;
revoke all on function public.app_trash_list(text) from public, anon, service_role;
grant execute on function public.app_trash_list(text) to authenticated;

-- 되돌리기: 표시만 비운다.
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
  elsif p_kind = 'repeat_track' then
    -- 꾸준히 항목: 표시만 비운다. 딸린 '했음'·기록 줄은 지운 적이 없으므로 함께 돌아온다(기록 줄 하나하나에 따로 찍힌 휴지통 표시는 그대로).
    select t.workspace_id into v_ws from public.app_repeat_tracks t
     where t.id = p_id and t.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    update public.app_repeat_tracks t set deleted_at = null where t.id = p_id and t.deleted_at is not null;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'repeat_track', 'id', p_id, 'restored', v_count);
  elsif p_kind = 'reading' then
    -- 저장한 글: 표시만 비운다(제목·원문 사본·밑줄·메모 연결은 지운 적이 없으므로 그대로 돌아온다). 들어 있던 폴더가 그사이 지워졌으면 '폴더 없음'으로 돌아온다.
    select r.workspace_id into v_ws from public.app_reading_items r
     where r.id = p_id and r.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    update public.app_reading_items r set deleted_at = null where r.id = p_id and r.deleted_at is not null;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'reading', 'id', p_id, 'restored', v_count);
  elsif p_kind = 'bargaining_case' then
    -- 교섭 건: 표시만 비운다(위임장·표결·연결 자료는 지운 적이 없으므로 그대로 돌아온다).
    select b.workspace_id into v_ws from public.app_bargaining_cases b
     where b.id = p_id and b.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) or not private.app_workspace_has_feature(v_ws, 'bargaining') then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    update public.app_bargaining_cases b set deleted_at = null, updated_at = pg_catalog.now() where b.id = p_id and b.deleted_at is not null;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'bargaining_case', 'id', p_id, 'restored', v_count);
  elsif p_kind = 'document' then
    -- 자료실 자료: 표시만 비운다(제목·분류·폴더 칸·연결·브리핑은 지운 적이 없고 Drive 원본도 건드린 적이 없어 그대로 돌아온다).
    select d.workspace_id into v_ws from public.app_documents d
     where d.id = p_id and d.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    update public.app_documents d set deleted_at = null where d.id = p_id and d.deleted_at is not null;
    get diagnostics v_count = row_count;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'document', 'id', p_id, 'restored', v_count);
  end if;
  raise exception using errcode = '22023', message = 'TRASH_KIND_UNKNOWN';
end
$$;
revoke all on function public.app_trash_restore(text, uuid) from public, anon, service_role;
grant execute on function public.app_trash_restore(text, uuid) to authenticated;

-- 영구 삭제: 휴지통 행만 지운다.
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
  elsif p_kind = 'repeat_track' then
    -- 꾸준히 항목 영구 삭제: 휴지통 행만. 딸린 '했음'·기록 줄은 외래키 cascade로 함께 지워진다.
    select t.workspace_id into v_ws from public.app_repeat_tracks t
     where t.id = p_id and t.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    delete from public.app_repeat_tracks t where t.id = p_id and t.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'repeat_track', 'id', p_id);
  elsif p_kind = 'reading' then
    -- 저장한 글 영구 삭제: 휴지통 행만 지운다(지금의 저장한 글 지우기와 같다 — 이미 휴지통 행이라 삭제 가로채기 트리거가 통과시킨다). 밑줄·메모는 지금처럼 남는다.
    select r.workspace_id into v_ws from public.app_reading_items r
     where r.id = p_id and r.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    delete from public.app_reading_items r where r.id = p_id and r.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'reading', 'id', p_id);
  elsif p_kind = 'bargaining_case' then
    -- 교섭 건 영구 삭제: 휴지통 행만 지운다. 위임장·표결·자료 연결 줄은 외래키 cascade로 함께 지고, 자료실 자료 자체는 건드리지 않는다.
    select b.workspace_id into v_ws from public.app_bargaining_cases b
     where b.id = p_id and b.deleted_at is not null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) or not private.app_workspace_has_feature(v_ws, 'bargaining') then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    delete from public.app_bargaining_cases b where b.id = p_id and b.deleted_at is not null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'bargaining_case', 'id', p_id);
  elsif p_kind = 'document' then
    -- 자료실 자료 영구 삭제: 휴지통 행만. 연결된 Drive 파일이 있으면 거절한다(공유 페이지 사진과 같은 까닭 — 서버 함수 document-actions 'purge'가
    -- 원본을 Drive 휴지통으로 보낸 뒤 행을 지운다). 파일이 없는 자료만 여기서 지운다.
    if exists (select 1 from public.app_documents d where d.id = p_id and d.deleted_at is not null and d.file_id is not null
               and private.app_is_workspace_owner(d.workspace_id)) then
      raise exception using errcode = '23514', message = 'TRASH_DOCUMENT_FILES';
    end if;
    select d.workspace_id into v_ws from public.app_documents d
     where d.id = p_id and d.deleted_at is not null and d.file_id is null
     for update;
    if not found or not private.app_is_workspace_owner(v_ws) then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    delete from public.app_documents d where d.id = p_id and d.deleted_at is not null and d.file_id is null;
    get diagnostics v_count = row_count;
    if v_count <> 1 then
      raise exception using errcode = 'P0002', message = 'TRASH_NOT_FOUND';
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'kind', 'document', 'id', p_id);
  end if;
  raise exception using errcode = '22023', message = 'TRASH_KIND_UNKNOWN';
end
$$;
revoke all on function public.app_trash_purge(text, uuid) from public, anon, service_role;
grant execute on function public.app_trash_purge(text, uuid) to authenticated;

-- 적용 뒤 모양 확인(읽기만).
do $$
begin
  if (select count(*) from pg_proc where (oid=to_regprocedure('public.app_trash_list(text)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='94017055beec012a65080d0960b4e8bd') or (oid=to_regprocedure('public.app_trash_restore(text,uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='60c03acb59cf07aedf7757681c028cf6') or (oid=to_regprocedure('public.app_trash_purge(text,uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='662061222d11bad54dc680ab30cf18fc')) <> 3
     or not ((select count(*) from pg_proc where oid in (to_regprocedure('public.app_trash_list(text)'),to_regprocedure('public.app_trash_restore(text,uuid)'),to_regprocedure('public.app_trash_purge(text,uuid)')) and prosrc like '%''document''%' and prosrc like '%''bargaining_case''%' and prosrc like '%''reading''%' and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=3)
     or not (exists(select 1 from pg_trigger g where g.tgrelid=to_regclass('public.app_documents') and g.tgname='app_documents_a_trash_before_delete' and g.tgenabled='O' and g.tgtype=11 and g.tgfoid=to_regprocedure('private.app_trash_document_before_delete()')) and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_trash_document_before_delete()') and prosecdef and proconfig=array['search_path=""']))
     or not (not has_function_privilege('anon','private.app_trash_document_before_delete()','execute') and not has_function_privilege('authenticated','private.app_trash_document_before_delete()','execute') and not has_function_privilege('service_role','private.app_trash_document_before_delete()','execute'))
     or not (exists(select 1 from pg_index where indexrelid=to_regclass('public.app_documents_trash_idx') and indrelid=to_regclass('public.app_documents') and indisvalid and pg_get_expr(indpred,indrelid)='(deleted_at IS NOT NULL)'))
     or not ((select count(*) from pg_policy where polrelid=to_regclass('public.app_documents'))=2 and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_documents') and polname='app_documents_trash_hidden' and not polpermissive) and exists(select 1 from pg_class where oid=to_regclass('public.app_documents') and relrowsecurity and not relforcerowsecurity)) then
    raise exception 'DOCUMENT_TRASH_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261218100000', 'document_trash_db', array['TRASH-자료실자료 ② (issue 3636): before-delete intercept on app_documents for signed-in deletes of live rows (marks deleted_at; trashed rows, cascades and server-key deletes pass), partial index on trashed rows, app_trash_list/restore/purge replaced from 20261217160000 with the same signatures and grants adding kind document (owner only; title, file name, has_file, deleted_at; restore clears the mark; purge refuses rows with a Drive file); no policy, column, permission or row change']);
commit;
