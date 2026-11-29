-- SELECT only. Save before apply. System catalogs and the migration history only (no table rows).
select 'constraint' as kind,conrelid::regclass::text||'.'||conname as name,pg_get_constraintdef(oid) as definition
from pg_constraint where conrelid in (to_regclass('public.app_todo_feedback'),to_regclass('public.app_journal_memorable'),to_regclass('public.app_family_notes'))
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy where polrelid in (to_regclass('public.app_todo_feedback'),to_regclass('public.app_journal_memorable'),to_regclass('public.app_family_notes'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text||':'||pg_get_triggerdef(oid) from pg_trigger where tgrelid in (to_regclass('public.app_todo_feedback'),to_regclass('public.app_journal_memorable'),to_regclass('public.app_family_notes')) and not tgisinternal
union all select 'table grants',relname,relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none') from pg_class where oid in (to_regclass('public.app_todo_feedback'),to_regclass('public.app_journal_memorable'),to_regclass('public.app_family_notes'))
union all select 'column grants',attrelid::regclass::text||'.'||attname,coalesce(attacl::text,'none') from pg_attribute where attrelid in (to_regclass('public.app_todo_feedback'),to_regclass('public.app_journal_memorable'),to_regclass('public.app_family_notes')) and attnum>0 and not attisdropped
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261103210000','20261103230000','20261105100000','20261129120000')
order by 1,2;
