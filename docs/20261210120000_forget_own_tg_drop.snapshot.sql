-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 두 표의 상태 검사식·결정 시각 검사식과 이번 기록이 없음을 남긴다(자료만 바꾸므로 적용·되돌리기 뒤에도 같아야 한다).
select 'constraint' as kind,c.conname as name,pg_get_constraintdef(c.oid) as definition from pg_constraint c
  where c.conrelid in (to_regclass('public.app_journal_memorable'),to_regclass('public.app_todo_candidates')) and c.contype='c'
union all select 'table acl',c.relname,coalesce(c.relacl::text,'') from pg_class c where c.oid in (to_regclass('public.app_journal_memorable'),to_regclass('public.app_todo_candidates'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261210120000'
order by 1,2;
