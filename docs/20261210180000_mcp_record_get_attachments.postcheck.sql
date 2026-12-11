-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수 없음). 적용 뒤 예/아니오는 모두 예, 권한 값은 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: write function is new text = 예
-- expect: write function invoker authenticated only = 예
-- expect: record get returns attachments = 예
-- expect: write function grants = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261210180000' and name='mcp_record_get_attachments')=1 then '예' else '아니오' end as value
union all select 'write function is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and md5(prosrc)='4be521f3f734767ad2f92491f42029ba')=1 then '예' else '아니오' end
union all select 'write function invoker authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and not prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'record get returns attachments',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and prosrc like '%''attachments_total''%' and prosrc like '%''drive_file_id'', x.a ->> ''drive_file_id''%')=1 then '예' else '아니오' end
union all select 'write function grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)'));
