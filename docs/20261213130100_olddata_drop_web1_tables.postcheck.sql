-- SELECT only. 적용 뒤 SQL Editor에서 실행해 캡처한다. 모두 예여야 한다.
-- expect: tables gone = 예
-- expect: backup rows match = 예
-- expect: backups present = 예 (대상 표 수만큼)
-- 백업 사본은 ops_backup 14일 규칙으로 14일 뒤 지워진다. 필요하면 그 안에 내려받는다.
select 'tables gone' as item, case when to_regclass('public.main_project_archive_state') is null and to_regclass('public.main_upcoming_events') is null then '예' else '아니오' end as value
union all select 'backups present', (select count(*) from pg_class c where c.relnamespace = to_regnamespace('ops_backup') and c.relname in
  ('20261213130100_main_project_archive_state_1', '20261213130100_main_upcoming_events_1') and c.relkind = 'r')::text
union all select 'backup rows match', case when (select count(*) from pg_class c where c.relnamespace = to_regnamespace('ops_backup') and c.relkind = 'r'
    and c.relname in ('20261213130100_main_project_archive_state_1', '20261213130100_main_upcoming_events_1')
    and (xpath('/row/n/text()', query_to_xml(format('select count(*) n from ops_backup.%I', c.relname), false, true, '')))[1]::text::bigint
        = (obj_description(c.oid, 'pg_class')::jsonb ->> 'rows')::bigint) = (select count(*) from pg_class c where c.relnamespace = to_regnamespace('ops_backup')
    and c.relname in ('20261213130100_main_project_archive_state_1', '20261213130100_main_upcoming_events_1')) then '예' else '아니오' end
union all select 'backup rows ' || c.relname, (obj_description(c.oid, 'pg_class')::jsonb ->> 'rows') from pg_class c
  where c.relnamespace = to_regnamespace('ops_backup') and c.relkind = 'r'
    and c.relname in ('20261213130100_main_project_archive_state_1', '20261213130100_main_upcoming_events_1')
union all select 'backup not readable by API roles', case when not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'select') then '예' else '아니오' end
  from pg_class c where c.relnamespace = to_regnamespace('ops_backup') and c.relkind = 'r' and c.relname = '20261213130100_main_upcoming_events_1'
union all select 'migration recorded', case when (select count(*) from supabase_migrations.schema_migrations
  where version = '20261213130100' and name = 'olddata_drop_web1_tables') = 1 then '예' else '아니오' end;
