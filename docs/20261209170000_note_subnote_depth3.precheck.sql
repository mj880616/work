-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 노트 표의 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 세 단계보다 깊은 노트 수·recent migrations는 기록만.
-- expect: notes deeper than 3 levels = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261209170000') then '예' else '아니오' end as value
union all select 'note parent migration recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261203120000' and name='note_parent') then '예' else '아니오' end
union all select 'guard function is the depth 10 version',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_note_parent_guard()') and prosecdef
  and length(prosrc)=1185 and md5(prosrc)='34ef379d314c57b4f96f26d75adbb2f9') then '예' else '아니오' end
union all select 'cascade function and trigger absent',case when to_regprocedure('private.app_note_trash_cascade()') is null
  and not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_notes') and tgname='app_notes_trash_cascade') then '예' else '아니오' end
union all select 'guard and trash triggers on',case when (select count(*) from pg_trigger where tgrelid=to_regclass('public.app_notes')
  and tgname in ('app_notes_parent_guard','app_notes_a_trash_before_delete') and tgenabled='O')=2 then '예' else '아니오' end
union all select 'notes policies are owner plus trash hidden',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_notes'))=2
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='notes_owner_all' and polpermissive)
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='app_notes_trash_hidden' and not polpermissive) then '예' else '아니오' end
union all select 'anon has no notes privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'notes deeper than 3 levels',(select count(*)::text from public.app_notes a join public.app_notes b on b.id=a.parent_note_id join public.app_notes c on c.id=b.parent_note_id where c.parent_note_id is not null)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
