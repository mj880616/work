-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 기록 표·노트의 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·recent migrations는 기록만.
-- expect: record notes = 기록
-- expect: pending resyncs = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261210110000') then '예' else '아니오' end as value
union all select 'record notes mirror recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261210100000' and name='record_notes_mirror') then '예' else '아니오' end
union all select 'save function and helpers absent',case when to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)') is null
  and not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'app\_record\_writeback\_%') then '예' else '아니오' end
union all select 'mirror marks table and functions present',case when to_regclass('public.app_record_note_sync_marks') is not null
  and to_regprocedure('private.app_record_note_syncing()') is not null and to_regprocedure('private.app_record_note_text(jsonb)') is not null
  and to_regprocedure('private.app_is_workspace_owner(uuid)') is not null then '예' else '아니오' end
union all select 'mirror and guard triggers on',case when (select count(*) from pg_trigger where tgname in ('app_record_note_guard','app_record_note_updates_ins','app_record_note_updates_upd','app_record_note_meeting') and tgenabled='O')=4 then '예' else '아니오' end
union all select 'org record columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_suborganization_updates') and not attisdropped
  and attname in ('id','organization_id','created_by','raw_text','detail_text','doc','occurred_at','deleted_at','updated_at'))=9 then '예' else '아니오' end
union all select 'meeting columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_meetings') and not attisdropped
  and attname in ('id','workspace_id','title','series_name','location','round_no','meeting_at','deleted_at'))=8 then '예' else '아니오' end
union all select 'four tables RLS on',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_suborganization_updates'),
  to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings')))=4 then '예' else '아니오' end
union all select 'anon has no notes, records or reports privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete')
  and not has_table_privilege('anon','public.app_suborganization_updates','select,insert,update,delete')
  and not has_table_privilege('anon','public.app_meetings','select,insert,update,delete') then '예' else '아니오' end
union all select 'sync marks have no API privilege',case when not has_table_privilege('authenticated','public.app_record_note_sync_marks','select,insert,update,delete') then '예' else '아니오' end
union all select 'record notes',(select count(*)::text from public.app_notes where record_kind is not null)
union all select 'pending resyncs',(select count(*)::text from public.app_record_note_pending)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
