-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 앱 표는 읽지 않는다(폴더 개수는 precheck가 본다).
-- 이 파일은 함수·트리거·정책·권한을 바꾸지 않으므로, 쓰는 함수 본문 해시·트리거·표 권한·정책 수를 기록해 적용·되돌린 뒤 같은지 대조한다.
select 'table' as kind,n as name,coalesce(to_regclass(n)::text,'absent') as definition
  from unnest(array['public.app_library_folders','public.app_note_folders','public.app_notes','public.app_operator_features','public.app_work_note_pending']) n
union all select 'table ACL',c.relname::text,c.relrowsecurity::text||':'||coalesce(c.relacl::text,'none')
  from pg_class c where c.oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_note_folders'),to_regclass('public.app_notes'),
    to_regclass('public.app_operator_features'),to_regclass('public.app_work_note_pending'))
union all select 'policy count',c.relname::text,(select count(*) from pg_policy p where p.polrelid=c.oid)::text
  from pg_class c where c.oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_note_folders'),to_regclass('public.app_notes'),
    to_regclass('public.app_operator_features'),to_regclass('public.app_work_note_pending'))
union all select 'function',p.oid::regprocedure::text,md5(p.prosrc)||':'||p.prosecdef::text||':'||coalesce(p.proacl::text,'none')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='private' and (p.proname like 'app\_work\_note\_%' or p.proname in ('app_record_note_folder_guard','app_record_note_syncing')))
     or p.oid=to_regprocedure('public.app_note_work_root_set(uuid,boolean)')
union all select 'trigger',t.tgrelid::regclass::text||'.'||t.tgname::text,t.tgenabled::text
  from pg_trigger t where not t.tgisinternal and t.tgrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_note_folders'),to_regclass('public.app_notes'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261214170000'
order by 1,2;
