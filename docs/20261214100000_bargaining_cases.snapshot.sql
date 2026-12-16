-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
select 'table' as kind,coalesce(to_regclass('public.app_bargaining_cases')::text,'absent cases') as name,'' as definition
union all select 'table',coalesce(to_regclass('public.app_bargaining_mandates')::text,'absent mandates'),''
union all select 'table',coalesce(to_regclass('public.app_bargaining_ratifications')::text,'absent ratifications'),''
union all select 'table',coalesce(to_regclass('public.app_bargaining_case_files')::text,'absent case files'),''
union all select 'constraint',conname,pg_get_constraintdef(oid) from pg_constraint where conrelid='public.app_operator_features'::regclass and contype='c'
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'')
  from pg_policy where polrelid in (to_regclass('public.app_bargaining_cases'),to_regclass('public.app_bargaining_mandates'),to_regclass('public.app_bargaining_ratifications'),to_regclass('public.app_bargaining_case_files'),'public.app_operator_features'::regclass)
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261212040000','20261214100000')
order by 1,2,3;
