-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄 없음). 적용 뒤 모두 예.
-- expect: history row = 예
-- expect: three tables RLS on with one owner policy each = 예
-- expect: authenticated column grants as designed = 예
-- expect: no anon or service_role = 예
-- expect: functions invoker with empty search_path = 예
-- expect: three triggers enabled = 예
-- expect: no new extension = 예
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261212110000' and name='repeat_tracks')=1 then '예' else '아니오' end as value
union all select 'three tables RLS on with one owner policy each',case when (select count(*) from pg_class c where c.oid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')) and c.relrowsecurity
    and (select count(*) from pg_policy p where p.polrelid=c.oid)=1
    and exists(select 1 from pg_policy p where p.polrelid=c.oid and p.polroles=array[to_regrole('authenticated')::oid] and pg_get_expr(p.polqual,p.polrelid) like '%app_is_workspace_owner%' and pg_get_expr(p.polwithcheck,p.polrelid) like '%app_is_workspace_owner%'))=3 then '예' else '아니오' end
union all select 'authenticated column grants as designed',case when has_table_privilege('authenticated','public.app_repeat_tracks','select') and not has_table_privilege('authenticated','public.app_repeat_tracks','insert,update,delete,truncate')
    and has_column_privilege('authenticated','public.app_repeat_tracks','name','insert') and has_column_privilege('authenticated','public.app_repeat_tracks','archived_at','update') and not has_column_privilege('authenticated','public.app_repeat_tracks','shape','update')
    and has_table_privilege('authenticated','public.app_repeat_checks','select,delete') and not has_table_privilege('authenticated','public.app_repeat_checks','insert,update,truncate')
    and has_column_privilege('authenticated','public.app_repeat_checks','day','insert') and not has_column_privilege('authenticated','public.app_repeat_checks','day','update')
    and has_table_privilege('authenticated','public.app_repeat_entries','select') and not has_table_privilege('authenticated','public.app_repeat_entries','insert,update,delete,truncate')
    and has_column_privilege('authenticated','public.app_repeat_entries','data','update') and not has_column_privilege('authenticated','public.app_repeat_entries','source','insert') and not has_column_privilege('authenticated','public.app_repeat_entries','track_id','update')
    and not has_column_privilege('authenticated','public.app_repeat_entries','updated_at','update') then '예' else '아니오' end
union all select 'no anon or service_role',case when (select count(*) from unnest(array['public.app_repeat_tracks','public.app_repeat_checks','public.app_repeat_entries']) t(n)
    where has_table_privilege('anon',t.n,'select,insert,update,delete') or has_any_column_privilege('anon',t.n,'select,insert,update')
       or has_table_privilege('service_role',t.n,'select,insert,update,delete') or has_any_column_privilege('service_role',t.n,'select,insert,update'))=0 then '예' else '아니오' end
union all select 'functions invoker with empty search_path',case when (select count(*) from pg_proc where oid in (to_regprocedure('private.app_repeat_data_ok(text,jsonb)'),to_regprocedure('private.app_repeat_entry_before()'),to_regprocedure('private.app_repeat_touch()'))
    and not prosecdef and proconfig=array['search_path=""'] and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=3 then '예' else '아니오' end
union all select 'three triggers enabled',case when (select count(*) from pg_trigger where tgenabled='O' and tgname in ('app_repeat_entries_before','app_repeat_tracks_touch','app_repeat_checks_touch'))=3 then '예' else '아니오' end
union all select 'no new extension',case when not exists(select 1 from pg_depend d join pg_extension e on e.oid=d.refobjid where d.objid in (to_regclass('public.app_repeat_tracks')::oid,to_regclass('public.app_repeat_checks')::oid,to_regclass('public.app_repeat_entries')::oid)) then '예' else '아니오' end;
