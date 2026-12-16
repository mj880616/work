-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 이번에 바꾸는 함수(public.app_mcp_org_status)의 보안·설정·권한·정의 해시와 migration 기록을 남긴다(되돌린 뒤 같은지 대조).
select 'function' as kind,p.oid::regprocedure::text as name,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc) as definition
  from pg_proc p where p.oid=to_regprocedure('public.app_mcp_org_status(text)')
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261120090000','20261215230000','20261216090000')
order by 1,2,3;
