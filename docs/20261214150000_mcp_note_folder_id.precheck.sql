-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 권한 항목은 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: open all migration applied = 예
-- expect: write function matches repository = 예
-- expect: write function invoker authenticated only = 예
-- expect: note folder table present = 예
-- expect: write function grants = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261214150000') then '예' else '아니오' end as value
union all select 'open all migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261212130000' and name='mcp_claude_open_all')=1 then '예' else '아니오' end
union all select 'write function matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and md5(prosrc)='110d07f9ffa893b211414f8273a203e2')=1 then '예' else '아니오' end
union all select 'write function invoker authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and not prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'note folder table present',case when to_regclass('public.app_note_folders') is not null then '예' else '아니오' end
union all select 'write function grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)'));
