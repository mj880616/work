-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 세 표(업무 자료 폴더·노트 폴더·노트)의 사용자 트리거·정책·표 권한, 노트 폴더 검사·색인, 기록 폴더 지킴이 본문 해시, 이번 함수·표·기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'trigger' as kind,t.tgname as name,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) as definition from pg_trigger t
  where not t.tgisinternal and t.tgrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_note_folders'),to_regclass('public.app_notes'))
union all select 'policy',p.polname||' on '||p.polrelid::regclass::text,p.polcmd::text||' '||p.polpermissive::text||' '||p.polroles::text||' '||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||' | '||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')
  from pg_policy p where p.polrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_note_folders'),to_regclass('public.app_notes'))
union all select 'constraint',c.conrelid::regclass::text||'.'||c.conname,pg_get_constraintdef(c.oid)
  from pg_constraint c where c.conrelid = to_regclass('public.app_note_folders')
union all select 'index',i.indexrelid::regclass::text,pg_get_indexdef(i.indexrelid)
  from pg_index i where i.indrelid = to_regclass('public.app_note_folders')
union all select 'function',n.nspname||'.'||p.proname,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='private' and (p.proname like 'app\_work\_note\_%' or p.proname='app_record_note_folder_guard'))
    or (n.nspname='public' and p.proname in ('app_note_work_root_set','app_library_folder_trash','app_library_folder_note_count','app_note_work_folder_edit'))
union all select 'table acl',c.oid::regclass::text,coalesce(c.relacl::text,'')||' rls='||c.relrowsecurity
  from pg_class c where c.oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_note_folders'),to_regclass('public.app_notes'),
    to_regclass('public.app_work_note_pending'),to_regclass('public.app_work_note_trash_marks'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261214090000'
order by 1,2;
