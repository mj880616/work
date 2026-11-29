-- SELECT only. Save before apply. System catalogs and the migration history only (no table rows).
select 'constraint' as kind,conname as name,pg_get_constraintdef(oid) as definition from pg_constraint where conrelid=to_regclass('public.app_cloud_jobs')
union all select 'index',indexname,indexdef from pg_indexes where schemaname='public' and tablename='app_cloud_jobs'
union all select 'policy',polname,polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy where polrelid=to_regclass('public.app_cloud_jobs')
union all select 'trigger',tgname,tgenabled::text||':'||pg_get_triggerdef(oid) from pg_trigger where tgrelid=to_regclass('public.app_cloud_jobs') and not tgisinternal
union all select 'table grants',relname,relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none') from pg_class where oid=to_regclass('public.app_cloud_jobs')
union all select 'column grants',attname,coalesce(attacl::text,'none') from pg_attribute where attrelid=to_regclass('public.app_cloud_jobs') and attnum>0 and not attisdropped
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261104162800','20261115120000','20261129230000')
order by 1,2;
