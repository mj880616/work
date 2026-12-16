-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록만 읽는다(앱 표의 행 값·행 수는 읽지 않는다).
-- 적용 전 기대: 모든 항목이 예.
-- expect: new migration absent = 예
-- expect: previous step applied = 예
-- expect: new columns trigger function absent = 예
-- expect: owner check function present = 예
-- expect: folders and items RLS on and no anon or PUBLIC = 예
-- expect: folders trash column present = 예
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261215010000') then '예' else '아니오' end as value
union all select 'previous step applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261126150000' and name='library_item_moved_at')=1
  and to_regclass('public.app_library_folders') is not null and to_regclass('public.app_library_folder_items') is not null then '예' else '아니오' end
union all select 'new columns trigger function absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_library_folders') and attname='item_sort' and not attisdropped)
  and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_library_folder_items') and attname='sort_order' and not attisdropped)
  and to_regprocedure('public.app_library_folder_order(uuid,boolean,jsonb)') is null
  and to_regprocedure('private.app_library_folder_items_order_reset()') is null
  and not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_library_folder_items') and tgname='app_library_folder_items_order_reset') then '예' else '아니오' end
union all select 'owner check function present',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then '예' else '아니오' end
union all select 'folders and items RLS on and no anon or PUBLIC',case when (select count(*) from pg_class where oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')) and relrowsecurity)=2
  and not exists(select 1 from pg_class where oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')) and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'folders trash column present',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_library_folders') and attname='deleted_at' and not attisdropped) then '예' else '아니오' end;
