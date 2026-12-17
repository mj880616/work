-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). Aggregates only; no row values. pg_catalog·migration 기록·허용 행 개수만 읽는다.
-- 적용 전 기대: new migration absent 예 / feature helpers 예 / new table and guard absent 예 / calls or telegram workspaces 기록. recent migrations는 기록만.
-- expect: recent migrations = 기록
-- expect: calls or telegram workspaces = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261216200000') then '예' else '아니오' end as value
union all select 'feature helpers',case when to_regprocedure('private.app_workspace_has_feature(uuid,text)') is not null
  and to_regprocedure('private.app_is_workspace_owner(uuid)') is not null and to_regclass('public.app_workspaces') is not null
  and to_regclass('public.app_feed_items') is not null and to_regclass('public.app_operator_features') is not null then '예' else '아니오' end
union all select 'new table and guard absent',case when to_regclass('public.app_waiting_items') is null
  and to_regprocedure('private.app_waiting_feature_guard()') is null then '예' else '아니오' end
union all select 'calls or telegram workspaces',(select count(distinct workspace_id) from public.app_operator_features where feature::text in ('calls','telegram'))::text
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
