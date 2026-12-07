-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 지우기 함수의 정의 해시·권한을 기록한다(되돌린 뒤 같은지 대조: 본문 해시 e8f32b5ecdd8933ca542d1a6ea8b510c).
select 'function' as kind,p.oid::regprocedure::text as name,p.prosecdef::text||':'||coalesce(p.proconfig::text,'none')||':'||coalesce(p.proacl::text,'none')||':'||md5(p.prosrc) as definition
  from pg_proc p where p.oid=to_regprocedure('public.app_news_prune(timestamptz,integer)')
union all select 'history',version,name from supabase_migrations.schema_migrations where version in('20261120130000','20261122230000','20261207120000')
order by 1,2,3;
