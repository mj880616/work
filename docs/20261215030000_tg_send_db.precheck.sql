-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 권한 항목은 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: folder id migration applied = 예
-- expect: bargaining migration applied = 예
-- expect: bundle tool list matches repository = 예
-- expect: bundle router matches repository = 예
-- expect: write tools function matches repository = 예
-- expect: feature check has bargaining without tg_send = 예
-- expect: write log checks without tg tools = 예
-- expect: new tables absent = 예
-- expect: new functions absent = 예
-- expect: write gate and log helpers present = 예
-- expect: write tools grants = 기록
-- expect: bundle router grants = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261215030000') then '예' else '아니오' end as value
union all select 'folder id migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261214150000' and name='mcp_note_folder_id')=1 then '예' else '아니오' end
union all select 'bargaining migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261214100000' and name='bargaining_cases')=1 then '예' else '아니오' end
union all select 'bundle tool list matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_write_ext_tools()') and not prosecdef and md5(prosrc)='13578dab7e4b52d2f8bd96933e69303e')=1 then '예' else '아니오' end
union all select 'bundle router matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_write_ext(text,jsonb)') and not prosecdef and md5(prosrc)='a9537b52aac4e00081a091d72e12bcd1')=1 then '예' else '아니오' end
union all select 'write tools function matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write_tools()') and not prosecdef and md5(prosrc)='bf8ef348bf052e6e9dd1ad34787f2be1')=1 then '예' else '아니오' end
union all select 'feature check has bargaining without tg_send',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_operator_features') and conname='app_operator_features_feature_check' and pg_get_constraintdef(oid) ~ '''bargaining''' and pg_get_constraintdef(oid) !~ '''tg_send''')=1 then '예' else '아니오' end
union all select 'write log checks without tg tools',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_mcp_write_log') and conname in ('app_mcp_write_log_tool_check','app_mcp_write_log_kind_check','app_mcp_write_log_action_check') and pg_get_constraintdef(oid) !~ 'tg_')=3 then '예' else '아니오' end
union all select 'new tables absent',case when to_regclass('public.app_tg_send_sessions') is null and to_regclass('public.app_tg_send_candidates') is null and to_regclass('public.app_tg_sends') is null and to_regclass('public.app_tg_send_items') is null then '예' else '아니오' end
union all select 'new functions absent',case when (select count(*) from unnest(array['private.app_tg_send_ready(uuid,boolean)','private.app_tg_send_enqueue(uuid,text,bigint[])','private.app_tg_w_date(jsonb,text)','private.app_mcp_w_tg_find(jsonb)','private.app_mcp_w_tg_send(jsonb)','private.app_mcp_w_tg_sends_list(jsonb)','public.app_tg_send_login_check()','private.app_tg_send_my_ws()','private.app_tg_send_user_ws(uuid)','public.app_tg_send_session_get(uuid)','public.app_tg_send_login_start(uuid)','public.app_tg_send_login_pending(uuid,text,text)','public.app_tg_send_connect(uuid,text,bigint,text)','public.app_tg_send_disconnect(uuid)','public.app_tg_send_session_lost(uuid)','private.app_tg_send_find_ws(uuid)','public.app_tg_send_find_open(uuid)','public.app_tg_send_candidates_put(uuid,jsonb)','public.app_tg_send_claim(uuid)','public.app_tg_send_item_done(uuid,text,text,text,bigint)','public.app_tg_send_finish(uuid,text,text)']) f where to_regprocedure(f) is not null)=0 then '예' else '아니오' end
union all select 'write gate and log helpers present',case when to_regprocedure('private.app_mcp_write_gate(text)') is not null and to_regprocedure('private.app_mcp_write_note(uuid,text,text,uuid,date,text,jsonb,integer,integer,timestamptz)') is not null and to_regprocedure('private.app_workspace_has_feature(uuid,text)') is not null and to_regprocedure('private.app_is_workspace_owner(uuid)') is not null then '예' else '아니오' end
union all select 'write tools grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_mcp_write_tools()'))
union all select 'bundle router grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_mcp_write_ext(text,jsonb)'));
