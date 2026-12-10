-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 보고·노트의 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·recent migrations는 기록만.
-- expect: empty reports = 기록
-- expect: series reports without round = 기록
-- expect: reports with area none = 기록
-- expect: report notes under a series = 기록
-- expect: report notes = 기록
-- expect: pending now = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261210230000') then '예' else '아니오' end as value
union all select 'record notes backfill recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261210210000' and name='record_notes_backfill') then '예' else '아니오' end
union all select 'mirror report function is repository text',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_record_note_report_apply(uuid)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='229c54b014bc98731c9bd6df4876493a') then '예' else '아니오' end
union all select 'note save function is repository text',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='199c3a1421cf5cce8fd541f981804537') then '예' else '아니오' end
union all select 'new tables, functions and triggers absent',case when to_regclass('public.app_report_area_fills') is null and to_regclass('public.app_report_area_fill_runs') is null
  and to_regclass('public.app_report_round_fills') is null
  and to_regprocedure('private.app_report_area_guess(uuid,uuid,text,text)') is null and to_regprocedure('private.app_record_note_report_raw(text,text,jsonb)') is null
  and to_regprocedure('private.app_report_area_by_name(uuid,text,text)') is null and to_regprocedure('private.app_report_round_next()') is null
  and to_regprocedure('private.app_report_round_backfill(uuid)') is null
  and not exists(select 1 from pg_trigger where tgname in ('app_meetings_area_fill','app_meetings_round_fill','app_report_area_fill_run')) then '예' else '아니오' end
union all select 'mirror, guard and workspace triggers on',case when (select count(*) from pg_trigger where tgname in ('app_record_note_meeting','app_record_note_guard',
  'app_meetings_workspace_consistency') and tgenabled='O')=3 then '예' else '아니오' end
union all select 'report and project columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_meetings') and not attisdropped
  and attname in ('id','workspace_id','project_id','business_area_id','title','series_name','activity_kind','meeting_at','deleted_at','business_area_none','round_no'))=11
  and (select count(*) from pg_attribute where attrelid=to_regclass('public.app_spaces') and not attisdropped and attname in ('id','workspace_id','parent_id','name','deleted_at'))=5
  and (select count(*) from pg_attribute where attrelid=to_regclass('public.app_suborganizations') and not attisdropped and attname in ('id','workspace_id','name','deleted_at'))=4
  and (select count(*) from pg_attribute where attrelid=to_regclass('public.app_record_links') and not attisdropped
    and attname in ('workspace_id','organization_id','source_meeting_id','status'))=4 then '예' else '아니오' end
union all select 'three tables RLS on',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_meetings'),
  to_regclass('public.app_spaces')))=3 then '예' else '아니오' end
union all select 'empty reports',(select count(*)::text from public.app_meetings m where m.deleted_at is null and m.activity_kind is distinct from 'oneline'
  and m.business_area_id is null and m.project_id is null and not m.business_area_none)
union all select 'series reports without round',(select count(*)::text from public.app_meetings m where m.deleted_at is null and m.activity_kind is distinct from 'oneline'
  and m.round_no is null and nullif(btrim(coalesce(m.series_name,'')),'') is not null)
union all select 'reports with area none',(select count(*)::text from public.app_meetings m where m.deleted_at is null and m.business_area_none)
union all select 'report notes under a series',(select count(*)::text from public.app_notes n where n.record_kind='report' and n.parent_note_id is not null)
union all select 'report notes',(select count(*)::text from public.app_notes n where n.record_kind='report')
union all select 'pending now',(select count(*)::text from public.app_record_note_pending)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
