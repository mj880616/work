-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). Aggregates only; no row values. pg_catalog·migration 기록만 읽는다.
-- 적용 전 기대: new migration absent 예 / owner helper 예 / new tables and helpers absent 예 / folder view function is the note_properties version 예. recent migrations는 기록만.
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261216223000') then '예' else '아니오' end as value
union all select 'owner helper',case when to_regclass('public.app_workspaces') is not null
  and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then '예' else '아니오' end
union all select 'new tables and helpers absent',case when to_regclass('public.app_body_measures') is null and to_regclass('public.app_body_shapes') is null
  and to_regprocedure('private.app_drawing_svg_ok(text)') is null and to_regprocedure('private.app_body_json_ok(text,jsonb)') is null then '예' else '아니오' end
union all select 'folder view function is the note_properties version',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='0f7a4f3b5a64886e7fa0b205b1734f7b')=1 then '예' else '아니오' end
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
