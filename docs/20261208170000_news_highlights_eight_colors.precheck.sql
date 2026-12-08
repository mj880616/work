-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 모두 예. 운영의 형광 색 검사 정의를 직접 판정한다(저장소 이력만으로 확정하지 않음).
-- expect: mark check definition = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261208170000') then '예' else '아니오' end as value
union all select 'marks migration recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261125113000' and name='news_highlights_marks') then '예' else '아니오' end
union all select 'exactly one mark check, validated, five colors',case when (select count(*) from pg_constraint where connamespace='public'::regnamespace and conname='app_news_highlights_mark_check')=1
  and (select count(*) from pg_constraint where conrelid=to_regclass('public.app_news_highlights') and conname='app_news_highlights_mark_check' and contype='c' and convalidated
    and pg_get_constraintdef(oid) like '%''orange''%' and pg_get_constraintdef(oid) like '%memo IS NULL%' and pg_get_constraintdef(oid) not like '%deep_%')=1 then '예' else '아니오' end
union all select 'highlights policy is the one owner policy, RLS on',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_news_highlights'))=1
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_news_highlights') and polname='news_highlights_owner_all' and polcmd='*' and polroles=array[to_regrole('authenticated')::oid])
  and (select relrowsecurity from pg_class where oid=to_regclass('public.app_news_highlights')) then '예' else '아니오' end
union all select 'anon has no highlights privilege',case when not has_table_privilege('anon','public.app_news_highlights','select,insert,update,delete') then '예' else '아니오' end
union all select 'mark check definition',(select md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid=to_regclass('public.app_news_highlights') and conname='app_news_highlights_mark_check')
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
