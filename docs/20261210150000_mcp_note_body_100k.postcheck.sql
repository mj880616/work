-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수 없음). 적용 뒤 예/아니오는 모두 예, 권한 값은 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: write function is new text = 예
-- expect: write function invoker authenticated only = 예
-- expect: note limit 100000 in write function = 예
-- expect: write function grants = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261210150000' and name='mcp_note_body_100k')=1 then '예' else '아니오' end as value
union all select 'write function is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and md5(prosrc)='bed2ad63fe7a52114965094aa673c67d')=1 then '예' else '아니오' end
union all select 'write function invoker authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and not prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'note limit 100000 in write function',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and prosrc like '%''body'', 100000, true%' and prosrc like '%then 100000 else 20000 end%' and prosrc like '%then 410000 else 60000 end%')=1 then '예' else '아니오' end
union all select 'write function grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)'));
