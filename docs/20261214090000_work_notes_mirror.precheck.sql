-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 폴더·노트 개수만 읽는다(이름·내용 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·recent migrations는 기록만(거울을 켤 때 생길 폴더 수의 규모, 내용 없음).
-- expect: new migration absent = 예
-- expect: record notes mirror applied = 예
-- expect: library depth color applied = 예
-- expect: new objects absent = 예
-- expect: record folder guard original = 예
-- expect: needed triggers on = 예
-- expect: three tables RLS on and no anon = 예
-- expect: folder record columns have no API column grant = 예
-- expect: no work folder marks yet = 예
-- expect: live library folders = 기록
-- expect: note folders = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261214090000') then '예' else '아니오' end as value
union all select 'record notes mirror applied',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261210100000' and name='record_notes_mirror')
  and exists(select 1 from supabase_migrations.schema_migrations where version='20261209170000' and name='note_subnote_depth3') then '예' else '아니오' end
union all select 'library depth color applied',case when (select count(*) from supabase_migrations.schema_migrations where (version,name) in (('20261028113000','library_folder_depth_100'),
  ('20261104213000','library_folder_color'),('20261104200500','note_folder_color')))=3 then '예' else '아니오' end
union all select 'new objects absent',case when to_regclass('public.app_work_note_pending') is null and to_regclass('public.app_work_note_trash_marks') is null
  and not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('private','public') and p.proname like 'app\_work\_note\_%')
  and to_regprocedure('public.app_note_work_root_set(uuid,boolean)') is null and to_regprocedure('public.app_library_folder_trash(uuid,text)') is null
  and to_regprocedure('public.app_library_folder_note_count(uuid)') is null
  and not exists(select 1 from pg_trigger where tgname like 'app\_work\_note\_%') then '예' else '아니오' end
union all select 'record folder guard original',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_record_note_folder_guard()') and prosecdef
  and prosrc like '%RECORD_FOLDER_SERVER_PART%' and prosrc not like '%work_root%') then '예' else '아니오' end
union all select 'needed triggers on',case when (select count(*) from pg_trigger where tgenabled='O' and ((tgrelid=to_regclass('public.app_library_folders')
  and tgname in ('app_library_folders_a_trash_before_delete','app_library_folders_lift_on_delete','app_library_folders_tree_guard'))
  or (tgrelid=to_regclass('public.app_note_folders') and tgname in ('app_note_folders_tree_guard','app_note_folders_lift_on_delete','app_record_note_folder_guard'))
  or (tgrelid=to_regclass('public.app_notes') and tgname in ('app_notes_trash_cascade','app_notes_a_trash_before_delete'))))=8 then '예' else '아니오' end
union all select 'three tables RLS on and no anon',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_library_folders'),
  to_regclass('public.app_note_folders'),to_regclass('public.app_notes')))=3
  and not has_table_privilege('anon','public.app_library_folders','select,insert,update,delete')
  and not has_table_privilege('anon','public.app_note_folders','select,insert,update,delete')
  and not has_table_privilege('anon','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'folder record columns have no API column grant',case when not exists(select 1 from pg_attribute a where a.attrelid=to_regclass('public.app_note_folders')
  and not a.attisdropped and a.attname in ('record_role','record_ref') and a.attacl is not null)
  and not has_table_privilege('authenticated','public.app_note_folders','insert') and not has_table_privilege('authenticated','public.app_note_folders','update') then '예' else '아니오' end
union all select 'no work folder marks yet',case when not exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_note_folders')
  and conname='app_note_folders_record_shape_check' and pg_get_constraintdef(oid) like '%work%') then '예' else '아니오' end
union all select 'live library folders',(select count(*)::text from public.app_library_folders where deleted_at is null)
union all select 'note folders',(select count(*)::text from public.app_note_folders)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
