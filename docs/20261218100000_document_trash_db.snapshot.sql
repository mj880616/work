-- SELECT only. 적용 전에 저장. 바꾸는 함수 3개의 정의 해시와 자료 표의 권한·정책·트리거·색인을 기록한다(되돌린 뒤 같은지 대조). 앱 표 행은 읽지 않는다.
select 'function' as kind,p.oid::regprocedure::text as name,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc) as definition
  from pg_proc p where p.oid in (to_regprocedure('public.app_trash_list(text)'),to_regprocedure('public.app_trash_restore(text,uuid)'),to_regprocedure('public.app_trash_purge(text,uuid)'),to_regprocedure('private.app_trash_document_before_delete()'))
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'')
  from pg_policy where polrelid=to_regclass('public.app_documents')
union all select 'trigger',tgname::text,md5(pg_get_triggerdef(oid)) from pg_trigger where tgrelid=to_regclass('public.app_documents') and not tgisinternal
union all select 'index',indexrelid::regclass::text,md5(pg_get_indexdef(indexrelid)) from pg_index where indrelid=to_regclass('public.app_documents')
union all select 'owner RLS grants',relname,relowner::regrole::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none')
  from pg_class where oid=to_regclass('public.app_documents')
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261217150000','20261217160000','20261218100000')
order by 1,2,3;
