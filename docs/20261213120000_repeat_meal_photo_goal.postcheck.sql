-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록이 없으면 옛 모양, 있으면 새 모양).
with history as (select count(*) filter(where name='repeat_meal_photo_goal') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261213120000'),
fns as (select count(*) as n from pg_proc where oid in (to_regprocedure('private.app_repeat_photo_ok(jsonb)'),to_regprocedure('private.app_repeat_goal_ok(jsonb)'))),
fn_ok as (select count(*) as n from pg_proc where oid in (to_regprocedure('private.app_repeat_photo_ok(jsonb)'),to_regprocedure('private.app_repeat_goal_ok(jsonb)'))
  and not prosecdef and proconfig=array['search_path=""'] and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute')
  and has_function_privilege('authenticated',oid,'execute')),
photo as (select count(*) as n from pg_constraint where conrelid=to_regclass('public.app_repeat_entries') and conname='app_repeat_entries_photo_check' and pg_get_constraintdef(oid) like '%app_repeat_photo_ok%'),
goal as (select count(*) as n from pg_constraint where conrelid=to_regclass('public.app_repeat_tracks') and conname='app_repeat_tracks_fields_check' and pg_get_constraintdef(oid) like '%app_repeat_goal_ok%'),
both_checks as (select count(*) as n from pg_constraint where conname in ('app_repeat_entries_photo_check','app_repeat_tracks_fields_check')
  and conrelid in (to_regclass('public.app_repeat_entries'),to_regclass('public.app_repeat_tracks')))
select 'checks, functions and history agree' as item,case when both_checks.n=2 and ((history.n=0 and fns.n=0 and photo.n=0 and goal.n=0)
  or (history.n=1 and history.named=1 and fns.n=2 and fn_ok.n=2 and photo.n=1 and goal.n=1)) then '예' else '아니오' end as ok
  from history,fns,fn_ok,photo,goal,both_checks
union all select 'RLS on, one policy each, anon nothing',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_repeat_entries'))
  and (select relrowsecurity from pg_class where oid=to_regclass('public.app_repeat_tracks'))
  and (select count(*) from pg_policy where polrelid=to_regclass('public.app_repeat_entries') and polpermissive)=1
  and (select count(*) from pg_policy where polrelid=to_regclass('public.app_repeat_tracks') and polpermissive)=1
  and not has_table_privilege('anon',to_regclass('public.app_repeat_entries'),'select,insert,update,delete')
  and not has_table_privilege('anon',to_regclass('public.app_repeat_tracks'),'select,insert,update,delete') then '예' else '아니오' end;
