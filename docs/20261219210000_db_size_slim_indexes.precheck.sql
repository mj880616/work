-- SELECT only. 적용 전 확인. 카탈로그와 migration 기록만 읽는다(앱 표 내용은 읽지 않음).
-- expect: new migration absent = 예
-- expect: old indexes as expected = 예
-- expect: photo words unique covers = 예
-- expect: new indexes absent = 예
-- expect: old indexes not constraint = 예
-- expect: database size MB = 기록
-- expect: two tables index MB = 기록
-- expect: other public indexes hash = 기록
-- expect: read only transaction = 기록
select 'new migration absent' as item, case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261219210000') then '예' else '아니오' end as value
union all select 'old indexes as expected' as item, case when pg_get_indexdef(to_regclass('public.app_cloud_items_big_src_idx')) = 'CREATE INDEX app_cloud_items_big_src_idx ON public.app_cloud_items USING btree (workspace_id, source, size_bytes DESC NULLS LAST, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))' and pg_get_indexdef(to_regclass('public.app_cloud_items_recent_src_idx')) = 'CREATE INDEX app_cloud_items_recent_src_idx ON public.app_cloud_items USING btree (workspace_id, source, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))' and pg_get_indexdef(to_regclass('public.app_cloud_items_size_idx')) = 'CREATE INDEX app_cloud_items_size_idx ON public.app_cloud_items USING btree (workspace_id, size_bytes DESC) WHERE ((NOT is_folder) AND (NOT trashed))' and pg_get_indexdef(to_regclass('public.app_photo_words_item_idx')) = 'CREATE INDEX app_photo_words_item_idx ON public.app_photo_words USING btree (workspace_id, source, item_key)' then '예' else '아니오' end as value
union all select 'photo words unique covers' as item, case when pg_get_indexdef(to_regclass('public.app_photo_words_unique')) = 'CREATE UNIQUE INDEX app_photo_words_unique ON public.app_photo_words USING btree (workspace_id, source, item_key, word)' then '예' else '아니오' end as value
union all select 'new indexes absent' as item, case when to_regclass('public.app_cloud_items_big_idx') is null and to_regclass('public.app_cloud_items_recent_idx') is null then '예' else '아니오' end as value
union all select 'old indexes not constraint' as item, case when not exists (select 1 from pg_constraint c where c.conindid in (to_regclass('public.app_cloud_items_big_src_idx'), to_regclass('public.app_cloud_items_recent_src_idx'), to_regclass('public.app_cloud_items_size_idx'), to_regclass('public.app_photo_words_item_idx'))) then '예' else '아니오' end as value
union all select 'database size MB', (pg_database_size(current_database()) / 1048576)::text
union all select 'two tables index MB', ((pg_indexes_size('public.app_cloud_items'::regclass) + pg_indexes_size('public.app_photo_words'::regclass)) / 1048576)::text
union all select 'other public indexes hash', md5(string_agg(indexname || ':' || md5(indexdef), ',' order by indexname)) from pg_indexes where schemaname = 'public' and indexname not in ('app_cloud_items_big_src_idx','app_cloud_items_recent_src_idx','app_cloud_items_size_idx','app_photo_words_item_idx','app_cloud_items_big_idx','app_cloud_items_recent_idx')
union all select 'read only transaction', current_setting('transaction_read_only');
