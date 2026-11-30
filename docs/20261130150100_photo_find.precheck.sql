-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). Aggregates only; no row values. pg_catalog만 읽는다.
-- 적용 전 기대: 모두 예. recent migrations는 기록만.
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261130150100') then '예' else '아니오' end as value
union all select 'photo words step applied',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261130150000' and name='photo_words') and to_regclass('public.app_photo_words') is not null then '예' else '아니오' end
union all select 'album tables',case when to_regclass('public.app_photo_tags') is not null and to_regclass('public.app_photo_tag_items') is not null then '예' else '아니오' end
union all select 'new function absent',case when to_regprocedure('public.app_photo_find(text[],date,date,integer)') is null then '예' else '아니오' end
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
