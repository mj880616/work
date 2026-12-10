-- SELECT only. Save before apply. System catalogs and the migration history only (no folder or item row values; the rows themselves are kept
-- by the apply backup in ops_backup and, for the touched rows, by public.app_cleanup_libx1).
-- 'fk' rows list every foreign key that points at app_library_folders (table.column and ON DELETE action): if the migration stops on the
-- FK list guard, add the missing tables from these rows in a new PR.
select 'fk' as kind, c.relnamespace::regnamespace::text || '.' || c.relname || '.' || a.attname as name,
       k.conname || ':ondelete=' || k.confdeltype::text || ':' || pg_get_constraintdef(k.oid) as definition
  from pg_constraint k
  join pg_class c on c.oid = k.conrelid
  join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
 where k.contype = 'f' and k.confrelid = to_regclass('public.app_library_folders')
union all select 'column', c.relname || '.' || a.attname, format_type(a.atttypid, a.atttypmod) || ':required=' || a.attnotnull::text || ':acl=' || coalesce(a.attacl::text, 'none')
  from pg_attribute a join pg_class c on c.oid = a.attrelid
 where a.attrelid in (to_regclass('public.app_library_folders'), to_regclass('public.app_library_folder_items')) and a.attnum > 0 and not a.attisdropped
union all select 'constraint', conrelid::regclass::text || '.' || conname, pg_get_constraintdef(oid) from pg_constraint
 where conrelid in (to_regclass('public.app_library_folders'), to_regclass('public.app_library_folder_items'))
union all select 'policy', polrelid::regclass::text || '.' || polname, polcmd::text || polroles::text || polpermissive::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), '')
  from pg_policy where polrelid in (to_regclass('public.app_library_folders'), to_regclass('public.app_library_folder_items'))
union all select 'trigger', tgrelid::regclass::text || '.' || tgname, tgenabled::text || ':' || pg_get_triggerdef(oid) from pg_trigger
 where tgrelid in (to_regclass('public.app_library_folders'), to_regclass('public.app_library_folder_items')) and not tgisinternal
union all select 'owner RLS grants', relname, relowner::text || ':' || relrowsecurity::text || ':' || relforcerowsecurity::text || ':' || coalesce(relacl::text, 'none')
  from pg_class where oid in (to_regclass('public.app_library_folders'), to_regclass('public.app_library_folder_items'))
union all select 'backup table', coalesce(to_regclass('public.app_cleanup_libx1')::text, 'absent'), ''
union all select 'history', version, name from supabase_migrations.schema_migrations where version in ('20261126150000', '20261124213000', '20261210090000')
order by 1, 2;
