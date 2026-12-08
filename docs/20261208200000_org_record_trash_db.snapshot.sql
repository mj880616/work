-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 조직 기록 세 표의 칸·정책·트리거·색인·권한과, 이번에 바꾸는 함수(휴지통 3개·Claude 되돌리기·트리거 함수)의 정의 해시를 기록한다(되돌린 뒤 같은지 대조).
select 'column' as kind,c.relname||'.'||a.attname as name,format_type(a.atttypid,a.atttypmod)||':required='||a.attnotnull::text||':default='||a.atthasdef::text||':acl='||coalesce(a.attacl::text,'none') as definition
  from pg_attribute a join pg_class c on c.oid=a.attrelid
 where a.attrelid in (to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline')) and a.attnum>0 and not a.attisdropped
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'')
  from pg_policy where polrelid in (to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text||':'||tgtype::text||':'||tgfoid::regprocedure::text
  from pg_trigger where tgrelid in (to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline')) and not tgisinternal
union all select 'index',i.indrelid::regclass::text||'.'||c.relname,md5(pg_get_indexdef(i.indexrelid))
  from pg_index i join pg_class c on c.oid=i.indexrelid where i.indrelid in (to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline'))
union all select 'owner RLS grants',relname,relowner::regrole::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none')
  from pg_class where oid in (to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline'))
union all select 'function',p.oid::regprocedure::text,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc)
  from pg_proc p where p.oid in (to_regprocedure('public.app_trash_list(text)'),to_regprocedure('public.app_trash_restore(text,uuid)'),to_regprocedure('public.app_trash_purge(text,uuid)'),to_regprocedure('public.app_mcp_write_undo(uuid)'),to_regprocedure('private.app_trash_org_record_before_delete()'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261028113000','20261128120000','20261208100000','20261208200000')
order by 1,2,3;
