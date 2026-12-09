-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·칸·함수·트리거·표가 함께 없음).
-- 기록 개수는 사용 중에 늘 수 있어 여기서 비교하지 않는다(사전 확인에만 남김).
with history as (select count(*) filter(where name='record_notes_mirror') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261210100000'),
cols as (select count(*) as n from pg_attribute where attrelid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))
  and not attisdropped and attname in ('record_kind','record_ref','record_props','record_role')),
fns as (select count(*) as n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='private' and p.proname like 'app\_record\_note\_%'),
trg as (select count(*) as n from pg_trigger where tgname like 'app\_record\_note\_%' and tgenabled='O'),
tabs as (select (to_regclass('public.app_record_note_pending') is not null)::int+(to_regclass('public.app_record_note_sync_marks') is not null)::int as n)
select 'record, columns, functions, triggers, tables agree' as item,case when (history.n=0 and cols.n=0 and fns.n=0 and trg.n=0 and tabs.n=0)
  or (history.n=1 and history.named=1 and cols.n=5 and fns.n=16 and trg.n=8 and tabs.n=2) then '예' else '아니오' end as value
  from history,cols,fns,trg,tabs
union all select 'record functions are definer, fixed path, no execute grant',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname like 'app\_record\_note\_%'
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'record tables: RLS on, no policy, no API privilege',case when not exists(select 1 from pg_class c where c.oid in (to_regclass('public.app_record_note_pending'),to_regclass('public.app_record_note_sync_marks'))
  and (not c.relrowsecurity or exists(select 1 from pg_policy where polrelid=c.oid)
    or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('authenticated',c.oid,'select,insert,update,delete')
    or has_table_privilege('service_role',c.oid,'select,insert,update,delete'))) then '예' else '아니오' end
union all select 'notes and folders: RLS on, anon nothing',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_note_folders')))=2
  and not has_table_privilege('anon','public.app_notes','select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('anon','public.app_note_folders','select,insert,update,delete,truncate,references,trigger') then '예' else '아니오' end
union all select 'folder record columns have no API column grant',case when not exists(select 1 from pg_attribute a where a.attrelid=to_regclass('public.app_note_folders')
  and not a.attisdropped and a.attname in ('record_role','record_ref') and a.attacl is not null) then '예' else '아니오' end
union all select 'note guard and trash triggers on',case when (select count(*) from pg_trigger where tgrelid=to_regclass('public.app_notes')
  and tgname in ('app_notes_parent_guard','app_notes_trash_cascade','app_notes_a_trash_before_delete') and tgenabled='O')=3 then '예' else '아니오' end;
