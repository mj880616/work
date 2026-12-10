-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·새 함수·트리거가 함께 없고 두 함수가 원문).
with history as (select count(*) filter(where name='record_notes_linked') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261210200000'),
fns as (select count(*) as n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname in ('app_record_note_on_links','app_record_note_on_linked_note')),
trg as (select count(*) as n from pg_trigger where tgname in ('app_record_note_links_ins','app_record_note_links_upd','app_record_note_links_del','app_record_note_linked_note') and tgenabled='O'),
src as (select count(*) as n from pg_proc where (oid=to_regprocedure('private.app_record_note_org_apply(uuid)') and md5(prosrc)='bc68ea131170b6ed1439eb3a00ed62f0')
  or (oid=to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)') and md5(prosrc)='4b5b7dd256ed3da3b1c3dc3fdd2db606'))
select 'record, functions and triggers agree' as item,case when (history.n=0 and fns.n=0 and trg.n=0 and src.n=2)
  or (history.n=1 and history.named=1 and fns.n=2 and trg.n=4 and src.n=0) then '예' else '아니오' end as value
  from history,fns,trg,src
union all select 'record note functions are definer with fixed path, no execute grant',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname in ('app_record_note_org_apply','app_record_note_on_links','app_record_note_on_linked_note')
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'save function: authenticated only, no anon or service_role',case when (select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='public' and p.proname='app_record_note_save' and p.prosecdef and p.proconfig=array['search_path=""']
    and not has_function_privilege('anon',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute')
    and has_function_privilege('authenticated',p.oid,'execute'))=1 then '예' else '아니오' end
union all select 'notes and links: RLS on, anon nothing',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_record_links')))=2
  and not has_table_privilege('anon','public.app_notes','select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('anon','public.app_record_links','select,insert,update,delete,truncate,references,trigger') then '예' else '아니오' end
union all select 'mirror and guard triggers on',case when (select count(*) from pg_trigger where tgname in ('app_record_note_guard','app_record_note_updates_ins','app_record_note_updates_upd','app_record_note_meeting') and tgenabled='O')=4 then '예' else '아니오' end;
