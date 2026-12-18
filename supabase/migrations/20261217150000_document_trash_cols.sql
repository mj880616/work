begin;
-- TRASH-자료실자료 ①(Expand, 이슈 #3636 마지막, 설계 docs/design/library-document-trash.md 5절 ①): 자료실 자료 표(app_documents)에 휴지통 칸을 먼저 더하고,
-- 그 표를 읽는 길이 휴지통 행을 거르게 한다. 칸과 숨김 정책만 더하고 아직 아무도 deleted_at을 채우지 않으므로 화면·동작 변화가 없다.
-- 삭제 가로채기 트리거·app_trash_list/restore/purge의 새 종류 'document'·Edge deleteDocument를 '휴지통으로'로 바꾸는 것·화면·30일 자동 비우기는 ②~④에서 한다.
--  1) 칸 1개: deleted_at(휴지통에 넣은 시각, null 허용·기본값 없음 — 표를 다시 쓰지 않는 칸 추가). 다른 휴지통 표와 같은 이름. 폴더 칸은 자료 행에 이미 있어 묶음 칸은 없다.
--  2) 숨김 정책 app_documents_trash_hidden(restrictive, 대상 PUBLIC = 모든 역할, using/with check 모두 deleted_at is null). 기존 허용 정책 task12a_owner_all은 그대로 두고 좁히기만 한다.
--     사용자 토큰으로 읽는 길(화면 REST, 사용자 토큰 Edge, SECURITY INVOKER 함수)에 저절로 걸린다. 휴지통 행을 직접 채우는 것도 막는다(채우는 길은 ②의 서버 함수뿐).
--  3) 정책을 건너뛰는 길은 SECURITY DEFINER 함수와 서버 키(service_role) Edge뿐이다.
--     - DEFINER: public.app_cloud_find_in만 이 파일에서 같은 서명·같은 답 모양으로 다시 만들며 자료실 짝 하위 질의 두 곳에 deleted_at is null을 더한다(나머지 줄·주인 검사는 20261115120000 원문 그대로).
--       나머지 DEFINER(계정 삭제·열람 검사·폴더 받기·링크 지킴이·사업 삭제 연결 비우기·회의 합치기 둘·옛 공개 길 3개)는 바꾸지 않는다 — 사전 확인이 알려진 목록 밖의 DEFINER 읽기를 멈춘다.
--       회의 합치기 둘에서 휴지통 자료를 빼는 것은 사용자·CC가 정한 뒤(②, 설계 5절 '정할 것').
--     - 서버 키 Edge는 같은 PR에서 deleted_at=is.null을 더한다(배포는 이 DB 적용 뒤).
--  4) 함정(설계 3-2): 사용자 토큰으로 'Drive 원본을 지워도 되나'를 묻는 곳은 숨김 정책 때문에 휴지통 자료가 쓰는 파일을 못 봐 원본을 지워 되살리기가 깨질 수 있다.
--     공용 참조 확인 함수 public.app_document_file_refs(작업공간 id, 파일 id 목록)를 새로 둔다: SECURITY DEFINER·search_path 고정·authenticated만 실행,
--     로그인한 본인이 그 작업공간 owner일 때만(private.app_is_workspace_owner) 그 작업공간에서 그 파일을 쓰는 자료의 file_id만 돌려준다(휴지통 자료 포함, 제목·내용은 내보내지 않음).
-- anon·PUBLIC 권한·행 변경 없음. 새 칸의 권한은 표 단위 기존 권한을 따른다(칸 단위 grant 없음).
-- 짝 파일: docs/20261217150000_document_trash_cols.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_documents in share row exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217150000')
     or to_regclass('public.app_documents') is null
     or to_regprocedure('private.app_is_workspace_owner(uuid)') is null
     -- 칸·정책·새 함수가 아직 없어야 한다.
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_documents') and attname = 'deleted_at' and not attisdropped)
     or exists (select 1 from pg_policy where polrelid = to_regclass('public.app_documents') and polname = 'app_documents_trash_hidden')
     or to_regprocedure('public.app_document_file_refs(uuid,text[])') is not null
     -- RLS 켜짐(force 꺼짐)이고, 허용 정책은 task12a_owner_all(authenticated, 모든 명령) 하나뿐이어야 한다. anon·PUBLIC 대상 정책은 없다.
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_documents') and relrowsecurity and not relforcerowsecurity)
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_documents')) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_documents') and polname = 'task12a_owner_all' and polpermissive and polcmd = '*'
           and polroles = array[(select oid from pg_roles where rolname = 'authenticated')]) <> 1
     -- anon·PUBLIC 표 권한 없음.
     or exists (select 1 from pg_class where oid = to_regclass('public.app_documents') and coalesce(relacl::text ~ '(^|[{,])(anon)?=', false))
     -- 이 표를 읽는 SECURITY DEFINER 함수는 알려진 목록뿐이어야 하고, 보기(view)는 없어야 한다.
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('public', 'private') and p.prosecdef and p.prosrc ~ 'app_documents([^a-z0-9_]|$)'
           and not ((n.nspname = 'private' and p.proname in ('app_account_delete_run','app_can_view_document','app_documents_receive_folder','app_enforce_workspace_links','app_is_owner_document','app_unlink_retained_project_records')) or (n.nspname = 'public' and p.proname in ('app_cloud_find_in','app_meeting_join_apply','app_meeting_join_undo','app_public_post','app_public_projects_snapshot','app_public_workspace_index'))))
     or exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname in ('public', 'private') and c.relkind in ('v', 'm') and pg_get_viewdef(c.oid) ~ 'app_documents([^a-z0-9_]|$)')
     -- 다시 만들 찾기 함수는 20261115120000 모양(DEFINER·search_path 고정·자료 하위 질의 둘, 아직 deleted_at 거르기 없음)이어야 한다.
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_cloud_find_in(text[],text,text,integer)')
           and prosecdef and proconfig = array['search_path=""']
           and (length(prosrc) - length(replace(prosrc, 'd.file_id = i.item_id', ''))) / length('d.file_id = i.item_id') = 2
           and strpos(prosrc, 'd.deleted_at') = 0) <> 1 then
    raise exception 'DOCUMENT_TRASH_COLS_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

