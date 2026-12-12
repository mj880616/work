-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
select 'table' as kind,coalesce(to_regclass('public.app_repeat_tracks')::text,'absent tracks') as name,'' as definition
union all select 'table',coalesce(to_regclass('public.app_repeat_checks')::text,'absent checks'),''
union all select 'table',coalesce(to_regclass('public.app_repeat_entries')::text,'absent entries'),''
union all select 'function',p.oid::regprocedure::text,md5(pg_get_functiondef(p.oid)) from pg_proc p
  where p.oid in (to_regprocedure('private.app_repeat_data_ok(text,jsonb)'),to_regprocedure('private.app_repeat_entry_before()'),to_regprocedure('private.app_repeat_touch()'))
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'')
  from pg_policy where polrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text from pg_trigger
  where tgname in ('app_repeat_entries_before','app_repeat_tracks_touch','app_repeat_checks_touch')
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261212110000'
order by 1,2,3;
