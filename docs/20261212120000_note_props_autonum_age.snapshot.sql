-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 칸 세트 함수의 정의 해시·권한, 폴더 표의 정책·트리거·표 권한과 이번 기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'function' as kind,p.oid::regprocedure::text as name,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'') as definition
  from pg_proc p where p.oid=to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)')
union all select 'policy',p.polname,p.polcmd::text||' '||p.polpermissive::text||' '||p.polroles::text||' '||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||' | '||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')
  from pg_policy p where p.polrelid=to_regclass('public.app_note_folders')
union all select 'trigger',t.tgname,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) from pg_trigger t where t.tgrelid=to_regclass('public.app_note_folders') and not t.tgisinternal
union all select 'table acl','public.app_note_folders',coalesce(c.relacl::text,'') from pg_class c where c.oid=to_regclass('public.app_note_folders')
union all select 'history',version,name from supabase_migrations.schema_migrations where version in('20261211080000','20261212120000')
order by 1,2;
