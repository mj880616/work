-- SELECT only. Counts and yes/no only; no folder name, id or document title is shown (names are matched by md5 only).
-- Run before dry-run/apply (also the dry-run before/after comparison). The migration stops if any '= 숫자' line differs.
-- 'edu rule catN' = 교육 폴더 바로 아래 자료 중 N번째 주제 규칙에 맞는 수(지시 목록 이상이어야 함: 7·2·3·2·3·2·1), 'edu rule stay' = 어느 규칙에도 안 맞아 그대로 둘 수.
-- 'folder rows'·'item rows'는 사후 확인에서 folder rows +6(새 주제 폴더), item rows 그대로여야 한다.
-- expect: prerequisite recorded = 예
-- expect: new migration absent = 예
-- expect: backup table absent = 예
-- expect: operator workspace one owner = 예
-- expect: fk list as expected = 예
-- expect: top folders = 8
-- expect: top names as expected = 8
-- expect: org folder found = 1
-- expect: org children = 16
-- expect: merge and move folders found = 5
-- expect: merge link conflict = 아니오
-- expect: merged-away folder in profile settings = 아니오
-- expect: merged-away items = 기록
-- expect: merged-away child folders = 기록
-- expect: merged-away org link or meeting key = 기록
-- expect: transit folder empty = 예
-- expect: new topic names absent = 예
-- expect: edu direct items = 30
-- expect: edu rule * = 기록
-- expect: folder rows = 기록
-- expect: item rows = 기록
with h as (
  select count(*) filter (where version = '20261126150000' and name = 'library_item_moved_at') as moved,
         count(*) filter (where version = '20261124213000' and name = 'library_folder_meeting') as meeting,
         count(*) filter (where version = '20261210090000') as mine
    from supabase_migrations.schema_migrations),
ws as (select distinct f.workspace_id from public.app_operator_features f where f.feature = 'telegram'),
fo as (
  select o.*, md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) as h
    from public.app_library_folders o where o.workspace_id in (select workspace_id from ws) and o.deleted_at is null),
top as (select * from fo where parent_id is null and project_id is null),
t3 as (select id from top where h = 'cdc7e2cd40b8c3074d5dd141df7bdce5'),
t6 as (select id from top where h = '3fb8e96c7b6664e539fa94410cdf2484'),
t4 as (select id from fo where parent_id in (select id from t3) and h = 'b0b18ed579d0df434273a8caa012e726'),
oc as (select * from fo where parent_id in (select id from t4)),
pair as (
  select k.id as k, a.id as a, k.organization_id as ko, a.organization_id as ao, k.meeting_key as km, a.meeting_key as am
    from oc k join oc a on (k.h, a.h) in (('cec5bc6b1137fb9ab01e00c69bd1f31c', 'daee82ea1b2383ac346f60a0f25f6b12'),
                                          ('a021147b474fe691f5ba9f76cca5465d', 'fb9794f0b5ae88220783b7f55851e775'))),
tr as (select id from fo where parent_id in (select id from t6) and h = '701b1954d54c57f6062debe07c32fd3f'),
edu as (
  select case
    when d.title like '%산별전환%' then 'cat1'
    when d.title like '%총인건비%' then 'cat2'
    when d.title like '%재정%' or d.title like '%경영평가%' then 'cat3'
    when d.title like '%철도%' or d.title like '%교통%' then 'cat4'
    when d.title like '%부당노동%' or d.title like '%현장투쟁%' or d.title like '%쟁의%' or d.title like '%노동법%' then 'cat5'
    when d.title ~ '(^|[^A-Za-z])AI([^A-Za-z]|$)' or d.title like '%기술%' then 'cat6'
    when d.title like '%병원%' then 'cat7' else 'stay' end as cat
    from public.app_library_folder_items i join public.app_documents d on d.id = i.document_id
   where i.folder_id in (select id from t6))
