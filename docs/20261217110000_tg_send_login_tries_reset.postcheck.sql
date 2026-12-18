-- SELECT only. migration 기록과 줄 개수만 읽는다. 적용 뒤 예/아니오는 모두 예, 개수는 사전 확인과 대조(connected rows 같음).
-- expect: history row = 예
-- expect: no off row left at five for the day = 예
-- expect: tries check constraint kept = 예
-- expect: connected rows = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261217110000' and name='tg_send_login_tries_reset')=1 then '예' else '아니오' end as value
union all select 'no off row left at five for the day',case when not exists(select 1 from public.app_tg_send_sessions s where s.status='off' and s.login_day=date '2026-12-17' and s.login_tries=5) then '예' else '아니오' end
union all select 'tries check constraint kept',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_tg_send_sessions') and conname='app_tg_send_sessions_tries_check')=1 then '예' else '아니오' end
union all select 'connected rows',(select count(*) from public.app_tg_send_sessions s where s.status='connected')::text;
