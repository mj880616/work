-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 다시 만드는 거울 함수와 새 함수·표·트리거의 유무·정의 해시·권한, 기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'trigger' as kind,t.tgname as name,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) as definition from pg_trigger t
  where not t.tgisinternal and t.tgname in ('app_report_series_run','app_record_note_meeting')
union all select 'function',n.nspname||'.'||p.proname,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname in ('app_record_note_report_apply','app_report_series_root','app_report_series_place','app_report_series_has_text',
    'app_report_series_note','app_report_series_tidy','app_report_series_run')
union all select 'table',c.oid::regclass::text,coalesce(c.relacl::text,'')||' rls='||c.relrowsecurity
  from pg_class c where c.oid in (to_regclass('public.app_report_series_backup'),to_regclass('public.app_report_series_runs'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261211020000'
order by 1,2;
