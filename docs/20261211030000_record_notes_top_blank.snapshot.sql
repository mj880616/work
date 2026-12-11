-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 다시 만드는 거울 함수 셋과 새 도움 함수 둘의 유무·정의 해시·권한, 기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'function' as kind,n.nspname||'.'||p.proname as name,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'') as definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname in ('app_record_note_top_blank','app_record_note_drop_top_blank','app_record_note_top_blank_run','app_record_note_report_apply','app_report_series_note','app_record_note_org_apply')
union all select 'trigger',t.tgname,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) from pg_trigger t where not t.tgisinternal and t.tgname='app_record_note_top_blank_run'
union all select 'table',c.oid::regclass::text,coalesce(c.relacl::text,'')||' rls='||c.relrowsecurity from pg_class c where c.oid=to_regclass('public.app_record_note_top_blank_runs')
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261211030000'
order by 1,2;
