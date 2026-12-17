-- SELECT only. Run before dry-run/apply. migration 기록과 줄 개수만 읽는다(줄 id·작업공간 id·이름·암호문 없음).
-- expect: new migration absent = 예
-- expect: tg send db migration applied = 예
-- expect: rows to reset at most one = 예
-- expect: rows to reset = 기록
-- expect: connected rows = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261217110000') then '예' else '아니오' end as value
union all select 'tg send db migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261215030000' and name='tg_send_db')=1 then '예' else '아니오' end
union all select 'rows to reset at most one',case when (select count(*) from public.app_tg_send_sessions s where s.status='off' and s.login_day=date '2026-12-17' and s.login_tries=5)<=1 then '예' else '아니오' end
union all select 'rows to reset',(select count(*) from public.app_tg_send_sessions s where s.status='off' and s.login_day=date '2026-12-17' and s.login_tries=5)::text
union all select 'connected rows',(select count(*) from public.app_tg_send_sessions s where s.status='connected')::text;
