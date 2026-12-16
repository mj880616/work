-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄 없음). 적용 뒤 모두 예.
-- expect: history row = 예
-- expect: RLS on with one signed-in read policy = 예
-- expect: authenticated select only = 예
-- expect: no anon or service_role = 예
-- expect: no function or extension = 예
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261212160000' and name='food_ref')=1 then '예' else '아니오' end as value
union all select 'RLS on with one signed-in read policy',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_food_ref'))
    and (select count(*) from pg_policy where polrelid=to_regclass('public.app_food_ref'))=1
    and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_food_ref') and polcmd='r' and polroles=array[to_regrole('authenticated')::oid]
      and pg_get_expr(polqual,polrelid) like '%auth.uid()%' and pg_get_expr(polqual,polrelid) like '%IS NOT NULL%') then '예' else '아니오' end
union all select 'authenticated select only',case when has_table_privilege('authenticated','public.app_food_ref','select')
    and not has_table_privilege('authenticated','public.app_food_ref','insert,update,delete,truncate,references,trigger')
    and not has_any_column_privilege('authenticated','public.app_food_ref','insert,update,references') then '예' else '아니오' end
union all select 'no anon or service_role',case when not has_table_privilege('anon','public.app_food_ref','select,insert,update,delete,truncate')
    and not has_any_column_privilege('anon','public.app_food_ref','select,insert,update')
    and not has_table_privilege('service_role','public.app_food_ref','select,insert,update,delete,truncate')
    and not has_any_column_privilege('service_role','public.app_food_ref','select,insert,update') then '예' else '아니오' end
union all select 'no function or extension',case when not exists(select 1 from pg_depend d join pg_extension e on e.oid=d.refobjid where d.objid=to_regclass('public.app_food_ref')::oid)
    and not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_food_ref') and not tgisinternal) then '예' else '아니오' end;
