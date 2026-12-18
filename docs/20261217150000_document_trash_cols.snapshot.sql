-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 자료실 자료 표의 칸·정책·트리거·권한과, 이 표를 읽는 함수의 정의 해시를 기록한다(되돌린 뒤 같은지 대조).
select 'column' as kind,c.relname||'.'||a.attname as name,format_type(a.atttypid,a.atttypmod)||':required='||a.attnotnull::text||':default='||a.atthasdef::text||':acl='||coalesce(a.attacl::text,'none') as definition
  from pg_attribute a join pg_class c on c.oid=a.attrelid where a.attrelid=to_regclass('public.app_documents') and a.attnum>0 and not a.attisdropped
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'')
  from pg_policy where polrelid=to_regclass('public.app_documents')
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text||':'||tgtype::text||':'||tgfoid::regprocedure::text
  from pg_trigger where tgrelid=to_regclass('public.app_documents') and not tgisinternal
union all select 'owner RLS grants',relname,relowner::regrole::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none')
  from pg_class where oid=to_regclass('public.app_documents')
union all select 'function',p.oid::regprocedure::text,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prosrc ~ 'app_documents([^a-z0-9_]|$)'
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261115120000','20261217150000')
order by 1,2,3;
