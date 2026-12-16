-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 노트·보고의 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·recent migrations는 기록만.
-- expect: live series notes = 기록
-- expect: series names with two or more notes = 기록
-- expect: round notes in another folder than their series note = 기록
-- expect: report notes = 기록
-- expect: pending now = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261211020000') then '예' else '아니오' end as value
union all select 'report area round titles recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261210230000' and name='report_area_round_titles') then '예' else '아니오' end
union all select 'mirror report function is NTR5 text',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_record_note_report_apply(uuid)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='6f87e59923affa0dd86ff6152662a317') then '예' else '아니오' end
union all select 'new tables, functions and trigger absent',case when to_regclass('public.app_report_series_backup') is null and to_regclass('public.app_report_series_runs') is null
  and to_regprocedure('private.app_report_series_root(uuid,uuid)') is null and to_regprocedure('private.app_report_series_place(uuid,text)') is null
  and to_regprocedure('private.app_report_series_has_text(jsonb,text)') is null and to_regprocedure('private.app_report_series_note(uuid,text,uuid,uuid,text)') is null
  and to_regprocedure('private.app_report_series_tidy(uuid,uuid)') is null and to_regprocedure('private.app_report_series_run()') is null
  and not exists(select 1 from pg_trigger where tgname='app_report_series_run') then '예' else '아니오' end
union all select 'mirror, guard, sub-note and trash triggers on',case when (select count(*) from pg_trigger where tgname in ('app_record_note_meeting','app_record_note_guard',
  'app_notes_parent_guard','app_notes_trash_cascade') and tgenabled='O')=4 then '예' else '아니오' end
union all select 'series unique index present',case when to_regclass('public.app_notes_record_series_unique') is not null then '예' else '아니오' end
union all select 'notes and reports RLS on',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_meetings')))=2 then '예' else '아니오' end
union all select 'live series notes',(select count(*)::text from public.app_notes n where n.record_kind='report_series' and n.deleted_at is null)
union all select 'series names with two or more notes',(select count(*)::text from (select 1 from public.app_notes n where n.record_kind='report_series' and n.deleted_at is null
  group by n.workspace_id,n.record_props->>'series' having count(*)>1) d)
union all select 'round notes in another folder than their series note',(select count(*)::text from public.app_notes c join public.app_notes p on p.id=c.parent_note_id
  where c.record_kind='report' and c.deleted_at is null and p.record_kind='report_series' and (c.metadata->>'folder_id') is distinct from (p.metadata->>'folder_id'))
union all select 'report notes',(select count(*)::text from public.app_notes n where n.record_kind='report')
union all select 'pending now',(select count(*)::text from public.app_record_note_pending)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
