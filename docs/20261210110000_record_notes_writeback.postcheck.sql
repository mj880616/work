-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·함수가 함께 없음).
with history as (select count(*) filter(where name='record_notes_writeback') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261210110000'),
fns as (select count(*) as n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where (s.nspname='private' and p.proname in ('app_record_writeback_plain','app_record_writeback_day')) or (s.nspname='public' and p.proname='app_record_note_save'))
select 'record and functions agree' as item,case when (history.n=0 and fns.n=0) or (history.n=1 and history.named=1 and fns.n=3) then '예' else '아니오' end as value
  from history,fns
union all select 'functions are definer with fixed path',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where ((s.nspname='private' and p.proname like 'app\_record\_writeback\_%') or (s.nspname='public' and p.proname='app_record_note_save'))
    and not (p.prosecdef and p.proconfig=array['search_path=""'])) then '예' else '아니오' end
union all select 'save function: authenticated only, no anon or service_role',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='public' and p.proname='app_record_note_save'
    and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute') or not has_function_privilege('authenticated',p.oid,'execute'))) then '예' else '아니오' end
union all select 'helpers have no execute grant',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname like 'app\_record\_writeback\_%'
    and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'notes, records and reports: RLS on, anon nothing',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),
  to_regclass('public.app_suborganization_updates'),to_regclass('public.app_meetings')))=3
  and not has_table_privilege('anon','public.app_notes','select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('anon','public.app_suborganization_updates','select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('anon','public.app_meetings','select,insert,update,delete,truncate,references,trigger') then '예' else '아니오' end
union all select 'mirror and guard triggers on',case when (select count(*) from pg_trigger where tgname in ('app_record_note_guard','app_record_note_updates_ins','app_record_note_updates_upd','app_record_note_meeting') and tgenabled='O')=4 then '예' else '아니오' end;
