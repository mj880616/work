-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 이번 함수 셋의 유무·정의 해시·권한, 네 표의 사용자 트리거·표 권한, 기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'trigger' as kind,t.tgname as name,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) as definition from pg_trigger t
  where not t.tgisinternal and t.tgrelid in (to_regclass('public.app_notes'),to_regclass('public.app_suborganization_updates'),
    to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings'))
union all select 'function',n.nspname||'.'||p.proname,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='private' and p.proname like 'app\_record\_writeback\_%') or (n.nspname='public' and p.proname='app_record_note_save')
union all select 'table acl',c.oid::regclass::text,coalesce(c.relacl::text,'')||' rls='||c.relrowsecurity
  from pg_class c where c.oid in (to_regclass('public.app_notes'),to_regclass('public.app_suborganization_updates'),to_regclass('public.app_meetings'),
    to_regclass('public.app_record_note_sync_marks'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261210110000'
order by 1,2;
