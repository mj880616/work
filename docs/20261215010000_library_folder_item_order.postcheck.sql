-- SELECT only. Run after apply. 모든 항목이 예.
-- expect: history row present = 예
-- expect: item_sort column nullable text with manual check = 예
-- expect: items sort_order column nullable bigint = 예
-- expect: reset trigger on insert or folder change, invoker function without execute = 예
-- expect: order function: definer, empty search_path, no anon or PUBLIC execute = 예
-- expect: order function: authenticated only = 예
-- expect: no write privilege on new columns, none for anon = 예
-- expect: folders and items RLS on and no anon or PUBLIC = 예
select 'history row present' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261215010000' and name='library_folder_item_order')=1 then '예' else '아니오' end as value
union all select 'item_sort column nullable text with manual check',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_library_folders') and attname='item_sort' and not attisdropped and atttypid='text'::regtype and not attnotnull)
  and (select count(*) from pg_constraint where conrelid=to_regclass('public.app_library_folders') and conname='app_library_folders_item_sort_check' and contype='c' and convalidated)=1 then '예' else '아니오' end
union all select 'items sort_order column nullable bigint',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_library_folder_items') and attname='sort_order' and not attisdropped and atttypid='int8'::regtype and not attnotnull) then '예' else '아니오' end
union all select 'reset trigger on insert or folder change, invoker function without execute',case when (select count(*) from pg_trigger where tgrelid=to_regclass('public.app_library_folder_items') and tgname='app_library_folder_items_order_reset' and tgenabled='O' and not tgisinternal)=1
  and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_library_folder_items_order_reset()') and not prosecdef and proconfig=array['search_path=""'])
  and not has_function_privilege('authenticated','private.app_library_folder_items_order_reset()','execute')
  and not has_function_privilege('anon','private.app_library_folder_items_order_reset()','execute') then '예' else '아니오' end
union all select 'order function: definer, empty search_path, no anon or PUBLIC execute',case when exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.app_library_folder_order(uuid,boolean,jsonb)') and p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute') and coalesce(p.proacl::text,'') !~ '(^|[{,])=') then '예' else '아니오' end
union all select 'order function: authenticated only',case when has_function_privilege('authenticated','public.app_library_folder_order(uuid,boolean,jsonb)','execute') and not has_function_privilege('service_role','public.app_library_folder_order(uuid,boolean,jsonb)','execute') then '예' else '아니오' end
union all select 'no write privilege on new columns, none for anon',case when not has_column_privilege('authenticated','public.app_library_folders','item_sort','insert,update')
  and not has_column_privilege('authenticated','public.app_library_folder_items','sort_order','insert,update')
  and not has_any_column_privilege('anon','public.app_library_folders','select,insert,update,references')
  and not has_any_column_privilege('anon','public.app_library_folder_items','select,insert,update,references') then '예' else '아니오' end
union all select 'folders and items RLS on and no anon or PUBLIC',case when (select count(*) from pg_class where oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')) and relrowsecurity)=2
  and not exists(select 1 from pg_class where oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')) and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end;
