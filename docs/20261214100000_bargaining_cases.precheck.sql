-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록·운영자 키 개수만 읽는다(기록 내용 없음).
-- expect: new migration absent = 예
-- expect: photo people applied = 예
-- expect: new tables absent = 예
-- expect: link target tables present with RLS on = 예
-- expect: owner and feature check functions present = 예
-- expect: feature key list has photo_people and not bargaining = 예
-- expect: no unknown feature rows = 예
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261214100000') then '예' else '아니오' end as value
union all select 'photo people applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261212040000' and name='photo_people')=1 then '예' else '아니오' end
union all select 'new tables absent',case when to_regclass('public.app_bargaining_cases') is null and to_regclass('public.app_bargaining_mandates') is null and to_regclass('public.app_bargaining_ratifications') is null and to_regclass('public.app_bargaining_case_files') is null then '예' else '아니오' end
union all select 'link target tables present with RLS on',case when (select count(*) from pg_class where oid in (to_regclass('public.app_workspaces'),to_regclass('public.app_suborganizations'),to_regclass('public.app_documents'),to_regclass('public.app_library_folders')))=4 and not exists(select 1 from pg_class where oid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_documents'),to_regclass('public.app_library_folders')) and not relrowsecurity) then '예' else '아니오' end
union all select 'owner and feature check functions present',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_workspace_has_feature(uuid,text)') and prosecdef) then '예' else '아니오' end
union all select 'feature key list has photo_people and not bargaining',case when (select count(*) from pg_constraint where conrelid='public.app_operator_features'::regclass and conname='app_operator_features_feature_check' and pg_get_constraintdef(oid) ~ '''photo_people''' and pg_get_constraintdef(oid) !~ '''bargaining''')=1 then '예' else '아니오' end
union all select 'no unknown feature rows',case when not exists(select 1 from public.app_operator_features where feature not in ('calls','telegram','gdrive_photos','files','dev_inbox','family','ai_no_cap','arsenal','outside','ppwu_forms','nojo_words','blog','photo_content','mcp_write','brief_plus','photo_people')) then '예' else '아니오' end;
