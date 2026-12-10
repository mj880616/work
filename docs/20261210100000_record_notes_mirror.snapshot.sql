-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 여섯 표의 사용자 트리거, 노트·노트 폴더의 정책·표 권한·record 칸, 이번 함수·표·기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'trigger' as kind,t.tgname as name,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) as definition from pg_trigger t
  where not t.tgisinternal and t.tgrelid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders'),to_regclass('public.app_suborganization_updates'),
    to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings'),to_regclass('public.app_spaces'))
union all select 'policy',p.polname||' on '||p.polrelid::regclass::text,p.polcmd::text||' '||p.polpermissive::text||' '||p.polroles::text||' '||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||' | '||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')
  from pg_policy p where p.polrelid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))
union all select 'column',a.attrelid::regclass::text||'.'||a.attname,format_type(a.atttypid,a.atttypmod)||' acl='||coalesce(a.attacl::text,'')
  from pg_attribute a where a.attrelid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders')) and not a.attisdropped and a.attnum>0
union all select 'constraint',c.conrelid::regclass::text||'.'||c.conname,pg_get_constraintdef(c.oid)
  from pg_constraint c where c.conrelid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))
union all select 'index',i.indexrelid::regclass::text,pg_get_indexdef(i.indexrelid)
  from pg_index i where i.indrelid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))
union all select 'function',p.proname,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'app\_record\_note\_%'
union all select 'table acl',c.oid::regclass::text,coalesce(c.relacl::text,'')||' rls='||c.relrowsecurity
  from pg_class c where c.oid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders'),to_regclass('public.app_record_note_pending'),to_regclass('public.app_record_note_sync_marks'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261210100000'
order by 1,2;
