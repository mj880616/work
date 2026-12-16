-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 노트의 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·recent migrations는 기록만.
-- expect: live record notes = 기록
-- expect: live record notes whose top is a server block or empty = 기록
-- expect: pending now = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261211030000') then '예' else '아니오' end as value
union all select 'report series one note recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261211020000' and name='report_series_one_note') then '예' else '아니오' end
union all select 'mirror report function is NTR6 text',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_record_note_report_apply(uuid)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='4d5eeffad65e5e3c55aba87a413f62f5') then '예' else '아니오' end
union all select 'series note function is NTR6 text',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_report_series_note(uuid,text,uuid,uuid,text)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='5215c3c0763b884df2077712ab787af1') then '예' else '아니오' end
union all select 'mirror org function is NTR4 text',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_record_note_org_apply(uuid)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='9d76d25366cc236f503b7b6568bb0b20') then '예' else '아니오' end
union all select 'new functions absent',case when to_regprocedure('private.app_record_note_top_blank(jsonb)') is null
  and to_regprocedure('private.app_record_note_drop_top_blank(jsonb)') is null and to_regprocedure('private.app_record_note_top_blank_run()') is null
  and to_regclass('public.app_record_note_top_blank_runs') is null and not exists(select 1 from pg_trigger where tgname='app_record_note_top_blank_run') then '예' else '아니오' end
union all select 'mirror and guard triggers on',case when (select count(*) from pg_trigger where tgname in ('app_record_note_meeting','app_record_note_guard') and tgenabled='O')=2 then '예' else '아니오' end
union all select 'notes and reports RLS on',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_meetings')))=2 then '예' else '아니오' end
union all select 'live record notes',(select count(*)::text from public.app_notes n where n.record_kind in ('report','org','report_series') and n.deleted_at is null)
union all select 'live record notes whose top is a server block or empty',(select count(*)::text from public.app_notes n
  where n.record_kind in ('report','org','report_series') and n.deleted_at is null
    and (pg_catalog.jsonb_typeof(n.doc->'doc'->'content') is distinct from 'array' or pg_catalog.jsonb_array_length(n.doc->'doc'->'content')=0
      or coalesce(n.doc->'doc'->'content'->0->>'type','') in ('record_body','record_line','record_detail','subnote')))
union all select 'pending now',(select count(*)::text from public.app_record_note_pending)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
