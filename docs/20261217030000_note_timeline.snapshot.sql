-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
select 'table' as kind,coalesce(to_regclass('public.app_note_timeline')::text,'absent timeline') as name,'' as definition
union all select 'column',attrelid::regclass::text||'.'||attname,format_type(atttypid,atttypmod) from pg_attribute
  where attrelid=to_regclass('public.app_note_folders') and attname='timeline_def' and not attisdropped
union all select 'function',p.oid::regprocedure::text,md5(pg_get_functiondef(p.oid)) from pg_proc p
  where p.oid in (to_regprocedure('public.app_note_folder_set_timeline_def(uuid,jsonb)'),to_regprocedure('private.app_note_timeline_shape_ok(text[],jsonb,jsonb)'),to_regprocedure('private.app_note_timeline_before()'))
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'')
  from pg_policy where polrelid in (to_regclass('public.app_note_timeline'),to_regclass('public.app_note_folders'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text from pg_trigger
  where tgrelid in (to_regclass('public.app_note_folders')) and not tgisinternal or tgname='app_note_timeline_before'
union all select 'constraint',conrelid::regclass::text||'.'||conname,md5(pg_get_constraintdef(oid)) from pg_constraint
  where conrelid=to_regclass('public.app_note_folders')
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261217030000'
order by 1,2,3;
