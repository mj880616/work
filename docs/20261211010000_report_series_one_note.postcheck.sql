-- SELECT only. pg_catalog·migration 기록과 노트·실행 표의 개수만 읽는다(행 값 없음). 적용 뒤 예/아니오 항목 모두 예, 되돌린 뒤에도 모두 예.
-- 정확한 건수는 실행 표 한 줄: series_before·series_after·series_trashed·reports_synced·doubles_left·misplaced_left·pending_left.
-- expect: live series notes = 기록
-- expect: series names with two or more notes = 기록
-- expect: round notes in another folder than their series note = 기록
-- expect: pending resyncs = 기록
with history as (select count(*) filter(where name='report_series_one_note') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261211010000'),
parts as (select (to_regclass('public.app_report_series_backup') is not null)::int+(to_regclass('public.app_report_series_runs') is not null)::int
  +(select count(*) from pg_trigger where tgname='app_report_series_run' and tgenabled='O')::int
  +(select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='private' and p.proname in ('app_report_series_root',
    'app_report_series_place','app_report_series_has_text','app_report_series_note','app_report_series_tidy','app_report_series_run'))::int as n),
fns as (select (select md5(prosrc) from pg_proc where oid=to_regprocedure('private.app_record_note_report_apply(uuid)')) as apply_md5)
select 'record, parts and function text agree' as item,case when (history.n=0 and parts.n=0 and fns.apply_md5='6f87e59923affa0dd86ff6152662a317')
  or (history.n=1 and history.named=1 and parts.n=9 and fns.apply_md5='4d5eeffad65e5e3c55aba87a413f62f5') then '예' else '아니오' end as value
  from history,parts,fns
union all select 'private functions definer with fixed path, no execute grant',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname in ('app_record_note_report_apply','app_report_series_root','app_report_series_place','app_report_series_has_text',
    'app_report_series_note','app_report_series_tidy','app_report_series_run')
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'new tables: RLS on, no policy, no API privilege',case when not exists(select 1 from pg_class c
  where c.oid in (to_regclass('public.app_report_series_backup'),to_regclass('public.app_report_series_runs'))
  and (not c.relrowsecurity or exists(select 1 from pg_policy where polrelid=c.oid)
    or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('authenticated',c.oid,'select,insert,update,delete')
    or has_table_privilege('service_role',c.oid,'select,insert,update,delete'))) then '예' else '아니오' end
union all select 'notes table RLS on, no anon privilege',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_notes'))
  and not has_table_privilege('anon','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'no mirror mark left',case when not exists(select 1 from public.app_record_note_sync_marks) then '예' else '아니오' end
union all select 'live series notes',(select count(*)::text from public.app_notes n where n.record_kind='report_series' and n.deleted_at is null)
union all select 'series names with two or more notes',(select count(*)::text from (select 1 from public.app_notes n where n.record_kind='report_series' and n.deleted_at is null
  group by n.workspace_id,n.record_props->>'series' having count(*)>1) d)
union all select 'round notes in another folder than their series note',(select count(*)::text from public.app_notes c join public.app_notes p on p.id=c.parent_note_id
  where c.record_kind='report' and c.deleted_at is null and p.record_kind='report_series' and (c.metadata->>'folder_id') is distinct from (p.metadata->>'folder_id'))
union all select 'pending resyncs',(select count(*)::text from public.app_record_note_pending);
