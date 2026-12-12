-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 폴더 표의 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·해시는 기록만 하고 사후 확인에서 같은 값이어야 한다.
-- expect: new migration absent = 예
-- expect: previous step applied = 예
-- expect: props function is the previous version = 예
-- expect: props function definer, empty search_path, authenticated only = 예
-- expect: folders rows = 기록
-- expect: folders grants policies triggers hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212120000') then '예' else '아니오' end as value
union all select 'previous step applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261211080000' and name='note_properties')=1 then '예' else '아니오' end
union all select 'props function is the previous version',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)') and md5(prosrc)='f9772efb89df0fcd66d4324ac73e71c3') then '예' else '아니오' end
union all select 'props function definer, empty search_path, authenticated only',case when exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)') and p.prosecdef and p.proconfig=array['search_path=""'] and coalesce(p.proacl::text,'') !~ '(^|[{,])=') and has_function_privilege('authenticated','public.app_note_folder_set_props_def(uuid,jsonb)','execute') and not has_function_privilege('anon','public.app_note_folder_set_props_def(uuid,jsonb)','execute') and not has_function_privilege('service_role','public.app_note_folder_set_props_def(uuid,jsonb)','execute') then '예' else '아니오' end
union all select 'folders rows',(select count(*)::text from public.app_note_folders)
union all select 'folders grants policies triggers hash',md5(coalesce((select c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.oid=to_regclass('public.app_note_folders')),'')
  ||coalesce((select string_agg(p.polname::text||p.polcmd::text||p.polpermissive::text||p.polroles::text||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' order by p.polname) from pg_policy p where p.polrelid=to_regclass('public.app_note_folders')),'')
  ||coalesce((select string_agg(t.tgname::text||':'||t.tgenabled::text||':'||t.tgfoid::regproc::text,',' order by t.tgname) from pg_trigger t where t.tgrelid=to_regclass('public.app_note_folders') and not t.tgisinternal),''));
