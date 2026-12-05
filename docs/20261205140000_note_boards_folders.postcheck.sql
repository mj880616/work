-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·표·함수가 함께 없음).
with t as (select to_regclass('public.app_note_boards') as b,to_regclass('public.app_note_board_folders') as f),
history as (select count(*) filter(where name='note_boards_folders') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261205140000')
select 'tables functions and history agree' as item,case when
  (history.n=0 and t.b is null and t.f is null and to_regprocedure('private.app_note_board_folder_tree_guard()') is null and to_regprocedure('private.app_note_board_folder_lift()') is null and to_regprocedure('private.app_note_board_guard()') is null)
  or (history.n=1 and history.named=1 and t.b is not null and t.f is not null
      and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_note_board_folder_tree_guard()') and not prosecdef and proconfig=array['search_path=""'] and prosrc like '%if v_above >= 100 then%' and prosrc like '%if v_above + v_height > 100 then%')
      and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_note_board_folder_lift()') and not prosecdef and proconfig=array['search_path=""'])
      and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_note_board_guard()') and not prosecdef and proconfig=array['search_path=""'] and prosrc like '%>= 100%')) then '예' else '아니오' end as ok
  from t,history
union all select 'RLS on, 1 owner policy each for authenticated only, 3 triggers',case when (select f from t) is null or (
  (select relrowsecurity from pg_class where oid=(select f from t)) and (select relrowsecurity from pg_class where oid=(select b from t))
  and (select count(*) from pg_policy where polrelid=(select f from t))=1 and (select count(*) from pg_policy where polrelid=(select b from t))=1
  and not exists(select 1 from pg_policy where polrelid in ((select f from t),(select b from t)) and not (polroles=array[to_regrole('authenticated')::oid]))
  and (select count(*) from pg_trigger where tgrelid=(select f from t) and not tgisinternal)=2
  and (select count(*) from pg_trigger where tgrelid=(select b from t) and not tgisinternal)=1) then '예' else '아니오' end
union all select 'anon PUBLIC service_role have nothing',case when (select f from t) is null or (
  not has_table_privilege('anon',(select f from t),'select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('anon',(select b from t),'select,insert,update,delete,truncate,references,trigger')
  and not has_any_column_privilege('anon',(select f from t),'select,insert,update,references')
  and not has_any_column_privilege('anon',(select b from t),'select,insert,update,references')
  and not has_table_privilege('service_role',(select f from t),'select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('service_role',(select b from t),'select,insert,update,delete,truncate,references,trigger')
  and not has_any_column_privilege('service_role',(select f from t),'select,insert,update,references')
  and not has_any_column_privilege('service_role',(select b from t),'select,insert,update,references')
  and not exists(select 1 from pg_class where oid in ((select f from t),(select b from t)) and relacl::text ~ '(^|[{,])=')) then '예' else '아니오' end
union all select 'authenticated: read delete, insert and update named columns only',case when (select f from t) is null or (
  has_table_privilege('authenticated',(select f from t),'select') and has_table_privilege('authenticated',(select f from t),'delete')
  and has_table_privilege('authenticated',(select b from t),'select') and has_table_privilege('authenticated',(select b from t),'delete')
  and has_column_privilege('authenticated',(select b from t),'id','insert') and has_column_privilege('authenticated',(select b from t),'bg','update')
  and not has_column_privilege('authenticated',(select b from t),'created_at','insert')
  and not has_column_privilege('authenticated',(select b from t),'id','update')
  and not has_column_privilege('authenticated',(select b from t),'workspace_id','update')
  and has_column_privilege('authenticated',(select f from t),'id','insert') and has_column_privilege('authenticated',(select f from t),'parent_id','update')
  and not has_column_privilege('authenticated',(select f from t),'created_at','insert')
  and not has_column_privilege('authenticated',(select f from t),'workspace_id','update')
  and not has_column_privilege('authenticated',(select f from t),'id','update')
  and not has_table_privilege('authenticated',(select f from t),'truncate,references,trigger')
  and not has_table_privilege('authenticated',(select b from t),'truncate,references,trigger')) then '예' else '아니오' end;
