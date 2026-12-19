-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
select 'table' as kind,coalesce(to_regclass('public.app_photo_thumbs')::text,'absent photo thumbs') as name,'' as definition
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||coalesce(pg_get_expr(polqual,polrelid),'') from pg_policy where polrelid=to_regclass('public.app_photo_thumbs')
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261219120000'
order by 1,2,3;
