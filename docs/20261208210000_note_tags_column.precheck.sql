-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 모두 예. recent migrations는 기록만.
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261208210000') then '예' else '아니오' end as value
union all select 'note parent migration recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261203120000' and name='note_parent') then '예' else '아니오' end
union all select 'notes table has no tags column or tags check',case when to_regclass('public.app_notes') is not null
  and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_notes') and attname='tags' and not attisdropped)
  and not exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_notes') and conname='app_notes_tags_check') then '예' else '아니오' end
union all select 'notes RLS on and not forced',case when exists(select 1 from pg_class where oid=to_regclass('public.app_notes') and relrowsecurity and not relforcerowsecurity) then '예' else '아니오' end
union all select 'notes policies are owner plus trash hidden',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_notes'))=2
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='notes_owner_all' and polpermissive and polcmd='*' and polroles=array[to_regrole('authenticated')::oid])
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='app_notes_trash_hidden' and not polpermissive) then '예' else '아니오' end
union all select 'anon has no notes privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'authenticated keeps table privileges',case when has_table_privilege('authenticated','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
