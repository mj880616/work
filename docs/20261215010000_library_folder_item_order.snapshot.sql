-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows). 긴 정의는 md5·length로만 남긴다.
select 'column' as kind,c.relname||'.'||a.attname as name,format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(a.attacl::text,'none') as definition
  from pg_attribute a join pg_class c on c.oid=a.attrelid
  where a.attrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')) and a.attnum>0 and not a.attisdropped
union all select 'constraint',conname::text,md5(pg_get_constraintdef(oid))||':'||length(pg_get_constraintdef(oid))::text
  from pg_constraint where conrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items'))
union all select 'function',p.oid::regprocedure::text,p.prosecdef::text||':'||coalesce(p.proconfig::text,'none')||':'||coalesce(p.proacl::text,'none')||':'||md5(p.prosrc)
  from pg_proc p where p.oid in (to_regprocedure('public.app_library_folder_order(uuid,boolean,jsonb)'),to_regprocedure('private.app_library_folder_items_order_reset()'))
union all select 'table',c.relname::text,c.relrowsecurity::text||':'||c.relforcerowsecurity::text||':'||coalesce(c.relacl::text,'none')
  from pg_class c where c.oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items'))
union all select 'policy',c.relname||'.'||p.polname,p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||md5(coalesce(pg_get_expr(p.polqual,p.polrelid),'')||'|'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''))
  from pg_policy p join pg_class c on c.oid=p.polrelid where p.polrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items'))
union all select 'trigger',c.relname||'.'||t.tgname,t.tgenabled::text||':'||md5(pg_get_triggerdef(t.oid))
  from pg_trigger t join pg_class c on c.oid=t.tgrelid where t.tgrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')) and not t.tgisinternal
union all select 'history',version,name from supabase_migrations.schema_migrations where version in('20261126150000','20261215010000')
order by 1,2;
