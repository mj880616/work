-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
select 'constraint' as kind,conrelid::regclass::text||'.'||conname as name,pg_get_constraintdef(oid) as definition from pg_constraint
  where conrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_entries'))
union all select 'function',p.oid::regprocedure::text,md5(pg_get_functiondef(p.oid)) from pg_proc p
  where p.oid in (to_regprocedure('public.app_repeat_track_reshape(uuid,timestamptz,text,text,text,integer,integer[],jsonb,integer,timestamptz)'),to_regprocedure('private.app_repeat_entry_kind_check()'),
    to_regprocedure('private.app_repeat_data_ok(text,jsonb)'),to_regprocedure('private.app_repeat_entry_before()'),to_regprocedure('private.app_repeat_touch()'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text from pg_trigger
  where tgrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_entries')) and not tgisinternal
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261212110000','20261212213000')
order by 1,2,3;
