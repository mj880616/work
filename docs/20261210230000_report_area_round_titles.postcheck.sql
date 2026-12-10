-- SELECT only. 채운 수 = 사전 확인 'empty reports' − 이 확인 'empty reports'(정확한 건수는 실행 표 한 줄: filled·left_empty·round_filled·round_left·notes_synced).
-- SELECT only. pg_catalog·migration 기록과 보고·노트·실행 표의 개수만 읽는다(행 값 없음). 적용 뒤 예/아니오 항목 모두 예, 되돌린 뒤에도 모두 예.
-- expect: empty reports = 기록
-- expect: series reports without round = 기록
-- expect: report notes under a series = 기록
-- expect: pending resyncs = 기록
with history as (select count(*) filter(where name='report_area_round_titles') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261210230000'),
parts as (select (to_regclass('public.app_report_area_fills') is not null)::int+(to_regclass('public.app_report_area_fill_runs') is not null)::int
  +(to_regclass('public.app_report_round_fills') is not null)::int
  +(select count(*) from pg_trigger where tgname in ('app_meetings_area_fill','app_meetings_round_fill','app_report_area_fill_run') and tgenabled='O')::int
  +(select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='private' and p.proname in ('app_report_area_key','app_report_area_head',
    'app_report_area_root','app_report_area_guess','app_report_area_fill','app_report_area_fill_run','app_record_note_report_raw',
    'app_report_area_by_name','app_report_round_next','app_report_round_backfill'))::int as n),
fns as (select (select md5(prosrc) from pg_proc where oid=to_regprocedure('private.app_record_note_report_apply(uuid)')) as apply_md5,
  (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)')) as save_md5)
select 'record, parts and function texts agree' as item,case when (history.n=0 and parts.n=0 and fns.apply_md5='229c54b014bc98731c9bd6df4876493a' and fns.save_md5='199c3a1421cf5cce8fd541f981804537')
  or (history.n=1 and history.named=1 and parts.n=16 and fns.apply_md5='6f87e59923affa0dd86ff6152662a317' and fns.save_md5='1ae67ba4e09be8c70a404123f11bca45') then '예' else '아니오' end as value
  from history,parts,fns
union all select 'private functions definer with fixed path, no execute grant',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname in ('app_record_note_report_apply','app_report_area_key','app_report_area_head','app_report_area_root','app_report_area_guess',
    'app_report_area_fill','app_report_area_fill_run','app_record_note_report_raw','app_report_area_by_name','app_report_round_next','app_report_round_backfill')
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'note save function: definer, authenticated only',case when exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)')
  and p.prosecdef and p.proconfig=array['search_path=""'] and has_function_privilege('authenticated',p.oid,'execute')
  and not has_function_privilege('anon',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute')) then '예' else '아니오' end
union all select 'new tables: RLS on, no policy, no API privilege',case when not exists(select 1 from pg_class c
  where c.oid in (to_regclass('public.app_report_area_fills'),to_regclass('public.app_report_area_fill_runs'),to_regclass('public.app_report_round_fills'))
  and (not c.relrowsecurity or exists(select 1 from pg_policy where polrelid=c.oid)
    or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('authenticated',c.oid,'select,insert,update,delete')
    or has_table_privilege('service_role',c.oid,'select,insert,update,delete'))) then '예' else '아니오' end
union all select 'reports table RLS on, no anon privilege',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_meetings'))
  and not has_table_privilege('anon','public.app_meetings','select,insert,update,delete') then '예' else '아니오' end
union all select 'no mirror mark left',case when not exists(select 1 from public.app_record_note_sync_marks) then '예' else '아니오' end
union all select 'empty reports',(select count(*)::text from public.app_meetings m where m.deleted_at is null and m.activity_kind is distinct from 'oneline'
  and m.business_area_id is null and m.project_id is null and not m.business_area_none)
union all select 'series reports without round',(select count(*)::text from public.app_meetings m where m.deleted_at is null and m.activity_kind is distinct from 'oneline'
  and m.round_no is null and nullif(btrim(coalesce(m.series_name,'')),'') is not null)
union all select 'report notes under a series',(select count(*)::text from public.app_notes n where n.record_kind='report' and n.parent_note_id is not null)
union all select 'pending resyncs',(select count(*)::text from public.app_record_note_pending);
