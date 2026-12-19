-- SELECT only. 적용 전 저장: 바꿀 색인 정의와 migration 기록만.
select 'index' as kind, indexname as name, indexdef as definition from pg_indexes
 where schemaname = 'public' and indexname in ('app_cloud_items_big_src_idx','app_cloud_items_recent_src_idx','app_cloud_items_size_idx','app_photo_words_item_idx','app_cloud_items_big_idx','app_cloud_items_recent_idx')
union all select 'history', version, name from supabase_migrations.schema_migrations where version = '20261219210000'
order by 1, 2;