select 'prerequisite recorded' as item, case when (select moved from h) = 1 and (select meeting from h) = 1 then '예' else '아니오' end as value
union all select 'new migration absent', case when (select mine from h) = 0 then '예' else '아니오' end
union all select 'backup table absent', case when to_regclass('public.app_cleanup_libx1') is null then '예' else '아니오' end
union all select 'operator workspace one owner', case when (select count(*) from ws) = 1
  and (select count(*) from public.app_workspace_members m where m.role = 'owner' and m.workspace_id in (select workspace_id from ws)) = 1 then '예' else '아니오' end
union all select 'fk list as expected', case when (select count(*) from pg_constraint k
    join pg_class c on c.oid = k.conrelid join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
   where k.contype = 'f' and k.confrelid = to_regclass('public.app_library_folders')
     and c.relnamespace = 'public'::regnamespace and c.relname || '.' || a.attname = any (array[
       'app_library_folders.parent_id', 'app_library_folder_items.folder_id', 'app_library_move_log.from_folder_id', 'app_library_move_log.to_folder_id',
       'app_profiles.library_receive_folder', 'app_profiles.org_files_folder', 'app_profiles.weekly_folder', 'app_profiles.weekly_team_folder'])) = 8
  and (select count(*) from pg_constraint k where k.contype = 'f' and k.confrelid = to_regclass('public.app_library_folders')) = 8 then '예' else '아니오' end
union all select 'top folders', (select count(*) from top)::text
union all select 'top names as expected', (select count(*) from top where name ~ '^[0-9]{2}\. ' and h = any (array[
  '7b228f003022387c2b65e807eb0b2939', 'd4f8563e152a754d3e325e29e6dff2f4', 'cdc7e2cd40b8c3074d5dd141df7bdce5', '67781f4149240dfbf115becfe8e51eda',
  '3fb8e96c7b6664e539fa94410cdf2484', '1dbf56c8e4a44c81c6e806f769b0c3e3', '5eddb5544216ffa52f2a9e8c5a63d789', 'b00064e7f4270480fab94fce0c4d3e0f']))::text
union all select 'org folder found', (select count(*) from t4)::text
union all select 'org children', (select count(*) from oc)::text
union all select 'merge and move folders found', (select count(*) from oc where h = any (array['cec5bc6b1137fb9ab01e00c69bd1f31c', 'daee82ea1b2383ac346f60a0f25f6b12',
  'a021147b474fe691f5ba9f76cca5465d', 'fb9794f0b5ae88220783b7f55851e775', '9c442b91f45ce414c58db3714daa2355']))::text
union all select 'merge link conflict', case when exists (select 1 from pair
  where (ko is not null and ao is not null and ko <> ao) or (km is not null and am is not null and km <> am)) then '예' else '아니오' end
union all select 'merged-away folder in profile settings', case when exists (select 1 from public.app_profiles p, pair
  where p::text like '%' || pair.a::text || '%') then '예' else '아니오' end
union all select 'merged-away items', (select count(*) from public.app_library_folder_items i where i.folder_id in (select a from pair))::text
union all select 'merged-away child folders', (select count(*) from fo where parent_id in (select a from pair))::text
union all select 'merged-away org link or meeting key', (select count(*) from pair where ao is not null or am is not null)::text
union all select 'transit folder empty', case when (select count(*) from tr) = 1
  and not exists (select 1 from public.app_library_folder_items i where i.folder_id in (select id from tr))
  and not exists (select 1 from public.app_library_folders o where o.parent_id in (select id from tr)) then '예' else '아니오' end
union all select 'new topic names absent', case when not exists (select 1 from fo where parent_id in (select id from t6)
  and name = any (array['산별전환 교육', '총인건비제 교육', '재정·경영평가 교육', '노동법·현장투쟁 교육', 'AI·기술 교육', '기타'])) then '예' else '아니오' end
union all select 'edu direct items', (select count(*) from edu)::text
union all select 'edu rule ' || c, (select count(*) from edu where cat = c)::text
  from unnest(array['cat1', 'cat2', 'cat3', 'cat4', 'cat5', 'cat6', 'cat7', 'stay']) c
union all select 'folder rows', (select count(*) from public.app_library_folders o where o.workspace_id in (select workspace_id from ws))::text
union all select 'item rows', (select count(*) from public.app_library_folder_items i where i.workspace_id in (select workspace_id from ws))::text;
