-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 해시 항목은 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: write migration applied = 예
-- expect: write function matches repository = 예
-- expect: write function invoker authenticated only = 예
-- expect: text helper present = 예
-- expect: app note limit is 100000 = 예
-- expect: write function grants = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261210150000') then '예' else '아니오' end as value
union all select 'write migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261128100000' and name='mcp_claude_write')=1 then '예' else '아니오' end
union all select 'write function matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and md5(prosrc)='9c81049a66e44744b3d9d40ec1bbcd50')=1 then '예' else '아니오' end
union all select 'write function invoker authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and not prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'text helper present',case when to_regprocedure('private.app_mcp_w_text(jsonb,text,integer,boolean)') is not null then '예' else '아니오' end
union all select 'app note limit is 100000',case when exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_notes') and conname='app_notes_raw_text_check' and pg_get_constraintdef(oid) like '%''note''%100000%') then '예' else '아니오' end
union all select 'write function grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)'));
