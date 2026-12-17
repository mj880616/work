-- SELECT only. 적용 전 저장(캡처). 카탈로그와 migration 기록만: 지울 색인 2개의 정의, 매일 정리 함수의 본문 해시·실행권, ops_backup 표 이름·크기.
-- 되돌리기(rollback)는 색인을 이 정의 그대로 다시 만들고 함수를 14일 판으로 돌린다. 지운 백업 사본은 되살리지 않는다.
select 'index' as kind, indexname as name, indexdef as definition from pg_indexes
 where schemaname = 'public' and indexname in ('app_cloud_items_modified_idx', 'app_news_articles_list_idx')
union all select 'function', 'private.app_retention_daily()', 'prosrc_md5=' || md5(p.prosrc) || ':secdef=' || p.prosecdef::text || ':acl=' || coalesce(p.proacl::text, 'default')
  from pg_proc p where p.oid = to_regprocedure('private.app_retention_daily()')
union all select 'backup table', c.relname, (pg_total_relation_size(c.oid) / 1024)::text || 'KB'
  from pg_class c where c.relnamespace = to_regnamespace('ops_backup') and c.relkind = 'r'
union all select 'history', version, name from supabase_migrations.schema_migrations where version = '20261217130000'
order by 1, 2;
