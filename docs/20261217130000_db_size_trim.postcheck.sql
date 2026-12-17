-- SELECT only. 적용 뒤 SQL Editor에서 실행해 캡처한다. 예/아니오 항목은 모두 예, 'other public indexes hash'는 precheck와 같은 값이어야 한다.
-- 'database size MB'·'ops_backup *'는 precheck 값과 비교해 줄어든 만큼을 보고에 적는다(적용 직후 값).
-- expect: database size MB = 기록
-- expect: ops_backup tables = 기록
-- expect: ops_backup MB = 기록
select 'migration recorded' as item, case when (select count(*) from supabase_migrations.schema_migrations
  where version = '20261217130000' and name = 'db_size_trim') = 1 then '예' else '아니오' end as value
union all select 'cloud modified index gone', case when to_regclass('public.app_cloud_items_modified_idx') is null then '예' else '아니오' end
union all select 'news list index gone', case when to_regclass('public.app_news_articles_list_idx') is null then '예' else '아니오' end
union all select 'cloud recent and big indexes kept', case when to_regclass('public.app_cloud_items_recent_src_idx') is not null
  and to_regclass('public.app_cloud_items_big_src_idx') is not null and to_regclass('public.app_cloud_items_pkey') is not null then '예' else '아니오' end
union all select 'retention function 7-day version', case when (select md5(prosrc) from pg_proc where oid = to_regprocedure('private.app_retention_daily()'))
  = '942ed305dc70a22e1ede8851e0b93952' then '예' else '아니오' end
union all select 'retention function owner-only', case when not has_function_privilege('authenticated', 'private.app_retention_daily()', 'execute')
  and not has_function_privilege('anon', 'private.app_retention_daily()', 'execute')
  and not has_function_privilege('service_role', 'private.app_retention_daily()', 'execute')
  and not (select prosecdef from pg_proc where oid = to_regprocedure('private.app_retention_daily()')) then '예' else '아니오' end
union all select 'retention schedule unchanged', case when exists (select 1 from cron.job where jobname = 'web2_retention_daily'
  and schedule = '43 17 * * *' and active) then '예' else '아니오' end
union all select 'no backup past 7-day rule', case when not exists (select 1 from private.app_ops_backup_seen s
  join pg_class c on c.relname = s.name and c.relnamespace = to_regnamespace('ops_backup')
  where s.first_seen_at < now() - interval '7 days' and s.name ~ '^[0-9]{14}_[a-z0-9_]+_[0-9]+$'
    and exists (select 1 from supabase_migrations.schema_migrations m where m.version = left(s.name, 14))) then '예' else '아니오' end
union all select 'other public indexes hash', md5(string_agg(indexname || ':' || md5(indexdef), ',' order by indexname))
  from pg_indexes where schemaname = 'public' and indexname not in ('app_cloud_items_modified_idx', 'app_news_articles_list_idx')
union all select 'database size MB', (pg_database_size(current_database()) / 1048576)::text
union all select 'ops_backup tables', (select count(*) from pg_class c where c.relnamespace = to_regnamespace('ops_backup') and c.relkind = 'r')::text
union all select 'ops_backup MB', coalesce((select (sum(pg_total_relation_size(c.oid)) / 1048576)::bigint from pg_class c
  where c.relnamespace = to_regnamespace('ops_backup') and c.relkind = 'r'), 0)::text;
