-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수 없음). 적용 뒤 예/아니오는 모두 예, 권한 값은 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: org status function is new text = 예
-- expect: org status function invoker authenticated only = 예
-- expect: now paragraph read in org status = 예
-- expect: org status function grants = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261216090000' and name='org_now_mcp_read')=1 then '예' else '아니오' end as value
union all select 'org status function is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_org_status(text)') and md5(prosrc)='af822d7d4a1230bdc48d8736a125b928')=1 then '예' else '아니오' end
union all select 'org status function invoker authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_org_status(text)') and not prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'now paragraph read in org status',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_org_status(text)') and prosrc like '%left join public.app_org_key_people_briefs b on b.organization_id = o.id and b.workspace_id = v_ws%' and prosrc like '%''summary_from'', s.src%')=1 then '예' else '아니오' end
union all select 'org status function grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_mcp_org_status(text)'));
