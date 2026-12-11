-- SELECT only. pg_catalog·migration 기록과 보고 개수만 읽는다(행 값 없음). 적용 뒤 예/아니오 항목 모두 예, 되돌린 뒤에도 모두 예.
-- 종류별 개수(regular·branch·negotiation·action·policy·other·pending)는 기록만 — 소급 결과(제목·내용 없음).
-- expect: live reports by kind = 기록
with history as (select count(*) filter(where name='report_kind_group') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261211070000'),
parts as (select (select count(*) from pg_attribute where attrelid=to_regclass('public.app_meetings') and not attisdropped
    and attname in ('report_group','report_group_by','report_group_why','report_group_also'))::int
  +(select count(*) from pg_attribute where attrelid=to_regclass('public.app_profiles') and not attisdropped and attname='report_group_words')::int
  +(select count(*) from pg_constraint where conname in ('app_meetings_report_group_check','app_profiles_report_group_words_check'))::int
  +(select count(*) from pg_trigger where tgname in ('app_meetings_report_group','app_meetings_report_group_series') and tgenabled='O')::int
  +(select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='private'
    and p.proname in ('app_report_group_words','app_report_group_decide','app_report_group_fill','app_report_group_series'))::int as n)
select 'record and parts agree' as item,case when (history.n=0 and parts.n=0) or (history.n=1 and history.named=1 and parts.n=13) then '예' else '아니오' end as value
  from history,parts
union all select 'private functions definer with fixed path, no execute grant',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname in ('app_report_group_words','app_report_group_decide','app_report_group_fill','app_report_group_series')
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'reports and profiles RLS on, no anon privilege',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_meetings'),to_regclass('public.app_profiles')))=2
  and not has_table_privilege('anon','public.app_meetings','select,insert,update,delete') and not has_table_privilege('anon','public.app_profiles','select,insert,update,delete') then '예' else '아니오' end
union all select 'live reports by kind',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_meetings') and attname='report_group' and not attisdropped)
  then '칸 없음' else (select string_agg(x,' ' order by x) from (select (xpath('/row/g/text()',r))[1]::text||'='||(xpath('/row/n/text()',r))[1]::text x
    from query_to_xml('select coalesce(report_group,''pending'') g,count(*) n from public.app_meetings where deleted_at is null group by 1',false,false,'') q,
         unnest(xpath('/table/row',q)) r) z) end;
