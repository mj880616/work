-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 두 표의 검사 문구·두 새 함수의 있음 여부·이번 기록이 없음을 남긴다(되돌린 뒤 같은지 대조).
select 'constraint' as kind,c.conname::text as name,pg_get_constraintdef(c.oid) as definition
  from pg_constraint c where c.conrelid in (to_regclass('public.app_repeat_entries'),to_regclass('public.app_repeat_tracks'))
  and c.conname in ('app_repeat_entries_photo_check','app_repeat_tracks_fields_check')
union all select 'function',p.oid::regprocedure::text,coalesce(array_to_string(p.proconfig,','),'')||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p where p.oid in (to_regprocedure('private.app_repeat_photo_ok(jsonb)'),to_regprocedure('private.app_repeat_goal_ok(jsonb)'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261213120000'
order by 1,2;
