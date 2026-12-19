-- SELECT only. 적용 뒤 확인. 예/아니오는 모두 예, 'other public indexes hash'는 precheck와 같아야 한다.
-- expect: migration recorded = 예
-- expect: slim indexes as expected = 예
-- expect: old indexes gone = 예
-- expect: keys kept = 예
-- expect: no invalid index = 예
-- expect: database size MB = 기록
-- expect: two tables index MB = 기록
-- expect: other public indexes hash = 기록
select 'migration recorded' as item, case when (select count(*) from supabase_migrations.schema_migrations where version = '20261219210000' and name = 'db_size_slim_indexes') = 1 then '예' else '아니오' end as value
union all select 'slim indexes as expected' as item, case when pg_get_indexdef(to_regclass('public.app_cloud_items_big_idx')) = 'CREATE INDEX app_cloud_items_big_idx ON public.app_cloud_items USING btree (workspace_id, source, size_bytes DESC NULLS LAST) WHERE ((NOT is_folder) AND (NOT trashed))' and pg_get_indexdef(to_regclass('public.app_cloud_items_recent_idx')) = 'CREATE INDEX app_cloud_items_recent_idx ON public.app_cloud_items USING btree (workspace_id, source, modified_at DESC NULLS LAST) WHERE ((NOT is_folder) AND (NOT trashed))' then '예' else '아니오' end as value
union all select 'old indexes gone' as item, case when to_regclass('public.app_cloud_items_big_src_idx') is null and to_regclass('public.app_cloud_items_recent_src_idx') is null and to_regclass('public.app_cloud_items_size_idx') is null and to_regclass('public.app_photo_words_item_idx') is null then '예' else '아니오' end as value
union all select 'keys kept' as item, case when to_regclass('public.app_cloud_items_pkey') is not null and to_regclass('public.app_photo_words_unique') is not null then '예' else '아니오' end as value
union all select 'no invalid index' as item, case when not exists (select 1 from pg_index i where i.indrelid in ('public.app_cloud_items'::regclass, 'public.app_photo_words'::regclass) and not (i.indisvalid and i.indisready)) then '예' else '아니오' end as value
union all select 'database size MB', (pg_database_size(current_database()) / 1048576)::text
union all select 'two tables index MB', ((pg_indexes_size('public.app_cloud_items'::regclass) + pg_indexes_size('public.app_photo_words'::regclass)) / 1048576)::text
union all select 'other public indexes hash', md5(string_agg(indexname || ':' || md5(indexdef), ',' order by indexname)) from pg_indexes where schemaname = 'public' and indexname not in ('app_cloud_items_big_src_idx','app_cloud_items_recent_src_idx','app_cloud_items_size_idx','app_photo_words_item_idx','app_cloud_items_big_idx','app_cloud_items_recent_idx');
