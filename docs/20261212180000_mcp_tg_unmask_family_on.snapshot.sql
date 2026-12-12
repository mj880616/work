-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 바꾸는 함수(가림 도우미)의 보안·설정·권한·정의 해시와 migration 기록을 남긴다(되돌린 뒤 같은지 대조). 설정 표 개수는 사전·사후 확인에 있다.
select 'function' as kind,p.oid::regprocedure::text as name,p.prosecdef::text||':'||p.provolatile::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc) as definition
  from pg_proc p where p.oid=to_regprocedure('private.app_mcp_tg_mask(text)')
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261201153000','20261212180000')
order by 1,2,3;
