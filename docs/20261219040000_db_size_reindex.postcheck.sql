-- SELECT only. 조각 6 뒤 SQL Editor에서 실행해 캡처한다. 예/아니오 항목은 모두 예, 'other public indexes hash'는 precheck와 같은 값이어야 한다(정의가 같으니).
-- 'database size MB'·'four indexes MB'는 precheck 값과 비교해 줄어든 만큼을 보고에 적는다.
-- expect: database size MB = 기록
-- expect: four indexes MB = 기록
select 'migration recorded' as item, case when (select count(*) from supabase_migrations.schema_migrations
  where version = '20261219040000' and name = 'db_size_reindex') = 1 then '예' else '아니오' end as value
union all select 'old backup gone', case when to_regclass('ops_backup.onedrive_photos_taken_fix_20261029') is null then '예' else '아니오' end
union all select 'four index definitions as expected', case when
  pg_get_indexdef(to_regclass('public.app_cloud_items_recent_src_idx')) = 'CREATE INDEX app_cloud_items_recent_src_idx ON public.app_cloud_items USING btree (workspace_id, source, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
  and pg_get_indexdef(to_regclass('public.app_cloud_items_big_src_idx')) = 'CREATE INDEX app_cloud_items_big_src_idx ON public.app_cloud_items USING btree (workspace_id, source, size_bytes DESC NULLS LAST, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
  and pg_get_indexdef(to_regclass('public.app_cloud_items_pkey')) = 'CREATE UNIQUE INDEX app_cloud_items_pkey ON public.app_cloud_items USING btree (workspace_id, source, item_id)'
  and pg_get_indexdef(to_regclass('public.app_photo_words_unique')) = 'CREATE UNIQUE INDEX app_photo_words_unique ON public.app_photo_words USING btree (workspace_id, source, item_key, word)'
  then '예' else '아니오' end
union all select 'key and unique constraints kept', case when exists (select 1 from pg_constraint c where c.conname = 'app_cloud_items_pkey' and c.contype = 'p' and c.conindid = to_regclass('public.app_cloud_items_pkey'))
  and exists (select 1 from pg_constraint c where c.conname = 'app_photo_words_unique' and c.contype = 'u' and c.conindid = to_regclass('public.app_photo_words_unique')) then '예' else '아니오' end
union all select 'no invalid index on the two tables', case when not exists (select 1 from pg_index i
  where i.indrelid in (to_regclass('public.app_cloud_items'), to_regclass('public.app_photo_words')) and not (i.indisvalid and i.indisready and i.indislive)) then '예' else '아니오' end
union all select 'database size MB', (pg_database_size(current_database()) / 1048576)::text
union all select 'four indexes MB', (select string_agg(split_part(n, '.', 2) || '=' || round(pg_relation_size(to_regclass(n)) / 1048576.0, 1)::text, ' ' order by n)
  from unnest(array['public.app_cloud_items_recent_src_idx', 'public.app_cloud_items_big_src_idx', 'public.app_cloud_items_pkey', 'public.app_photo_words_unique']) n)
union all select 'other public indexes hash', md5(string_agg(indexname || ':' || md5(indexdef), ',' order by indexname))
  from pg_indexes where schemaname = 'public';
