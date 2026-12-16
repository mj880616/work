-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 권한 항목은 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: mcp read migration applied = 예
-- expect: org now columns migration applied = 예
-- expect: org status function matches repository = 예
-- expect: org status function invoker authenticated only = 예
-- expect: now columns present = 예
-- expect: org status function grants = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261216090000') then '예' else '아니오' end as value
union all select 'mcp read migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261120090000' and name='mcp_claude_read')=1 then '예' else '아니오' end
union all select 'org now columns migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261215230000' and name='org_now_columns')=1 then '예' else '아니오' end
union all select 'org status function matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_org_status(text)') and md5(prosrc)='dee11895cbcc2bc12a0e01aace732059')=1 then '예' else '아니오' end
union all select 'org status function invoker authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_org_status(text)') and not prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'now columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and not attisdropped and attname in ('now_text','now_at','workspace_id','organization_id'))=4 then '예' else '아니오' end
union all select 'org status function grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_mcp_org_status(text)'));
