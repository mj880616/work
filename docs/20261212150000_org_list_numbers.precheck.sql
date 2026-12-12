-- SELECT only. Run before dry-run/apply. 읽기 전용 역할에서 돈다(카탈로그·기록·줄 수만 읽음, 줄 내용 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 줄 수·권한·정책·트리거 해시는 기록만 하고 사후 확인에서 같은 값이어야 한다.
-- expect: new migration absent = 예
-- expect: previous steps applied = 예
-- expect: list_no column and new functions absent = 예
-- expect: owner check and note sync functions present = 예
-- expect: org note function source as in 20261211030000 = 예
-- expect: four tables RLS on and no anon privilege = 예
-- expect: organizations rows = 기록
-- expect: library folders paired with organizations = 기록
-- expect: org notes = 기록
-- expect: four tables grants policies triggers hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212150000') then '예' else '아니오' end as value
union all select 'previous steps applied',case when (select count(*) from supabase_migrations.schema_migrations where (version='20261211030000' and name='record_notes_top_blank') or (version='20261211000000' and name='note_folder_note_sort') or (version='20261124160000' and name='library_org_folder'))=3 then '예' else '아니오' end
union all select 'list_no column and new functions absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_suborganizations') and attname='list_no' and not attisdropped) and to_regprocedure('public.app_org_numbers_apply(uuid,uuid[],jsonb)') is null and to_regprocedure('private.app_org_number_strip(text)') is null and to_regprocedure('private.app_org_numbered_name(integer,text,integer)') is null then '예' else '아니오' end
union all select 'owner check and note sync functions present',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_record_note_sync(text,uuid)') and prosecdef) then '예' else '아니오' end
union all select 'org note function source as in 20261211030000',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_record_note_org_apply(uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='29ed51a2e4ac14cd54723b0bbc425088') then '예' else '아니오' end
union all select 'four tables RLS on and no anon privilege',case when (select count(*) from pg_class where oid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_note_folders')) and relrowsecurity and coalesce(relacl::text,'') !~ '(^|[{,])(anon)?=')=4 then '예' else '아니오' end
union all select 'organizations rows',(select count(*)::text from public.app_suborganizations)
union all select 'library folders paired with organizations',(select count(*)::text from public.app_library_folders where organization_id is not null)
union all select 'org notes',(select count(*)::text from public.app_notes where record_kind='org')
union all select 'four tables grants policies triggers hash',md5(coalesce((select string_agg(c.relname||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,''),',' order by c.relname) from pg_class c where c.oid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))),'')
  ||coalesce((select string_agg(p.polrelid::regclass::text||p.polname::text||p.polcmd::text||p.polpermissive::text||p.polroles::text||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' order by p.polrelid::regclass::text,p.polname) from pg_policy p where p.polrelid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))),'')
  ||coalesce((select string_agg(t.tgrelid::regclass::text||t.tgname::text||':'||t.tgenabled::text||':'||t.tgfoid::regproc::text,',' order by t.tgrelid::regclass::text,t.tgname) from pg_trigger t where t.tgrelid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_note_folders')) and not t.tgisinternal),''));
