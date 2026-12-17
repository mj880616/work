-- SELECT only. 적용 전 저장(캡처). 카탈로그와 migration 기록만: 다시 만들 색인 4개의 정의·크기, 지울 옛 백업 사본의 크기.
-- 색인은 같은 정의로 다시 만들 뿐이라 되돌릴 것이 없다. 옛 백업 사본은 되살리지 않는다(사용자 결정).
select 'index' as kind, indexname as name, indexdef || ' /size=' || (pg_relation_size(to_regclass('public.' || indexname)) / 1024)::text || 'KB' as definition from pg_indexes
 where schemaname = 'public' and indexname in ('app_cloud_items_recent_src_idx', 'app_cloud_items_big_src_idx', 'app_cloud_items_pkey', 'app_photo_words_unique')
union all select 'old backup', 'ops_backup.onedrive_photos_taken_fix_20261029', (pg_total_relation_size(c.oid) / 1024)::text || 'KB'
  from pg_class c where c.oid = to_regclass('ops_backup.onedrive_photos_taken_fix_20261029')
union all select 'history', version, name from supabase_migrations.schema_migrations where version = '20261217140000'
order by 1, 2;
