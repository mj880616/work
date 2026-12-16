-- SELECT only. SQL Editor에서 적용 전에 실행해 캡처한다. 카탈로그·cron 예약 표·migration 기록·대상 표의 '기간 지난 줄 수'만 읽는다(줄 내용은 읽지 않음).
-- expect: pg_cron ready = 예
-- expect: cron timezone UTC = 예
-- expect: private schema present = 예
-- expect: prune function absent = 예
-- expect: prune job absent = 예
-- expect: new migration absent = 예
-- expect: target tables present = 예
-- expect: phone trash keep column = 예
-- expect: rows past cutoff = 0
-- expect: past cutoff push_log = 0
-- expect: past cutoff ai_usage = 0
-- expect: past cutoff library_move = 0
-- expect: past cutoff phone_trash = 0
-- expect: past cutoff mcp_read = 0
-- expect: other cron jobs hash = 기록
-- 기간 지난 줄이 0이 아니면 적용하지 말고 멈춘다(백업 snapshot을 먼저 만든다). 줄 수는 표마다 따로 아래 'past cutoff' 줄로 본다.
select 'pg_cron ready' as item, case when to_regprocedure('cron.schedule(text,text,text)') is not null
  and to_regprocedure('cron.unschedule(text)') is not null then '예' else '아니오' end as value
union all select 'cron timezone UTC', case when coalesce(current_setting('cron.timezone', true), '') in ('GMT', 'UTC', 'Etc/UTC') then '예' else '아니오' end
union all select 'private schema present', case when to_regnamespace('private') is not null then '예' else '아니오' end
union all select 'prune function absent', case when to_regprocedure('private.app_old_logs_prune()') is null then '예' else '아니오' end
union all select 'prune job absent', case when not exists (select 1 from cron.job where jobname = 'web2_old_logs_prune') then '예' else '아니오' end
union all select 'new migration absent', case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261213130000') then '예' else '아니오' end
union all select 'target tables present', case when to_regclass('public.app_push_log') is not null and to_regclass('public.app_ai_usage_events') is not null
  and to_regclass('public.app_library_move_log') is not null and to_regclass('public.app_phone_trash_log') is not null
  and to_regclass('public.app_mcp_read_log') is not null then '예' else '아니오' end
union all select 'phone trash keep column', case when (select count(*) from pg_attribute where attrelid = to_regclass('public.app_phone_trash_log') and attname = 'keep' and not attisdropped) = 1 then '예' else '아니오' end
union all select 'rows past cutoff', (
    (select count(*) from public.app_push_log where sent_at < now() - interval '180 days')
  + (select count(*) from public.app_ai_usage_events where created_at < now() - interval '13 months')
  + (select count(*) from public.app_library_move_log where created_at < now() - interval '180 days')
  + (select count(*) from public.app_phone_trash_log where trashed_at < now() - interval '180 days' and not keep)
  + (select count(*) from public.app_mcp_read_log where called_at < now() - interval '180 days'))::text
union all select 'past cutoff push_log', (select count(*) from public.app_push_log where sent_at < now() - interval '180 days')::text
union all select 'past cutoff ai_usage', (select count(*) from public.app_ai_usage_events where created_at < now() - interval '13 months')::text
union all select 'past cutoff library_move', (select count(*) from public.app_library_move_log where created_at < now() - interval '180 days')::text
union all select 'past cutoff phone_trash', (select count(*) from public.app_phone_trash_log where trashed_at < now() - interval '180 days' and not keep)::text
union all select 'past cutoff mcp_read', (select count(*) from public.app_mcp_read_log where called_at < now() - interval '180 days')::text
union all select 'other cron jobs hash', coalesce((select md5(string_agg(jobid::text || ':' || jobname || ':' || schedule || ':' || active::text || ':' || md5(command), ',' order by jobid))
  from cron.job where jobname is distinct from 'web2_old_logs_prune'), 'none');
