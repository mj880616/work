-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수 없음). 적용 뒤 예/아니오는 모두 예.
-- expect: history row = 예
-- expect: day lines function invoker authenticated only = 예
-- expect: scope helper definer authenticated only = 예
-- expect: no other overload = 예
-- expect: feature lock table still closed = 예
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261216210000' and name='day_lines')=1 then '예' else '아니오' end as value
union all select 'day lines function invoker authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_day_lines(date,text[])') and not prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'scope helper definer authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_day_lines_scope()') and prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'no other overload',case when (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname,p.proname) in (('public','app_day_lines'),('private','app_day_lines_scope')))=2 then '예' else '아니오' end
union all select 'feature lock table still closed',case when not has_table_privilege('authenticated','public.app_feature_locks','select') and not has_table_privilege('anon','public.app_feature_locks','select') then '예' else '아니오' end;
