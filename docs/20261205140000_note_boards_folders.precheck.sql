-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 모두 예. recent migrations는 기록만.
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261205140000') then '예' else '아니오' end as value
union all select 'workspace members and profiles with view_prefs',case when to_regclass('public.app_workspaces') is not null and to_regclass('public.app_workspace_members') is not null
  and exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_profiles') and attname='view_prefs' and atttypid='jsonb'::regtype and not attisdropped) then '예' else '아니오' end
union all select 'owner function',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then '예' else '아니오' end
union all select 'new tables and functions absent',case when to_regclass('public.app_note_boards') is null and to_regclass('public.app_note_board_folders') is null
  and to_regprocedure('private.app_note_board_folder_tree_guard()') is null and to_regprocedure('private.app_note_board_folder_lift()') is null
  and to_regprocedure('private.app_note_board_guard()') is null then '예' else '아니오' end
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
