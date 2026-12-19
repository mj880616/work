begin;
-- 20261219210000_db_size_slim_indexes의 짝 되돌리기. SQL Editor(폰 경로 C) 전용. 옛 색인 4개를 같은 정의로 다시 만들고 작은 색인 2개와 기록 1행을 지운다. 자료는 건드리지 않는다.
-- DB가 약 48MB 다시 커지니 용량을 먼저 본다.
set local lock_timeout = '5s';
set local statement_timeout = '300s';
create index if not exists app_cloud_items_size_idx on public.app_cloud_items(workspace_id, size_bytes desc) where not is_folder and not trashed;
create index if not exists app_cloud_items_recent_src_idx on public.app_cloud_items(workspace_id, source, modified_at desc nulls last, item_id) where not is_folder and not trashed;
create index if not exists app_cloud_items_big_src_idx on public.app_cloud_items(workspace_id, source, size_bytes desc nulls last, modified_at desc nulls last, item_id) where not is_folder and not trashed;
create index if not exists app_photo_words_item_idx on public.app_photo_words(workspace_id, source, item_key);
drop index if exists public.app_cloud_items_big_idx;
drop index if exists public.app_cloud_items_recent_idx;
delete from supabase_migrations.schema_migrations where version = '20261219210000' and name = 'db_size_slim_indexes';
commit;
