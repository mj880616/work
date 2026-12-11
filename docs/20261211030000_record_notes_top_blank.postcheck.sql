-- SELECT only. pg_catalog·migration 기록과 노트의 개수만 읽는다(행 값 없음). 적용 뒤 예/아니오 항목 모두 예, 되돌린 뒤에도 모두 예.
-- 정확한 소급 건수는 실행 표 한 줄: needed_before·reports_synced·orgs_synced·series_given_blank·needed_after·pending_left.
-- expect: live record notes = 기록
-- expect: pending resyncs = 기록
with history as (select count(*) filter(where name='record_notes_top_blank') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261211030000'),
helpers as (select (to_regprocedure('private.app_record_note_top_blank(jsonb)') is not null)::int+(to_regprocedure('private.app_record_note_drop_top_blank(jsonb)') is not null)::int
  +(to_regprocedure('private.app_record_note_top_blank_run()') is not null)::int+(to_regclass('public.app_record_note_top_blank_runs') is not null)::int
  +(select count(*) from pg_trigger where tgname='app_record_note_top_blank_run' and tgenabled='O')::int as n),
fns as (select (select md5(prosrc) from pg_proc where oid=to_regprocedure('private.app_record_note_report_apply(uuid)')) as rep,
  (select md5(prosrc) from pg_proc where oid=to_regprocedure('private.app_report_series_note(uuid,text,uuid,uuid,text)')) as ser,
  (select md5(prosrc) from pg_proc where oid=to_regprocedure('private.app_record_note_org_apply(uuid)')) as org)
select 'record, helpers and function text agree' as item,case when (history.n=0 and helpers.n=0 and fns.rep='4d5eeffad65e5e3c55aba87a413f62f5' and fns.ser='5215c3c0763b884df2077712ab787af1' and fns.org='9d76d25366cc236f503b7b6568bb0b20')
  or (history.n=1 and history.named=1 and helpers.n=5 and fns.rep='2c91eefe005505bbf9b0cd9e82ca9088' and fns.ser='bfa3a64b3b38740ba36a7dba4a32959c' and fns.org='29ed51a2e4ac14cd54723b0bbc425088') then '예' else '아니오' end as value
  from history,helpers,fns
union all select 'private functions definer with fixed path, no execute grant',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname in ('app_record_note_top_blank','app_record_note_drop_top_blank','app_record_note_top_blank_run','app_record_note_report_apply','app_report_series_note','app_record_note_org_apply')
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'run table: RLS on, no policy, no API privilege',case when to_regclass('public.app_record_note_top_blank_runs') is null or ((select relrowsecurity from pg_class where oid=to_regclass('public.app_record_note_top_blank_runs'))
  and not exists(select 1 from pg_policy where polrelid=to_regclass('public.app_record_note_top_blank_runs'))
  and not has_table_privilege('anon','public.app_record_note_top_blank_runs','select,insert,update,delete')
  and not has_table_privilege('authenticated','public.app_record_note_top_blank_runs','select,insert,update,delete')
  and not has_table_privilege('service_role','public.app_record_note_top_blank_runs','select,insert,update,delete')) then '예' else '아니오' end
union all select 'notes table RLS on, no anon privilege',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_notes'))
  and not has_table_privilege('anon','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'no mirror mark left',case when not exists(select 1 from public.app_record_note_sync_marks) then '예' else '아니오' end
union all select 'applied: no live record note without a top line (outside pending workspaces)',case when (select n from history)=0
  or not exists(select 1 from public.app_notes n where n.record_kind in ('report','org','report_series') and n.deleted_at is null
    and (pg_catalog.jsonb_typeof(n.doc->'doc'->'content') is distinct from 'array' or pg_catalog.jsonb_array_length(n.doc->'doc'->'content')=0
      or coalesce(n.doc->'doc'->'content'->0->>'type','') in ('record_body','record_line','record_detail','subnote'))
    and not exists(select 1 from public.app_record_note_pending x where x.workspace_id=n.workspace_id)) then '예' else '아니오' end
union all select 'live record notes',(select count(*)::text from public.app_notes n where n.record_kind in ('report','org','report_series') and n.deleted_at is null)
union all select 'pending resyncs',(select count(*)::text from public.app_record_note_pending);
