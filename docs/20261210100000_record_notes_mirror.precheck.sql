-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 기록 표의 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·recent migrations는 기록만(3단계 소급 규모를 보는 숫자, 내용 없음).
-- expect: orgs with live records = 기록
-- expect: live org records = 기록
-- expect: live reports = 기록
-- expect: notes = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261210100000') then '예' else '아니오' end as value
union all select 'note subnote depth3 recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261209170000' and name='note_subnote_depth3') then '예' else '아니오' end
union all select 'record columns absent',case when not exists(select 1 from pg_attribute where attrelid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))
  and not attisdropped and attname in ('record_kind','record_ref','record_props','record_role')) then '예' else '아니오' end
union all select 'record tables functions triggers absent',case when to_regclass('public.app_record_note_pending') is null and to_regclass('public.app_record_note_sync_marks') is null
  and not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'app\_record\_note\_%')
  and not exists(select 1 from pg_trigger where tgname like 'app\_record\_note\_%') then '예' else '아니오' end
union all select 'note guard and trash triggers on',case when (select count(*) from pg_trigger where tgrelid=to_regclass('public.app_notes')
  and tgname in ('app_notes_parent_guard','app_notes_trash_cascade','app_notes_a_trash_before_delete') and tgenabled='O')=3 then '예' else '아니오' end
union all select 'five tables RLS on',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders'),
  to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings')))=5 then '예' else '아니오' end
union all select 'anon has no notes or folders privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete')
  and not has_table_privilege('anon','public.app_note_folders','select,insert,update,delete') then '예' else '아니오' end
union all select 'folder insert and update are column grants only',case when not has_table_privilege('authenticated','public.app_note_folders','insert')
  and not has_table_privilege('authenticated','public.app_note_folders','update') then '예' else '아니오' end
union all select 'meeting columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_meetings') and not attisdropped
  and attname in ('title','series_name','meeting_at','round_no','location','project_id','business_area_id','business_area_none','transcript_text','transcript_doc','notes','notes_doc','next_plan','deleted_at'))=14 then '예' else '아니오' end
union all select 'folder word sources present',case when (select count(*) from pg_attribute where not attisdropped and ((attrelid=to_regclass('public.app_profiles') and attname in ('custom_words','user_id'))
  or (attrelid=to_regclass('public.app_workspace_members') and attname in ('workspace_id','user_id','role'))
  or (attrelid=to_regclass('public.app_operator_features') and attname in ('workspace_id','feature'))))=7 then '예' else '아니오' end
union all select 'orgs with live records',(select count(distinct organization_id)::text from public.app_suborganization_updates where deleted_at is null)
union all select 'live org records',(select count(*)::text from public.app_suborganization_updates where deleted_at is null)
union all select 'live reports',(select count(*)::text from public.app_meetings where deleted_at is null)
union all select 'notes',(select count(*)::text from public.app_notes)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
