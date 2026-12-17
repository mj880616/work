-- SELECT only. pg_catalog와 migration 기록만 읽는다(앱 표 행 값 없음). 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·함수·트리거·표가 함께 없음).
-- expect: record, functions, triggers, tables agree = 예
-- expect: work functions definer, fixed path, right execute = 예
-- expect: work tables: RLS on, no policy, no API privilege = 예
-- expect: three tables RLS on and no anon = 예
-- expect: folder record columns have no API column grant = 예
-- expect: record folder guard on with matching body = 예
with history as (select count(*) filter(where name='work_notes_mirror') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261214090000'),
fns as (select count(*) as n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='private' and p.proname like 'app\_work\_note\_%'),
pubs as (select count(*) as n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public'
  and p.proname in ('app_note_work_root_set','app_library_folder_trash','app_library_folder_note_count','app_note_work_folder_edit')),
trg as (select count(*) as n from pg_trigger where tgname like 'app\_work\_note\_%' and tgenabled='O'),
tabs as (select (to_regclass('public.app_work_note_pending') is not null)::int+(to_regclass('public.app_work_note_trash_marks') is not null)::int as n),
idx as (select (to_regclass('public.app_note_folders_work_root_unique') is not null)::int+(to_regclass('public.app_note_folders_work_ref_unique') is not null)::int as n)
select 'record, functions, triggers, tables agree' as item,case when (history.n=0 and fns.n=0 and pubs.n=0 and trg.n=0 and tabs.n=0 and idx.n=0)
  or (history.n=1 and history.named=1 and fns.n=7 and pubs.n=4 and trg.n=6 and tabs.n=2 and idx.n=2) then '예' else '아니오' end as value
  from history,fns,pubs,trg,tabs,idx
union all select 'work functions definer, fixed path, right execute',case when not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='private' and p.proname like 'app\_work\_note\_%'
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute')))
  and not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='public' and p.proname in ('app_note_work_root_set','app_library_folder_trash','app_library_folder_note_count','app_note_work_folder_edit')
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'work tables: RLS on, no policy, no API privilege',case when not exists(select 1 from pg_class c where c.oid in (to_regclass('public.app_work_note_pending'),to_regclass('public.app_work_note_trash_marks'))
  and (not c.relrowsecurity or exists(select 1 from pg_policy where polrelid=c.oid)
    or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('authenticated',c.oid,'select,insert,update,delete')
    or has_table_privilege('service_role',c.oid,'select,insert,update,delete'))) then '예' else '아니오' end
union all select 'three tables RLS on and no anon',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_library_folders'),
  to_regclass('public.app_note_folders'),to_regclass('public.app_notes')))=3
  and not has_table_privilege('anon','public.app_library_folders','select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('anon','public.app_note_folders','select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('anon','public.app_notes','select,insert,update,delete,truncate,references,trigger') then '예' else '아니오' end
union all select 'folder record columns have no API column grant',case when not exists(select 1 from pg_attribute a where a.attrelid=to_regclass('public.app_note_folders')
  and not a.attisdropped and a.attname in ('record_role','record_ref') and a.attacl is not null) then '예' else '아니오' end
union all select 'record folder guard on with matching body',case when (select count(*) from pg_trigger where tgname='app_record_note_folder_guard' and tgenabled='O')=1
  and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_record_note_folder_guard()') and prosecdef and proconfig=array['search_path=""']
    and prosrc like '%RECORD_FOLDER_SERVER_PART%'
    and ((prosrc like '%WORK_FOLDER_SERVER_PART%')=exists(select 1 from supabase_migrations.schema_migrations where version='20261214090000'))) then '예' else '아니오' end;
