-- SELECT only. 적용 뒤 SQL Editor에서 실행해 캡처한다. 예/아니오 항목은 모두 예, 'other cron jobs hash'는 precheck와 같은 값이어야 한다.
-- 'other cron jobs hash'는 기대 주석 없이 둔다: 승인형 workflow가 사전 값과 같은지 본다.
-- 다음 날(04:13 KST 뒤) 볼 두 항목은 적용 직후엔 값이 정해지지 않으므로 기록만 한다.
-- expect: prune ran ok (next day) = 기록
-- expect: rows past cutoff = 0
select 'prune job 1' as item, case when (select count(*) from cron.job where jobname = 'web2_old_logs_prune') = 1 then '예' else '아니오' end as value
union all select 'prune job schedule 19:13 UTC active', case when exists (select 1 from cron.job where jobname = 'web2_old_logs_prune'
  and schedule = '13 19 * * *' and active) then '예' else '아니오' end
-- 명령 글자는 md5로 비교한다. md5('select private.app_old_logs_prune()')
union all select 'prune job command', case when exists (select 1 from cron.job where jobname = 'web2_old_logs_prune'
  and md5(command) = md5('select private.app_old_logs_prune()')) then '예' else '아니오' end
union all select 'prune function present', case when to_regprocedure('private.app_old_logs_prune()') is not null then '예' else '아니오' end
union all select 'prune function not callable by API roles', case when to_regprocedure('private.app_old_logs_prune()') is not null
  and not has_function_privilege('anon', 'private.app_old_logs_prune()', 'execute')
  and not has_function_privilege('authenticated', 'private.app_old_logs_prune()', 'execute') then '예' else '아니오' end
union all select 'migration recorded', case when (select count(*) from supabase_migrations.schema_migrations
  where version = '20261213130000' and name = 'olddata_logs_retention') = 1 then '예' else '아니오' end
union all select 'other cron jobs hash', coalesce((select md5(string_agg(jobid::text || ':' || jobname || ':' || schedule || ':' || active::text || ':' || md5(command), ',' order by jobid))
  from cron.job where jobname is distinct from 'web2_old_logs_prune'), 'none')
union all select 'rows past cutoff', (
    (select count(*) from public.app_push_log where sent_at < now() - interval '180 days')
  + (select count(*) from public.app_ai_usage_events where created_at < now() - interval '13 months')
  + (select count(*) from public.app_library_move_log where created_at < now() - interval '180 days')
  + (select count(*) from public.app_phone_trash_log where trashed_at < now() - interval '180 days' and not keep)
  + (select count(*) from public.app_mcp_read_log where called_at < now() - interval '180 days'))::text
-- 다음 날(04:13 KST 뒤) 다시 보면 좋은 것: 정리 예약이 한 번 돌았는가(성공).
union all select 'prune ran ok (next day)', case when exists (select 1 from cron.job_run_details d join cron.job j on j.jobid = d.jobid
  where j.jobname = 'web2_old_logs_prune' and d.status = 'succeeded') then '예' else '아니오(첫 실행 전이면 정상)' end;
