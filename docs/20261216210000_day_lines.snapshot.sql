-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 새로 만드는 두 함수의 있음·없음과 migration 기록을 남긴다(되돌린 뒤 같은지 대조).
select 'function' as kind,n.nspname||'.'||p.proname as name,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default') as definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname,p.proname) in (('public','app_day_lines'),('private','app_day_lines_scope'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261120090000','20261216210000')
order by 1,2,3;
