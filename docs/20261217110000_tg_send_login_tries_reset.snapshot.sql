-- SELECT only. Save before apply. migration 기록과 로그인 시도 칸의 개수 분포만(줄 내용 없음).
select 'history' as kind,version as name,name as definition from supabase_migrations.schema_migrations where version in ('20261215030000','20261217110000')
union all select 'tries',status||':'||coalesce(login_day::text,'none'),login_tries::text||'x'||count(*)::text from public.app_tg_send_sessions group by status,login_day,login_tries
order by 1,2,3;
