-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄 없음).
-- expect: new migration absent = 예
-- expect: note properties applied = 예
-- expect: new table absent = 예
-- expect: new functions absent = 예
-- expect: folder timeline column absent = 예
-- expect: notes attachments and trash columns present = 예
-- expect: owner check function present = 예
-- expect: notes and folders RLS on = 예
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261217030000') then '예' else '아니오' end as value
union all select 'note properties applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261211080000' and name='note_properties')=1 then '예' else '아니오' end
union all select 'new table absent',case when to_regclass('public.app_note_timeline') is null then '예' else '아니오' end
union all select 'new functions absent',case when to_regprocedure('public.app_note_folder_set_timeline_def(uuid,jsonb)') is null and to_regprocedure('private.app_note_timeline_shape_ok(text[],jsonb,jsonb)') is null and to_regprocedure('private.app_note_timeline_before()') is null then '예' else '아니오' end
union all select 'folder timeline column absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_note_folders') and attname='timeline_def' and not attisdropped) then '예' else '아니오' end
union all select 'notes attachments and trash columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_notes') and attname in ('attachments','deleted_at') and not attisdropped)=2 then '예' else '아니오' end
union all select 'owner check function present',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then '예' else '아니오' end
union all select 'notes and folders RLS on',case when (select count(*) from pg_class where oid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders')) and relrowsecurity)=2 then '예' else '아니오' end;
