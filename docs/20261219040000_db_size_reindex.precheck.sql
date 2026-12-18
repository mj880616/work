-- SELECT only. SQL Editor에서 적용 전에 실행해 캡처한다. 카탈로그·크기·migration 기록만 읽는다(앱 표 내용은 읽지 않음).
-- expect: new migration absent = 예
-- expect: four index definitions as expected = 예
-- expect: indexes and tables within size limit = 예
-- expect: no invalid index on the two tables = 예
-- expect: old backup absent or as expected = 예
-- expect: database size MB = 기록
-- expect: four indexes MB = 기록
-- expect: old backup KB = 기록
-- expect: other public indexes hash = 기록
-- expect: read only transaction = 기록(on이면 migration 머리글의 대체 조각을 쓴다)
select 'new migration absent' as item, case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261219040000') then '예' else '아니오' end as value
union all select 'four index definitions as expected', case when
  pg_get_indexdef(to_regclass('public.app_cloud_items_recent_src_idx')) = 'CREATE INDEX app_cloud_items_recent_src_idx ON public.app_cloud_items USING btree (workspace_id, source, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
  and pg_get_indexdef(to_regclass('public.app_cloud_items_big_src_idx')) = 'CREATE INDEX app_cloud_items_big_src_idx ON public.app_cloud_items USING btree (workspace_id, source, size_bytes DESC NULLS LAST, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
  and pg_get_indexdef(to_regclass('public.app_cloud_items_pkey')) = 'CREATE UNIQUE INDEX app_cloud_items_pkey ON public.app_cloud_items USING btree (workspace_id, source, item_id)'
  and pg_get_indexdef(to_regclass('public.app_photo_words_unique')) = 'CREATE UNIQUE INDEX app_photo_words_unique ON public.app_photo_words USING btree (workspace_id, source, item_key, word)'
  then '예' else '아니오' end
union all select 'indexes and tables within size limit', case when
  (select max(pg_relation_size(to_regclass(n))) from unnest(array['public.app_cloud_items_recent_src_idx', 'public.app_cloud_items_big_src_idx', 'public.app_cloud_items_pkey', 'public.app_photo_words_unique']) n) <= 100 * 1048576
  and pg_total_relation_size(to_regclass('public.app_cloud_items')) <= 300 * 1048576
  and pg_total_relation_size(to_regclass('public.app_photo_words')) <= 300 * 1048576 then '예' else '아니오' end
union all select 'no invalid index on the two tables', case when not exists (select 1 from pg_index i
  where i.indrelid in (to_regclass('public.app_cloud_items'), to_regclass('public.app_photo_words')) and not (i.indisvalid and i.indisready and i.indislive)) then '예' else '아니오' end
union all select 'old backup absent or as expected', case when to_regclass('ops_backup.onedrive_photos_taken_fix_20261029') is null
  or ((select relkind from pg_class where oid = to_regclass('ops_backup.onedrive_photos_taken_fix_20261029')) = 'r'
      and pg_total_relation_size(to_regclass('ops_backup.onedrive_photos_taken_fix_20261029')) <= 10 * 1048576) then '예' else '아니오' end
union all select 'database size MB', (pg_database_size(current_database()) / 1048576)::text
union all select 'four indexes MB', (select string_agg(split_part(n, '.', 2) || '=' || round(pg_relation_size(to_regclass(n)) / 1048576.0, 1)::text, ' ' order by n)
  from unnest(array['public.app_cloud_items_recent_src_idx', 'public.app_cloud_items_big_src_idx', 'public.app_cloud_items_pkey', 'public.app_photo_words_unique']) n)
union all select 'old backup KB', coalesce((pg_total_relation_size(to_regclass('ops_backup.onedrive_photos_taken_fix_20261029')) / 1024)::text, '없음')
union all select 'other public indexes hash', md5(string_agg(indexname || ':' || md5(indexdef), ',' order by indexname))
  from pg_indexes where schemaname = 'public'
union all select 'read only transaction', current_setting('transaction_read_only');
