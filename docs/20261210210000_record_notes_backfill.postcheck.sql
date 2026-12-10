-- SELECT only. pg_catalog·migration 기록과 노트·실행 표의 개수만 읽는다(행 값 없음). 적용 뒤 예/아니오 항목 모두 예, 되돌린 뒤에도 모두 예.
-- expect: record notes org = 기록
-- expect: record notes report = 기록
-- expect: record notes series = 기록
-- expect: pending resyncs = 기록
with history as (select count(*) filter(where name='record_notes_backfill') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261210210000'),
parts as (select (to_regclass('public.app_record_note_backfill_runs') is not null)::int+(to_regprocedure('private.app_record_note_backfill()') is not null)::int
  +(select count(*) from pg_trigger where tgname='app_record_note_backfill_run' and tgenabled='O')::int as n)
select 'record and backfill parts agree' as item,case when (history.n=0 and parts.n=0) or (history.n=1 and history.named=1 and parts.n=3) then '예' else '아니오' end as value
  from history,parts
union all select 'backfill function is definer with fixed path, no execute grant',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname='app_record_note_backfill'
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'backfill table: RLS on, no policy, no API privilege',case when not exists(select 1 from pg_class c where c.oid=to_regclass('public.app_record_note_backfill_runs')
  and (not c.relrowsecurity or exists(select 1 from pg_policy where polrelid=c.oid)
    or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('authenticated',c.oid,'select,insert,update,delete')
    or has_table_privilege('service_role',c.oid,'select,insert,update,delete'))) then '예' else '아니오' end
union all select 'no mirror mark left',case when not exists(select 1 from public.app_record_note_sync_marks) then '예' else '아니오' end
union all select 'record notes org',(select count(*)::text from public.app_notes where record_kind='org')
union all select 'record notes report',(select count(*)::text from public.app_notes where record_kind='report')
union all select 'record notes series',(select count(*)::text from public.app_notes where record_kind='report_series')
union all select 'pending resyncs',(select count(*)::text from public.app_record_note_pending);
