-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 모두 예. recent migrations는 기록만.
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261203120000') then '예' else '아니오' end as value
union all select 'trash notes migration recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261026100000' and name='trash_notes_db') then '예' else '아니오' end
union all select 'notes table has no parent_note_id column',case when to_regclass('public.app_notes') is not null
  and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_notes') and attname='parent_note_id' and not attisdropped) then '예' else '아니오' end
union all select 'guard function and trigger absent',case when to_regprocedure('private.app_note_parent_guard()') is null
  and not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_notes') and tgname='app_notes_parent_guard') then '예' else '아니오' end
union all select 'notes policies are owner plus trash hidden',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_notes'))=2
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='notes_owner_all' and polpermissive)
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='app_notes_trash_hidden' and not polpermissive) then '예' else '아니오' end
union all select 'anon has no notes privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
