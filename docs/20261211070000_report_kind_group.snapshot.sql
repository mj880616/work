-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 새 칸·검사·함수·트리거의 유무·정의 해시·권한, 기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'column' as kind,c.oid::regclass::text||'.'||a.attname as name,format_type(a.atttypid,a.atttypmod) as definition from pg_attribute a join pg_class c on c.oid=a.attrelid
  where c.oid in (to_regclass('public.app_meetings'),to_regclass('public.app_profiles')) and not a.attisdropped
    and a.attname in ('report_group','report_group_by','report_group_why','report_group_also','report_group_words')
union all select 'constraint',conname,md5(pg_get_constraintdef(oid)) from pg_constraint where conname in ('app_meetings_report_group_check','app_profiles_report_group_words_check')
union all select 'trigger',t.tgname,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) from pg_trigger t
  where not t.tgisinternal and t.tgname in ('app_meetings_report_group','app_meetings_report_group_series')
union all select 'function',n.nspname||'.'||p.proname,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname in ('app_report_group_words','app_report_group_decide','app_report_group_fill','app_report_group_series')
union all select 'table',c.oid::regclass::text,coalesce(c.relacl::text,'')||' rls='||c.relrowsecurity
  from pg_class c where c.oid in (to_regclass('public.app_meetings'),to_regclass('public.app_profiles'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261211070000'
order by 1,2;