alter table public.app_documents add column deleted_at timestamptz;

-- 화면·INVOKER 함수·사용자 토큰 Edge에서 휴지통 행을 숨기고, 표시 칸을 직접 채우지 못하게 한다. 좁히기만 하는 restrictive 정책이다.
create policy app_documents_trash_hidden on public.app_documents as restrictive for all to public
  using (deleted_at is null) with check (deleted_at is null);

-- 찾기·묶음 함수: 본문은 20261115120000 원문 그대로, 자료실 짝 하위 질의 두 곳에 deleted_at is null만 더한다.
create or replace function public.app_cloud_find_in(p_sources text[], p_query text, p_shelf text, p_limit integer)
returns table (source text, item_id text, parent_id text, name text, is_folder boolean, mime text, size_bytes bigint,
  modified_at timestamptz, hash text, starred boolean, library_doc_id uuid, match_in text, folder_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := pg_catalog.btrim(coalesce(p_query, ''), ' ');
  v_words text[];
  v_pats text[];
  v_limit integer := coalesce(p_limit, 100);
  v_src text[];
  v_ws uuid;
  v_owners integer;
  v_hs text[];
  v_hi text[];
begin
  if p_sources is null or pg_catalog.cardinality(p_sources) > 2
     or exists (select 1 from pg_catalog.unnest(p_sources) x(s) where x.s is null or x.s not in ('od', 'gd')) then
    raise exception using errcode = '22023', message = 'CLOUD_FIND_BAD_SOURCES';
  end if;
  if pg_catalog.char_length(coalesce(p_query, '')) > 200 or coalesce(p_query, '') ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'CLOUD_FIND_BAD_QUERY';
  end if;
  if v_limit < 1 or v_limit > 300 then
    raise exception using errcode = '22023', message = 'CLOUD_FIND_BAD_LIMIT';
  end if;
  if v_query = '' then
    if p_shelf is null or p_shelf not in ('recent', 'big', 'starred') then
      raise exception using errcode = '22023', message = 'CLOUD_FIND_BAD_SHELF';
    end if;
  else
    if p_shelf is not null then
      raise exception using errcode = '22023', message = 'CLOUD_FIND_BAD_SHELF';
    end if;
    select coalesce(pg_catalog.array_agg(x.w order by x.o), '{}') into v_words
      from (select w, pg_catalog.min(o) as o
              from pg_catalog.unnest(pg_catalog.regexp_split_to_array(v_query, ' +')) with ordinality as t(w, o)
             where w <> '' group by w) x;
    if pg_catalog.cardinality(v_words) > 6
       or exists (select 1 from pg_catalog.unnest(v_words) w where pg_catalog.char_length(w) > 100) then
      raise exception using errcode = '22023', message = 'CLOUD_FIND_TOO_MANY_WORDS';
    end if;
    -- ILIKE 특수문자(\ % _)는 글자 그대로 찾는다.
    select pg_catalog.array_agg('%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(x.w, '\', '\\'), '%', '\%'), '_', '\_') || '%'
             order by x.o)
      into v_pats
      from pg_catalog.unnest(v_words) with ordinality as x(w, o);
  end if;

  -- 주인 검사는 여기서 한 번: 로그인한 본인이 owner인 작업공간이 정확히 하나이고, owner 검사를 지나야 한다. 아니면 0줄.
  select pg_catalog.min(m.workspace_id::text)::uuid, pg_catalog.count(*) into v_ws, v_owners
    from public.app_workspace_members m
   where m.user_id = (select auth.uid()) and m.role = 'owner';
  if v_owners <> 1 or v_ws is null or not private.app_is_workspace_owner(v_ws) then
    return;
  end if;
  select coalesce(pg_catalog.array_agg(distinct x.s), '{}') into v_src from pg_catalog.unnest(p_sources) x(s);
  if pg_catalog.cardinality(v_src) = 0 then
    return;
  end if;

  -- 고른 줄(출처, id)을 순서대로 v_hs·v_hi에 담는다. 묶음은 출처마다 색인 순서로 v_limit줄만 읽는다.
  if v_query <> '' then
    select pg_catalog.array_agg(h.source order by h.o), pg_catalog.array_agg(h.item_id order by h.o) into v_hs, v_hi
      from (select i.source, i.item_id,
                   pg_catalog.row_number() over (order by case when i.name ilike all (v_pats) then 0 else 1 end,
                     i.modified_at desc nulls last, i.item_id, i.source) as o
              from public.app_cloud_items i
              left join lateral (
                select d.extraction_status, d.extracted_text from public.app_documents d
                 where i.source = 'gd' and not i.is_folder and d.workspace_id = i.workspace_id and d.file_id = i.item_id and d.deleted_at is null
                 order by d.id limit 1) doc on true
             where i.workspace_id = v_ws and i.source = any (v_src) and not i.trashed
               and pg_catalog.concat_ws(' ', i.name, case when doc.extraction_status = 'ready' then doc.extracted_text end) ilike all (v_pats)) h
     where h.o <= v_limit;
  elsif p_shelf = 'recent' then
    select pg_catalog.array_agg(h.source order by h.o), pg_catalog.array_agg(h.item_id order by h.o) into v_hs, v_hi
      from (select r.source, r.item_id,
                   pg_catalog.row_number() over (order by r.modified_at desc nulls last, r.item_id, r.source) as o
              from pg_catalog.unnest(v_src) as s(src)
              cross join lateral (
                select i.source, i.item_id, i.modified_at from public.app_cloud_items i
                 where i.workspace_id = v_ws and i.source = s.src and not i.is_folder and not i.trashed
                 order by i.modified_at desc nulls last, i.item_id
                 limit v_limit) r) h
     where h.o <= v_limit;
  elsif p_shelf = 'big' then
    select pg_catalog.array_agg(h.source order by h.o), pg_catalog.array_agg(h.item_id order by h.o) into v_hs, v_hi
      from (select r.source, r.item_id,
                   pg_catalog.row_number() over (order by r.size_bytes desc nulls last, r.modified_at desc nulls last, r.item_id, r.source) as o
              from pg_catalog.unnest(v_src) as s(src)
              cross join lateral (
                select i.source, i.item_id, i.size_bytes, i.modified_at from public.app_cloud_items i
                 where i.workspace_id = v_ws and i.source = s.src and not i.is_folder and not i.trashed
                 order by i.size_bytes desc nulls last, i.modified_at desc nulls last, i.item_id
                 limit v_limit) r) h
     where h.o <= v_limit;
  else
    select pg_catalog.array_agg(h.source order by h.o), pg_catalog.array_agg(h.item_id order by h.o) into v_hs, v_hi
      from (select i.source, i.item_id,
                   pg_catalog.row_number() over (order by i.modified_at desc nulls last, i.item_id, i.source) as o
              from public.app_cloud_stars st
              join public.app_cloud_items i on i.workspace_id = st.workspace_id and i.source = st.source and i.item_id = st.item_id
             where st.workspace_id = v_ws and st.source = any (v_src) and not i.trashed) h
     where h.o <= v_limit;
  end if;

  return query
  with recursive hits as (
    select i.workspace_id, i.source, i.item_id, i.parent_id, i.name, i.is_folder, i.mime, i.size_bytes, i.modified_at, i.hash, k.o,
      exists (select 1 from public.app_cloud_stars s
        where s.workspace_id = i.workspace_id and s.source = i.source and s.item_id = i.item_id) as starred,
      (select d.id from public.app_documents d
        where i.source = 'gd' and not i.is_folder and d.workspace_id = i.workspace_id and d.file_id = i.item_id and d.deleted_at is null
        order by d.id limit 1) as library_doc_id,
      case when v_query = '' then null::text when i.name ilike all (v_pats) then 'name' else 'text' end as match_in
    from rows from (pg_catalog.unnest(v_hs), pg_catalog.unnest(v_hi)) with ordinality as k(src, id, o)
    join public.app_cloud_items i on i.workspace_id = v_ws and i.source = k.src and i.item_id = k.id
  ),
  up as (
    select h.workspace_id, h.source, h.item_id as hit_id, h.parent_id as cur, 0 as depth, ''::text as path
      from hits h
    union all
    select u.workspace_id, u.source, u.hit_id, f.parent_id, u.depth + 1,
      case when u.path = '' then f.name else f.name || ' › ' || u.path end
      from up u join public.app_cloud_items f
        on f.workspace_id = u.workspace_id and f.source = u.source and f.item_id = u.cur
     where u.cur is not null and u.depth < 40
  ),
  paths as (
    select distinct on (u.workspace_id, u.source, u.hit_id) u.workspace_id, u.source, u.hit_id, u.path
      from up u order by u.workspace_id, u.source, u.hit_id, u.depth desc
  )
  select h.source, h.item_id, h.parent_id, h.name, h.is_folder, h.mime, h.size_bytes, h.modified_at, h.hash,
    h.starred, h.library_doc_id, h.match_in, p.path
    from hits h left join paths p on p.workspace_id = h.workspace_id and p.source = h.source and p.hit_id = h.item_id
   order by h.o;
end
$$;
revoke all on function public.app_cloud_find_in(text[], text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.app_cloud_find_in(text[], text, text, integer) to authenticated;

-- 공용 참조 확인: '이 작업공간에서 이 파일(Drive 파일 id)을 아직 쓰는 자료가 있나'(휴지통 자료 포함). 파일 id만 돌려준다.
create or replace function public.app_document_file_refs(p_workspace_id uuid, p_file_ids text[])
returns table (file_id text)
language plpgsql
stable
security definer
set search_path = ''
as $f$
begin
  if p_workspace_id is null or p_file_ids is null or pg_catalog.cardinality(p_file_ids) = 0 or pg_catalog.cardinality(p_file_ids) > 200
     or not private.app_is_workspace_owner(p_workspace_id) then
    return;
  end if;
  return query
    select distinct d.file_id from public.app_documents d
     where d.workspace_id = p_workspace_id and d.file_id = any (p_file_ids);
end
$f$;
revoke all on function public.app_document_file_refs(uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.app_document_file_refs(uuid, text[]) to authenticated;

-- 적용 뒤 모양 확인(읽기만).
do $$
begin
  if (select count(*) from pg_attribute where attrelid = to_regclass('public.app_documents') and attname = 'deleted_at' and atttypid = 'timestamptz'::regtype
        and not attnotnull and not atthasdef and attacl is null and not attisdropped) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_documents')) <> 2
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_documents') and polname = 'app_documents_trash_hidden' and not polpermissive and polcmd = '*'
           and polroles = array[0::oid] and pg_get_expr(polqual, polrelid) = '(deleted_at IS NULL)' and pg_get_expr(polwithcheck, polrelid) = '(deleted_at IS NULL)') <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_documents') and polname = 'task12a_owner_all') <> 1
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_documents') and relrowsecurity and not relforcerowsecurity)
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('public', 'private') and p.prosecdef and p.prosrc ~ 'app_documents([^a-z0-9_]|$)'
           and not ((n.nspname = 'private' and p.proname in ('app_account_delete_run','app_can_view_document','app_documents_receive_folder','app_enforce_workspace_links','app_is_owner_document','app_unlink_retained_project_records')) or (n.nspname = 'public' and p.proname in ('app_cloud_find_in','app_meeting_join_apply','app_meeting_join_undo','app_public_post','app_public_projects_snapshot','app_public_workspace_index','app_document_file_refs'))))
     -- 찾기 함수: DEFINER·search_path 고정·authenticated만 실행·자료 하위 질의 둘 모두 deleted_at 거름.
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_cloud_find_in(text[],text,text,integer)')
           and prosecdef and proconfig = array['search_path=""']
           and (length(prosrc) - length(replace(prosrc, 'd.deleted_at is null', ''))) / length('d.deleted_at is null') = 2
           and has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')
           and not has_function_privilege('service_role', oid, 'execute') and proacl::text !~ '(^|[{,])=')
     -- 공용 참조 확인 함수: DEFINER·search_path 고정·authenticated만 실행.
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_document_file_refs(uuid,text[])')
           and prosecdef and proconfig = array['search_path=""']
           and has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')
           and not has_function_privilege('service_role', oid, 'execute') and proacl::text !~ '(^|[{,])=') then
    raise exception 'DOCUMENT_TRASH_COLS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261217150000', 'document_trash_cols', array['TRASH-자료실자료 ①: app_documents add deleted_at (nullable, no default) and restrictive hide policy for PUBLIC (deleted_at is null); app_cloud_find_in re-created with deleted_at filter on the two library-document lookups; new SECURITY DEFINER public.app_document_file_refs (owner-only, authenticated execute, includes trashed rows, returns file ids only); no triggers, grants or row changes']);
commit;
