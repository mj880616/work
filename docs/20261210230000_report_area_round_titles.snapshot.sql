-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 다시 만드는 두 함수와 새 함수·표·트리거의 유무·정의 해시·권한, 기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'trigger' as kind,t.tgname as name,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) as definition from pg_trigger t
  where not t.tgisinternal and t.tgname in ('app_meetings_area_fill','app_meetings_round_fill','app_report_area_fill_run','app_record_note_meeting')
union all select 'function',n.nspname||'.'||p.proname,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='private' and p.proname in ('app_record_note_report_apply','app_report_area_key','app_report_area_head','app_report_area_root',
    'app_report_area_guess','app_report_area_fill','app_report_area_fill_run','app_record_note_report_raw','app_report_area_by_name',
    'app_report_round_next','app_report_round_backfill'))
    or (n.nspname='public' and p.proname='app_record_note_save')
union all select 'table',c.oid::regclass::text,coalesce(c.relacl::text,'')||' rls='||c.relrowsecurity
  from pg_class c where c.oid in (to_regclass('public.app_report_area_fills'),to_regclass('public.app_report_area_fill_runs'),to_regclass('public.app_report_round_fills'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261210230000'
order by 1,2;
