-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·새 함수·새 트리거가 함께 없고 입력 길목이 앞 판).
with history as (select count(*) filter(where name='note_subnote_depth3') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261209170000'),
guard as (select count(*) filter(where prosrc like '%v_above >= 3%' and prosrc like '%v_above + 1 + v_height > 3%') as new_body,
    count(*) filter(where length(prosrc)=1185 and md5(prosrc)='34ef379d314c57b4f96f26d75adbb2f9') as old_body
  from pg_proc where oid=to_regprocedure('private.app_note_parent_guard()')),
cascade_fn as (select count(*) as n from pg_proc where oid=to_regprocedure('private.app_note_trash_cascade()')),
cascade_trg as (select count(*) as n from pg_trigger where tgrelid=to_regclass('public.app_notes') and tgname='app_notes_trash_cascade' and tgenabled='O')
select 'record, guard body, cascade function and trigger agree' as item,case when (history.n=0 and guard.old_body=1 and cascade_fn.n=0 and cascade_trg.n=0)
  or (history.n=1 and history.named=1 and guard.new_body=1 and cascade_fn.n=1 and cascade_trg.n=1) then '예' else '아니오' end as ok
  from history,guard,cascade_fn,cascade_trg
union all select 'note functions are definer, fixed path, no execute grant',case when not exists(select 1 from pg_proc p
  where p.oid in (to_regprocedure('private.app_note_parent_guard()'),to_regprocedure('private.app_note_trash_cascade()'))
    and not (p.prosecdef and p.proconfig=array['search_path=""'] and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))) then '예' else '아니오' end
union all select 'guard and trash triggers on',case when (select count(*) from pg_trigger where tgrelid=to_regclass('public.app_notes')
  and tgname in ('app_notes_parent_guard','app_notes_a_trash_before_delete') and tgenabled='O')=2 then '예' else '아니오' end
union all select 'notes: RLS on, owner policy plus trash hidden only',case when (select relrowsecurity and not relforcerowsecurity from pg_class where oid=to_regclass('public.app_notes'))
  and (select count(*) from pg_policy where polrelid=to_regclass('public.app_notes'))=2
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='notes_owner_all' and polpermissive)
  and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='app_notes_trash_hidden' and not polpermissive) then '예' else '아니오' end
union all select 'anon has nothing on notes',case when not (has_table_privilege('anon','public.app_notes','select,insert,update,delete,truncate,references,trigger')
  or has_any_column_privilege('anon','public.app_notes','select,insert,update,references')) then '예' else '아니오' end;
