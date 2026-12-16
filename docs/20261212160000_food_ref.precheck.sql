-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄 없음).
-- expect: new migration absent = 예
-- expect: new table absent = 예
-- expect: auth uid function present = 예
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212160000') then '예' else '아니오' end as value
union all select 'new table absent',case when to_regclass('public.app_food_ref') is null then '예' else '아니오' end
union all select 'auth uid function present',case when to_regprocedure('auth.uid()') is not null then '예' else '아니오' end;
