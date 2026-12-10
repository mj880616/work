-- SELECT only. Run after apply (the backup table public.app_cleanup_libx1 must exist; the workflow's dry-run does not run this file).
-- No folder name, id or document title is shown: only yes/no and counts.
-- 'folder rows' = precheck 값 + 6(새 주제 폴더), 'item rows' = precheck 값 그대로. 'moved to topic catN' = precheck 'edu rule catN'.
-- expect: migration recorded = 예
-- expect: backup RLS on, no policy, no API grants = 예
-- expect: top folders = 9
-- expect: top folders in new order = 9
-- expect: org children = 13
-- expect: merged-away folders in trash = 2
-- expect: merged-away folders empty = 예
-- expect: merged items in kept folder = 예
-- expect: moved folder under top3 = 예
-- expect: topic folders = 7
-- expect: moved to topic * = 기록
-- expect: edu direct items = 기록
-- expect: folder rows = 기록
-- expect: item rows = 기록
with ws as (select distinct f.workspace_id from public.app_operator_features f where f.feature = 'telegram'),
b as (select * from public.app_cleanup_libx1)
select 'migration recorded' as item, case when (select count(*) from supabase_migrations.schema_migrations
  where version = '20261210090000' and name = 'library_folder_tidy') = 1 then '예' else '아니오' end as value
union all select 'backup RLS on, no policy, no API grants', case when exists (select 1 from pg_class where oid = 'public.app_cleanup_libx1'::regclass and relrowsecurity)
  and not exists (select 1 from pg_policy where polrelid = 'public.app_cleanup_libx1'::regclass)
  and not has_table_privilege('anon', 'public.app_cleanup_libx1', 'select') and not has_table_privilege('authenticated', 'public.app_cleanup_libx1', 'select')
  and not has_table_privilege('service_role', 'public.app_cleanup_libx1', 'select') then '예' else '아니오' end
union all select 'top folders', (select count(*) from public.app_library_folders o where o.workspace_id in (select workspace_id from ws)
  and o.parent_id is null and o.deleted_at is null)::text
union all select 'top folders in new order', (select count(*) from b join public.app_library_folders o on o.id = b.id
  where b.kind = 'folder' and b.role like 'top_' and o.parent_id is null and o.deleted_at is null
    and o.sort_order = right(b.role, 1)::int and left(o.name, 4) = '0' || right(b.role, 1) || '. ')::text
union all select 'org children', (select count(*) from public.app_library_folders o
  where o.parent_id in (select id from b where kind = 'folder' and role = 'top4') and o.deleted_at is null)::text
union all select 'merged-away folders in trash', (select count(*) from b join public.app_library_folders o on o.id = b.id
  where b.kind = 'folder' and b.role in ('away1', 'away2') and o.deleted_at is not null)::text
union all select 'merged-away folders empty', case when not exists (select 1 from public.app_library_folder_items i
  where i.folder_id in (select id from b where kind = 'folder' and role in ('away1', 'away2'))) then '예' else '아니오' end
union all select 'merged items in kept folder', case when not exists (select 1 from b it
  join b a on a.kind = 'folder' and a.id = (it.row_data->>'folder_id')::uuid
  join b k on k.kind = 'folder' and k.role = 'keep' || right(a.role, 1)
  left join public.app_library_folder_items i on i.document_id = it.id
  where it.kind = 'item' and it.role = 'merge' and i.folder_id is distinct from k.id) then '예' else '아니오' end
union all select 'moved folder under top3', case when exists (select 1 from b t join public.app_library_folders o on o.id = t.id
  where t.kind = 'folder' and t.role = 'tf' and o.deleted_at is null
    and o.parent_id = (select id from b where kind = 'folder' and role = 'top3')) then '예' else '아니오' end
union all select 'topic folders', (select count(*) from b join public.app_library_folders o on o.id = b.id
  where b.kind = 'folder' and b.role like 'cat_' and o.deleted_at is null
    and o.parent_id = (select id from b where kind = 'folder' and role = 'top6'))::text
union all select 'moved to topic ' || c, (select count(*) from b it join b f on f.kind = 'folder' and f.role = it.role
  join public.app_library_folder_items i on i.document_id = it.id and i.folder_id = f.id
  where it.kind = 'item' and it.role = c)::text
  from unnest(array['cat1', 'cat2', 'cat3', 'cat4', 'cat5', 'cat6', 'cat7']) c
union all select 'edu direct items', (select count(*) from public.app_library_folder_items i
  where i.folder_id = (select id from b where kind = 'folder' and role = 'top6'))::text
union all select 'folder rows', (select count(*) from public.app_library_folders o where o.workspace_id in (select workspace_id from ws))::text
union all select 'item rows', (select count(*) from public.app_library_folder_items i where i.workspace_id in (select workspace_id from ws))::text;
