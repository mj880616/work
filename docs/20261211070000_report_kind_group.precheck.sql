-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 보고 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·트리거 이름·recent migrations는 기록만.
-- expect: live reports = 기록
-- expect: live reports with a series name used twice or more = 기록
-- expect: report triggers = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261211070000') then '예' else '아니오' end as value
union all select 'report series one note recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261211020000' and name='report_series_one_note') then '예' else '아니오' end
union all select 'new columns, constraints, functions and triggers absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_meetings') and not attisdropped
    and attname in ('report_group','report_group_by','report_group_why','report_group_also'))
  and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_profiles') and not attisdropped and attname='report_group_words')
  and not exists(select 1 from pg_constraint where conname in ('app_meetings_report_group_check','app_profiles_report_group_words_check'))
  and to_regprocedure('private.app_report_group_words(uuid)') is null and to_regprocedure('private.app_report_group_decide(uuid,uuid,text,text,text)') is null
  and to_regprocedure('private.app_report_group_fill()') is null and to_regprocedure('private.app_report_group_series()') is null
  and not exists(select 1 from pg_trigger where tgname in ('app_meetings_report_group','app_meetings_report_group_series')) then '예' else '아니오' end
union all select 'name helper present',case when to_regprocedure('private.app_record_note_name(text,text,integer)') is not null then '예' else '아니오' end
union all select 'reports and profiles RLS on, no anon privilege',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_meetings'),to_regclass('public.app_profiles')))=2
  and not has_table_privilege('anon','public.app_meetings','select,insert,update,delete') and not has_table_privilege('anon','public.app_profiles','select,insert,update,delete') then '예' else '아니오' end
union all select 'live reports',(select count(*)::text from public.app_meetings where deleted_at is null)
union all select 'live reports with a series name used twice or more',(select coalesce(sum(n),0)::text from (select count(*) n from public.app_meetings
  where deleted_at is null and nullif(btrim(coalesce(series_name,'')),'') is not null group by workspace_id,btrim(series_name) having count(*)>1) d)
union all select 'report triggers',(select string_agg(tgname,' / ' order by tgname) from pg_trigger where tgrelid=to_regclass('public.app_meetings') and not tgisinternal)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
