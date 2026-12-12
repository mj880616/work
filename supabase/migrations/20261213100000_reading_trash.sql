begin;
-- TRASH-저장한글(이슈 #3636 4단계): 저장한 글(직접 넣은 글)의 [삭제]를 휴지통으로 보낸다. 틀은 조직 기록·사업 기록 휴지통(20261208100000·20261208200000,
-- 20261210300000·20261212003000)과 같고, 표 하나라 칸·숨김 정책·가로채기를 한 파일에 둔다. 앞 단계(칸 먼저 + 읽는 길 거르기 배포)를 따로 두지 않는 까닭:
-- 이 표는 service_role 표 권한이 없어 서버 키로 읽는 Edge가 없고(news-feed는 이 표를 건드리지 않음), 읽는 DB 함수 가운데 내용을 내보내는 것은
-- INVOKER 찾기(app_search_records) 하나라 아래 2)의 숨김 정책이 같은 순간부터 거른다. DEFINER로 읽는 함수 5개는 아래 사전 확인 목록에 있고 내용을 내보내지 않는다
-- (보관 켜기·끄기 app_reading_keep·폰 공유 보관 app_news_user_save — 돌려주는 것은 줄 id·저장 시각뿐, 공용 기사 정리 app_news_prune·app_outside_prune·app_news_trim_bodies — 기사 남기기 판단만).
--  1) 칸 deleted_at(휴지통에 넣은 시각, null 허용·기본값 없음 — 표를 다시 쓰지 않는 칸 추가)과 색인 app_reading_items_trash_idx(작업공간, deleted_at — 휴지통 행만).
--  2) 숨김 정책 app_reading_items_trash_hidden(restrictive, 대상 PUBLIC = 모든 역할, using/with check 모두 deleted_at is null). 기존 허용 정책은 그대로, 좁히기만 한다.
--     화면(owner RLS REST)·INVOKER 함수에서 휴지통 행이 보이지 않고, 표시 칸을 직접 채우거나 휴지통 행을 고칠 수 없다(칸 단위 넣기·고치기 권한에도 이 칸은 없다).
--  3) 삭제 가로채기 트리거 app_reading_items_a_trash_before_delete(함수 private.app_trash_reading_before_delete, DEFINER, search_path 고정, 실행권 없음):
--     원래 글을 가리키지 않는 줄(직접 넣은 글 — news_article_id·outside_article_id 모두 비어 있음)의 DELETE는 실제로 지우지 않고 deleted_at만 채운다.
--     읽을 거리에서 보관한 글(원래 글을 가리키는 줄)은 지금처럼 지운다 — 그 [삭제]는 읽을 거리 보관 끄기(app_reading_keep, 5초 되돌리기)이고 공용 글은 읽을 거리에 남는다.
--     이미 휴지통인 행의 DELETE(영구 삭제)와 다른 삭제에 딸려 지워지는 행(작업공간 삭제 cascade, 트리거 깊이 2 이상)도 지금처럼 지운다.
--  4) 같은 주소 다시 넣기: 이 표에는 고유 제약 app_reading_items_url_unique(작업공간·주소)가 있어, 휴지통에 든 글과 같은 주소를 다시 저장하면 제약이 막고
--     화면은 '이미 저장됨'으로 보아 아무 줄도 보이지 않게 된다(휴지통 줄은 숨어 있으므로). 그래서
--     a) 넣기 전 트리거 app_reading_items_a_trash_dup_before_insert(함수 private.app_trash_reading_dup_before_insert, DEFINER, 실행권 없음): 넣는 사람이 그 작업공간
--        주인일 때만, 같은 작업공간·같은 주소의 '휴지통에 든' 줄을 먼저 영구 삭제한다(휴지통 행만 — 살아 있는 줄·남의 작업공간은 건드리지 않음). 사업 기록과 같은 방식.
--     b) 고치기 전 트리거 app_reading_items_a_trash_relink_before_update(함수 private.app_trash_reading_relink_before_update, DEFINER, 실행권 없음): 읽을 거리에서
--        같은 주소의 글을 보관하면 서버(private.app_reading_keep_row, 소유자 권한)가 넣지 않고 같은 주소 줄에 원래 글 연결만 채운다. 그 줄이 휴지통에 있으면
--        연결이 채워지는 그 고치기에서 휴지통 표시를 비운다(다시 저장 = 되살리기, 본문·밑줄 그대로). 다른 고치기는 건드리지 않는다.
--     고유 제약 자체는 바꾸지 않는다.
--  5) 휴지통 RPC 3개(app_trash_list/restore/purge)를 저장소 마지막 원문(20261213030000 — 꾸준히 휴지통 'repeat_track'까지 든 운영 판)에서 같은 서명으로 교체해 종류 'reading'을 더한다.
--     앞 종류 동작은 그대로다(꾸준히 'repeat_track' 포함, 원문 그대로 두고 분기 하나만 더함). 주인 확인은 그 줄의 작업공간(private.app_is_workspace_owner)으로 한다.
--     목록은 제목·매체·주소·저장 시각만(본문 사본 없음). 되살리기는 표시만 비운다. 영구 삭제는 휴지통 행만, 사람이 휴지통에서 누를 때만.
--  6) 30일 자동 비우기(private.app_trash_auto_purge, 마지막 원문 20261213030000 — 꾸준히 묶음 포함)를 같은 서명·같은 권한(실행권 없음)으로 교체해 저장한 글 묶음을 더한다(예약은 그대로).
-- 새 표 권한·anon·PUBLIC 권한 없음. 기존 정책·칸·행은 바꾸지 않는다(적용 때 휴지통 행 0개 — 칸이 이번에 생긴다).
-- 짝 파일: docs/20261213100000_reading_trash.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
-- 확인과 바꾸기 사이에 다른 저장이 끼어들지 않게 쓰기만 잠근다(읽기는 그대로).
lock table public.app_reading_items in share row exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213100000')
     -- 30일 자동 비우기가 적용돼 있어야 한다(아래 6에서 그 함수를 교체).
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261212100000' and name = 'trash_auto_purge') <> 1
     -- 꾸준히 휴지통이 적용돼 있어야 한다(아래 5·6의 함수 4개는 그 판 위에 저장한 글 분기를 더한 것).
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261213030000' and name = 'repeat_track_trash') <> 1
     or to_regclass('public.app_reading_items') is null
     -- 칸·정책·트리거·함수·색인이 아직 없어야 한다.
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_reading_items') and attname = 'deleted_at' and not attisdropped)
     or exists (select 1 from pg_policy where polrelid = to_regclass('public.app_reading_items') and polname = 'app_reading_items_trash_hidden')
     or to_regprocedure('private.app_trash_reading_before_delete()') is not null
     or to_regprocedure('private.app_trash_reading_dup_before_insert()') is not null
     or to_regprocedure('private.app_trash_reading_relink_before_update()') is not null
     or to_regclass('public.app_reading_items_trash_idx') is not null
     -- 이 표에 사용자 트리거가 하나도 없어야 한다(가로채기가 맨 앞에서 실제 삭제를 건너뛰므로 다른 삭제·넣기·고치기 트리거와 순서가 섞이지 않게).
     or exists (select 1 from pg_trigger where tgrelid = to_regclass('public.app_reading_items') and not tgisinternal)
     -- 쓰는 칸이 있어야 한다(목록·주인 확인·같은 주소 찾기·원래 글 연결).
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_reading_items') and not attisdropped
         and attname in ('id', 'workspace_id', 'url', 'title', 'site', 'saved_at', 'news_article_id', 'outside_article_id')) <> 8
     or to_regclass('public.app_reading_items_url_unique') is null
     -- RLS 켜짐·force 꺼짐, 주인 허용 정책 하나뿐(authenticated 대상). anon·PUBLIC 대상 정책과 anon·PUBLIC·service_role 표 권한이 없어야 한다.
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_reading_items') and relrowsecurity and not relforcerowsecurity)
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_reading_items')) <> 1
     or not exists (select 1 from pg_policy where polrelid = to_regclass('public.app_reading_items') and polname = 'reading_items_owner_all'
         and polpermissive and polroles = array['authenticated'::regrole::oid])
     or exists (select 1 from pg_class where oid = to_regclass('public.app_reading_items') and coalesce(relacl::text ~ '(^|[{,])(anon|service_role)?=', false))
     -- 이 표를 읽는 SECURITY DEFINER 함수는 내용을 내보내지 않는 알려진 다섯뿐이어야 하고, 보기(view)는 없어야 한다.
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('public', 'private') and p.prosecdef
           and p.prosrc ~ 'app_reading_items([^a-z0-9_]|$)'
           and p.oid not in (coalesce(to_regprocedure('public.app_reading_keep(uuid,text,uuid,boolean,timestamptz)')::oid, 0::oid),
             coalesce(to_regprocedure('public.app_news_user_save(uuid,text,text,jsonb)')::oid, 0::oid),
             coalesce(to_regprocedure('public.app_news_prune(timestamptz,integer)')::oid, 0::oid),
             coalesce(to_regprocedure('public.app_outside_prune(timestamptz,integer)')::oid, 0::oid),
             coalesce(to_regprocedure('public.app_news_trim_bodies(timestamptz,integer)')::oid, 0::oid)))
     or exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname in ('public', 'private') and c.relkind in ('v', 'm')
           and pg_get_viewdef(c.oid) ~ 'app_reading_items([^a-z0-9_]|$)')
     -- 교체하는 함수 4개가 저장소의 마지막 원문(휴지통 3개·자동 비우기 모두 20261213030000) 그대로여야 한다(본문 해시·권한 모양).
     -- 다르면 운영에 저장소 밖 변경이 있는 것이라 멈춘다.
     or to_regprocedure('private.app_is_workspace_owner(uuid)') is null
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_trash_list(text)') and prosecdef
         and proconfig = array['search_path=""'] and pg_catalog.md5(prosrc) = '4bc88ce615d1a552c0fdd096c4bb2516') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_trash_restore(text,uuid)') and prosecdef
         and proconfig = array['search_path=""'] and pg_catalog.md5(prosrc) = '51552053453569e94cddd8349878faf9') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_trash_purge(text,uuid)') and prosecdef
         and proconfig = array['search_path=""'] and pg_catalog.md5(prosrc) = '5a2fcc0f33281054eb40ef723de7a033') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_trash_auto_purge()') and prosecdef
         and proconfig = array['search_path=""'] and pg_catalog.md5(prosrc) = '744016595fa89b14097abe27585a9875') <> 1
     -- 적용하는 역할이 이 표의 소유자이거나 RLS를 건너뛴다(트리거·RPC의 소유자가 된다).
     or not exists (select 1 from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_reading_items')) then
    raise exception 'READING_TRASH_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

alter table public.app_reading_items add column deleted_at timestamptz;
create index app_reading_items_trash_idx on public.app_reading_items (workspace_id, deleted_at) where deleted_at is not null;

-- 화면·INVOKER 함수(모든 역할)에서 휴지통 행을 숨기고, 표시 칸을 직접 채우지 못하게 한다. 좁히기만 하는 restrictive 정책이다.
create policy app_reading_items_trash_hidden on public.app_reading_items as restrictive for all to public
  using (deleted_at is null) with check (deleted_at is null);

-- 삭제 가로채기(위 3): 원래 글을 가리키지 않는 줄만 표시하고 실제 삭제를 건너뛴다. 영구 삭제(이미 휴지통 행)·딸린 cascade 삭제·보관 끄기는 지금처럼 지운다.
create function private.app_trash_reading_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is not null or pg_catalog.pg_trigger_depth() > 1
     or old.news_article_id is not null or old.outside_article_id is not null then
    return old;
  end if;
  update public.app_reading_items set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
  return null;
end
$$;
revoke all on function private.app_trash_reading_before_delete() from public, anon, authenticated, service_role;

create trigger app_reading_items_a_trash_before_delete
before delete on public.app_reading_items
for each row execute function private.app_trash_reading_before_delete();

-- 같은 주소 다시 넣기(위 4-a): 넣는 사람이 그 작업공간 주인일 때만, 같은 작업공간·같은 주소의 휴지통 줄을 먼저 영구 삭제한다.
-- 휴지통 행이라 삭제 가로채기가 통과시킨다. 살아 있는 줄·다른 작업공간 줄은 건드리지 않는다. 넣기 자체는 그대로 소유자 정책·칸 권한·고유 제약을 지난다.
create function private.app_trash_reading_dup_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.url is not null and private.app_is_workspace_owner(new.workspace_id) then
    delete from public.app_reading_items r
     where r.workspace_id = new.workspace_id and r.url = new.url and r.deleted_at is not null;
  end if;
  return new;
end
$$;
revoke all on function private.app_trash_reading_dup_before_insert() from public, anon, authenticated, service_role;

create trigger app_reading_items_a_trash_dup_before_insert
before insert on public.app_reading_items
for each row execute function private.app_trash_reading_dup_before_insert();

-- 같은 주소 글 다시 보관(위 4-b): 휴지통 줄에 원래 글 연결이 새로 채워지는 고치기에서만 휴지통 표시를 비운다.
-- 화면(authenticated)은 휴지통 행을 고칠 수 없으므로(숨김 정책) 이 길은 소유자 권한 서버 함수의 보관 연결뿐이다.
create function private.app_trash_reading_relink_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is not null and new.deleted_at is not null
     and old.news_article_id is null and old.outside_article_id is null
     and (new.news_article_id is not null or new.outside_article_id is not null) then
    new.deleted_at := null;
  end if;
  return new;
end
$$;
revoke all on function private.app_trash_reading_relink_before_update() from public, anon, authenticated, service_role;

create trigger app_reading_items_a_trash_relink_before_update
before update on public.app_reading_items
for each row execute function private.app_trash_reading_relink_before_update();

-- 휴지통 목록: 종류별로 소유한 작업공간만. 'project'·'library_folder'는 묶음의 맨 위 행만, 나머지는 휴지통 행 전부.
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
  end if;
  raise exception using errcode = '22023', message = 'TRASH_KIND_UNKNOWN';
end
$$;
revoke all on function public.app_trash_purge(text, uuid) from public, anon, service_role;
grant execute on function public.app_trash_purge(text, uuid) to authenticated;
-- 30일 자동 비우기(위 6): 저장소 마지막 원문(20261213030000, 꾸준히 묶음 포함)에 저장한 글 묶음을 더한다. 예약 전용(실행권 없음), 예약은 그대로.
create or replace function private.app_trash_auto_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cut timestamptz := pg_catalog.now() - interval '30 days';
  v_total integer := 0;
  v_n integer;
  r record;
  c record;
begin
  -- 사업영역: 묶음 뿌리만. 하위는 외래키 cascade로 함께(트리거 깊이 2 — 가로채기 통과). 연결 해제 트리거는 지금의 영구 삭제와 같이 돈다.
  for r in select s.id from public.app_spaces s
            where s.deleted_at is not null and s.deleted_at < v_cut and s.deleted_root_id = s.id
            order by s.deleted_at, s.id limit 500 loop
    delete from public.app_spaces s where s.id = r.id and s.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 담당조직.
  for r in select o.id from public.app_suborganizations o
            where o.deleted_at is not null and o.deleted_at < v_cut
            order by o.deleted_at, o.id limit 500 loop
    delete from public.app_suborganizations o where o.id = r.id and o.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 사업 보고.
  for r in select m.id from public.app_meetings m
            where m.deleted_at is not null and m.deleted_at < v_cut
            order by m.deleted_at, m.id limit 500 loop
    delete from public.app_meetings m where m.id = r.id and m.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 업무 자료 폴더: 묶음 뿌리만 고른다. 같은 묶음의 하위 폴더를 깊은 것부터 하나씩 지운 뒤(한 번에 한 폴더 — lift가 같은 트리를 고친다) 뿌리를 지운다.
  -- 폴더 옮기기·휴지통 넣기와 겹치지 않게 그 작업공간의 폴더 잠금을 먼저 잡는다(app_trash_purge와 같은 잠금).
  for r in select f.id, f.workspace_id from public.app_library_folders f
            where f.deleted_at is not null and f.deleted_at < v_cut and f.deleted_root_id = f.id
            order by f.deleted_at, f.id limit 500 loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_library_folders_tree:' || r.workspace_id::text, 0));
    for c in
      with recursive tree(id, lvl, path) as (
        select r.id, 0, array[r.id]
        union all
        select f.id, t.lvl + 1, t.path || f.id
        from public.app_library_folders f join tree t on f.parent_id = t.id
        where f.deleted_root_id = r.id and f.deleted_at is not null and f.id <> all (t.path) and t.lvl < 101
      )
      select tree.id from tree where tree.id <> r.id order by tree.lvl desc, tree.id loop
      delete from public.app_library_folders f where f.id = c.id and f.deleted_at is not null and f.deleted_root_id = r.id;
    end loop;
    delete from public.app_library_folders f where f.id = r.id and f.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 노트·잊지 말기(휴지통 행은 basket·note 종류뿐). 연결 표는 cascade로 함께. Drive 파일은 건드리지 않는다.
  for r in select n.id from public.app_notes n
            where n.deleted_at is not null and n.deleted_at < v_cut
            order by n.deleted_at, n.id limit 500 loop
    delete from public.app_notes n where n.id = r.id and n.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 공유 페이지: 사진 기록이 남은 것은 건너뛴다(파일은 서버 함수가 먼저 지워야 한다). 링크·사진 기록은 cascade.
  for r in select g.id from public.app_share_pages g
            where g.deleted_at is not null and g.deleted_at < v_cut
              and not exists (select 1 from public.app_share_page_media m where m.page_id = g.id)
            order by g.deleted_at, g.id limit 500 loop
    delete from public.app_share_pages g where g.id = r.id and g.deleted_at is not null
      and not exists (select 1 from public.app_share_page_media m where m.page_id = g.id);
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 조직 기록 세 표(종류 org_record). 조직이 휴지통이어도 기록은 자기 날짜로 본다(조직이 지워지면 cascade로 함께).
  for r in select u.id from public.app_suborganization_updates u
            where u.deleted_at is not null and u.deleted_at < v_cut
            order by u.deleted_at, u.id limit 500 loop
    delete from public.app_suborganization_updates u where u.id = r.id and u.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  for r in select s.id from public.app_suborganization_status_items s
            where s.deleted_at is not null and s.deleted_at < v_cut
            order by s.deleted_at, s.id limit 500 loop
    delete from public.app_suborganization_status_items s where s.id = r.id and s.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  for r in select t.id from public.app_suborganization_timeline t
            where t.deleted_at is not null and t.deleted_at < v_cut
            order by t.deleted_at, t.id limit 500 loop
    delete from public.app_suborganization_timeline t where t.id = r.id and t.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 사업 기록 세 표(종류 project_record: 사업 기록 줄·진행 기록·진행상황). 사업영역이 휴지통이어도 기록은 자기 날짜로 본다(사업영역이 지워지면 cascade로 함께).
  -- 진행상황을 지우면 거기 달린 진행 기록의 연결 칸은 외래키대로 비워진다(사람이 [영구 삭제]를 누를 때와 같음).
  for r in select b.id from public.app_business_records b
            where b.deleted_at is not null and b.deleted_at < v_cut
            order by b.deleted_at, b.id limit 500 loop
    delete from public.app_business_records b where b.id = r.id and b.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  for r in select u.id from public.app_project_progress_updates u
            where u.deleted_at is not null and u.deleted_at < v_cut
            order by u.deleted_at, u.id limit 500 loop
    delete from public.app_project_progress_updates u where u.id = r.id and u.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  for r in select w.id from public.app_project_workstreams w
            where w.deleted_at is not null and w.deleted_at < v_cut
            order by w.deleted_at, w.id limit 500 loop
    delete from public.app_project_workstreams w where w.id = r.id and w.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 꾸준히 항목(종류 repeat_track, 20261213030000). 딸린 '했음'·기록 줄은 외래키 cascade로 함께.
  for r in select t.id from public.app_repeat_tracks t
            where t.deleted_at is not null and t.deleted_at < v_cut
            order by t.deleted_at, t.id limit 500 loop
    delete from public.app_repeat_tracks t where t.id = r.id and t.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 저장한 글(종류 reading, 20261213100000). 밑줄·메모는 지금의 저장한 글 지우기처럼 남는다.
  for r in select i.id from public.app_reading_items i
            where i.deleted_at is not null and i.deleted_at < v_cut
            order by i.deleted_at, i.id limit 500 loop
    delete from public.app_reading_items i where i.id = r.id and i.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  return v_total;
end
$$;
revoke all on function private.app_trash_auto_purge() from public, anon, authenticated, service_role;

-- 적용 뒤 모양 확인(읽기만).
do $$
begin
  if (select count(*) from pg_attribute where attrelid = to_regclass('public.app_reading_items')
        and attname = 'deleted_at' and atttypid = 'timestamptz'::regtype and not attnotnull and not atthasdef and attacl is null and not attisdropped) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_reading_items') and polname = 'app_reading_items_trash_hidden'
        and not polpermissive and polcmd = '*' and polroles = array[0::oid]
        and pg_get_expr(polqual, polrelid) = '(deleted_at IS NULL)' and pg_get_expr(polwithcheck, polrelid) = '(deleted_at IS NULL)') <> 1
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_reading_items') and not tgisinternal and tgenabled = 'O'
        and ((tgname = 'app_reading_items_a_trash_before_delete' and tgfoid = to_regprocedure('private.app_trash_reading_before_delete()') and (tgtype::integer & 11) = 11)
          or (tgname = 'app_reading_items_a_trash_dup_before_insert' and tgfoid = to_regprocedure('private.app_trash_reading_dup_before_insert()') and (tgtype::integer & 7) = 7)
          or (tgname = 'app_reading_items_a_trash_relink_before_update' and tgfoid = to_regprocedure('private.app_trash_reading_relink_before_update()') and (tgtype::integer & 19) = 19))) <> 3
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_reading_items') and not tgisinternal) <> 3
     or (select count(*) from pg_proc where oid in (to_regprocedure('private.app_trash_reading_before_delete()'), to_regprocedure('private.app_trash_reading_dup_before_insert()'),
        to_regprocedure('private.app_trash_reading_relink_before_update()'), to_regprocedure('private.app_trash_auto_purge()'))
        and prosecdef and proconfig = array['search_path=""'] and coalesce(proacl::text, '') !~ '(^|[{,])=') <> 4
     or has_function_privilege('authenticated', 'private.app_trash_reading_before_delete()', 'execute')
     or has_function_privilege('authenticated', 'private.app_trash_auto_purge()', 'execute')
     or has_function_privilege('anon', 'private.app_trash_auto_purge()', 'execute')
     or has_function_privilege('service_role', 'private.app_trash_auto_purge()', 'execute')
     or (select count(*) from pg_proc where oid in (to_regprocedure('public.app_trash_list(text)'), to_regprocedure('public.app_trash_restore(text,uuid)'),
        to_regprocedure('public.app_trash_purge(text,uuid)'))
        and prosecdef and proconfig = array['search_path=""'] and prosrc like '%''reading''%' and prosrc like '%''repeat_track''%'
        and has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')) <> 3
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_trash_auto_purge()') and prosrc like '%app_reading_items%' and prosrc like '%app_repeat_tracks%')
     or (select count(*) from pg_index where indexrelid = to_regclass('public.app_reading_items_trash_idx') and indpred is not null) <> 1
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_reading_items') and relrowsecurity and not relforcerowsecurity) then
    raise exception 'READING_TRASH_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261213100000', 'reading_trash', array['TRASH-저장한글 (issue 3636): app_reading_items adds deleted_at (nullable, no default), trash index and a restrictive hide policy for PUBLIC (deleted_at is null); SECURITY DEFINER trigger functions without execute grants: before delete turns a direct row delete (no linked article) into a trash mark (trashed rows, linked rows and cascades delete as before), before insert purges the owner''s trashed row with the same url, before update clears the trash mark when a trashed row is linked to an article again; app_trash_list/restore/purge replaced from 20261213030000 (kind repeat_track kept) with the same signatures and grants adding kind reading; private.app_trash_auto_purge replaced from 20261213030000 (repeat tracks kept) with the same signature and no API execute adding reading rows; no table grant, anon or PUBLIC privilege or row change']);
commit;
