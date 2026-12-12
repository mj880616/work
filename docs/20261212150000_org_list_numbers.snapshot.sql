-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
select 'column' as kind,a.attname::text as name,format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(a.attacl::text,'none') as definition
  from pg_attribute a where a.attrelid=to_regclass('public.app_suborganizations') and a.attnum>0 and not a.attisdropped
union all select 'constraint',conname::text,pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('public.app_suborganizations')
union all select 'function',p.oid::regprocedure::text,p.prosecdef::text||':'||coalesce(p.proconfig::text,'none')||':'||coalesce(p.proacl::text,'none')||':'||md5(p.prosrc)
  from pg_proc p where p.oid in (to_regprocedure('private.app_record_note_org_apply(uuid)'),to_regprocedure('public.app_org_numbers_apply(uuid,uuid[],jsonb)'),
    to_regprocedure('private.app_org_number_strip(text)'),to_regprocedure('private.app_org_numbered_name(integer,text,integer)'))
union all select 'table',c.relname::text,c.relrowsecurity::text||':'||coalesce(c.relacl::text,'none') from pg_class c
  where c.oid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))
union all select 'policy',p.polrelid::regclass::text||'.'||p.polname::text,p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')
  from pg_policy p where p.polrelid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))
union all select 'trigger',t.tgrelid::regclass::text||'.'||t.tgname::text,t.tgenabled::text||':'||t.tgfoid::regproc::text
  from pg_trigger t where t.tgrelid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_note_folders')) and not t.tgisinternal
union all select 'history',version,name from supabase_migrations.schema_migrations where version in('20261211030000','20261211000000','20261124160000','20261212150000')
order by 1,2;
