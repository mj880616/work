-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 자료실 두 표의 정책·트리거·권한과, 이번에 더하는 표·함수가 없음을 기록한다(되돌린 뒤 같은지 대조).
select 'policy' as kind,polrelid::regclass::text||'.'||polname as name,polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') as definition
  from pg_policy where polrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text||':'||tgtype::text||':'||tgfoid::regprocedure::text
  from pg_trigger where tgrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')) and not tgisinternal
union all select 'owner RLS grants',relname,relowner::regrole::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none')
  from pg_class where oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items'),to_regclass('public.app_library_mirror_leases'))
union all select 'function',p.oid::regprocedure::text,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc)
  from pg_proc p where p.oid in (to_regprocedure('public.app_library_trashed_drive_folders(uuid)'),to_regprocedure('public.app_library_mirror_lock(uuid,uuid,boolean)'),to_regprocedure('private.app_library_trash_target_guard()'),to_regprocedure('public.app_library_folder_set_drive(uuid,text,text)'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261025180000','20261124100000','20261211010000')
order by 1,2,3;
