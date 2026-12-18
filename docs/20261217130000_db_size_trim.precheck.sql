-- SELECT only. SQL Editor에서 적용 전에 실행해 캡처한다. 카탈로그·통계(색인 사용 횟수)·migration 기록만 읽는다(앱 표 내용은 읽지 않음).
-- expect: new migration absent = 예
-- expect: cloud modified index present unused = 예
-- expect: news list index present unused = 예
-- expect: indexes not unique or constraint = 예
-- expect: retention function 14-day version = 예
-- expect: retention function owner-only = 예
-- expect: backup seen table present = 예
-- expect: database size MB = 기록
-- expect: ops_backup tables = 기록
-- expect: ops_backup MB = 기록
-- expect: ops_backup past 7-day rule = 기록
-- expect: ops_backup past 7-day rule MB = 기록
-- expect: other public indexes hash = 기록
-- expect: read only transaction = 기록
select 'new migration absent' as item, case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261217130000') then '예' else '아니오' end as value
union all select 'cloud modified index present unused', case when exists (select 1 from pg_stat_user_indexes s
  where s.indexrelid = to_regclass('public.app_cloud_items_modified_idx') and s.idx_scan = 0) then '예' else '아니오' end
union all select 'news list index present unused', case when exists (select 1 from pg_stat_user_indexes s
  where s.indexrelid = to_regclass('public.app_news_articles_list_idx') and s.idx_scan = 0) then '예' else '아니오' end
union all select 'indexes not unique or constraint', case when not exists (select 1 from pg_index i
  where i.indexrelid in (to_regclass('public.app_cloud_items_modified_idx'), to_regclass('public.app_news_articles_list_idx')) and (i.indisunique or i.indisprimary))
  and not exists (select 1 from pg_constraint c where c.conindid in (to_regclass('public.app_cloud_items_modified_idx'), to_regclass('public.app_news_articles_list_idx')))
  then '예' else '아니오' end
union all select 'retention function 14-day version', case when (select md5(prosrc) from pg_proc where oid = to_regprocedure('private.app_retention_daily()'))
  = '4fb863fc9fabc60cd7899fe59308ac0e' then '예' else '아니오' end
union all select 'retention function owner-only', case when to_regprocedure('private.app_retention_daily()') is not null
  and not has_function_privilege('authenticated', 'private.app_retention_daily()', 'execute')
  and not has_function_privilege('anon', 'private.app_retention_daily()', 'execute') then '예' else '아니오' end
union all select 'backup seen table present', case when to_regclass('private.app_ops_backup_seen') is not null then '예' else '아니오' end
union all select 'database size MB', (pg_database_size(current_database()) / 1048576)::text
union all select 'ops_backup tables', (select count(*) from pg_class c where c.relnamespace = to_regnamespace('ops_backup') and c.relkind = 'r')::text
union all select 'ops_backup MB', coalesce((select (sum(pg_total_relation_size(c.oid)) / 1048576)::bigint from pg_class c
  where c.relnamespace = to_regnamespace('ops_backup') and c.relkind = 'r'), 0)::text
union all select 'ops_backup past 7-day rule', (select count(*) from private.app_ops_backup_seen s join pg_class c on c.relname = s.name and c.relnamespace = to_regnamespace('ops_backup')
  where s.first_seen_at < now() - interval '7 days' and s.name ~ '^[0-9]{14}_[a-z0-9_]+_[0-9]+$'
    and exists (select 1 from supabase_migrations.schema_migrations m where m.version = left(s.name, 14)))::text
union all select 'ops_backup past 7-day rule MB', coalesce((select (sum(pg_total_relation_size(c.oid)) / 1048576)::bigint from private.app_ops_backup_seen s
  join pg_class c on c.relname = s.name and c.relnamespace = to_regnamespace('ops_backup')
  where s.first_seen_at < now() - interval '7 days' and s.name ~ '^[0-9]{14}_[a-z0-9_]+_[0-9]+$'
    and exists (select 1 from supabase_migrations.schema_migrations m where m.version = left(s.name, 14))), 0)::text
union all select 'other public indexes hash', md5(string_agg(indexname || ':' || md5(indexdef), ',' order by indexname))
  from pg_indexes where schemaname = 'public' and indexname not in ('app_cloud_items_modified_idx', 'app_news_articles_list_idx')
union all select 'read only transaction', current_setting('transaction_read_only');
