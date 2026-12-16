-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
select 'table' as kind,coalesce(to_regclass('public.app_photo_looks')::text,'absent') as name,'' as definition
union all select 'table',coalesce(to_regclass('public.app_photo_alikes')::text,'absent alikes'),''
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'')
  from pg_policy where polrelid in (to_regclass('public.app_photo_looks'),to_regclass('public.app_photo_alikes'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261130150000','20261211230000')
order by 1,2,3;
