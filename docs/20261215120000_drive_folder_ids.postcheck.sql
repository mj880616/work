-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 행·폴더 id 없음). 적용 뒤 예/아니오는 모두 예, 권한·정책 값은 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: four id columns nullable text = 예
-- expect: id shape check present = 예
-- expect: lock table rls on = 예
-- expect: lock table has no policies = 예
-- expect: lock table closed to api roles = 예
-- expect: lock functions definer with fixed search path = 예
-- expect: lock functions service role only = 예
-- expect: settings grants = 기록
-- expect: settings policies hash = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261215120000' and name='drive_folder_ids')=1 then '예' else '아니오' end as value
union all select 'four id columns nullable text',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_drive_settings') and not attisdropped and attname in ('backup_folder_id','read_copy_folder_id','ledger_backup_folder_id','edit_backup_folder_id') and atttypid='text'::regtype and not attnotnull)=4 then '예' else '아니오' end
union all select 'id shape check present',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_drive_settings') and conname='app_drive_settings_app_folder_ids_check' and contype='c')=1 then '예' else '아니오' end
union all select 'lock table rls on',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_drive_folder_locks')) then '예' else '아니오' end
union all select 'lock table has no policies',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_drive_folder_locks'))=0 then '예' else '아니오' end
union all select 'lock table closed to api roles',case when (select count(*) from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['select','insert','update','delete']) p where has_table_privilege(r,'public.app_drive_folder_locks',p))=0 then '예' else '아니오' end
union all select 'lock functions definer with fixed search path',case when (select count(*) from pg_proc where oid in (to_regprocedure('public.app_drive_folder_lock_take(uuid,text,integer)'),to_regprocedure('public.app_drive_folder_lock_free(uuid,text,uuid)')) and prosecdef and proconfig=array['search_path=""'])=2 then '예' else '아니오' end
union all select 'lock functions service role only',case when (select count(*) from pg_proc where oid in (to_regprocedure('public.app_drive_folder_lock_take(uuid,text,integer)'),to_regprocedure('public.app_drive_folder_lock_free(uuid,text,uuid)')) and has_function_privilege('service_role',oid,'execute') and not has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and coalesce(proacl::text,'') !~ '(^|[{,])=X' and proacl is not null)=2 then '예' else '아니오' end
union all select 'settings grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_drive_settings'))
union all select 'settings policies hash',(select md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_drive_settings'));
