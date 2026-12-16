-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다(앱 표를 읽지 않음).
-- 새 표·함수 유무와 그 표가 기대는 작업공간 표의 권한·정책 개수를 기록한다(되돌린 뒤 같은지 대조).
select 'table' as kind,n as name,coalesce(to_regclass(n)::text,'absent') as definition
  from unnest(array['public.app_body_measures','public.app_body_shapes','public.app_workspaces']) n
union all select 'function',f,coalesce(to_regprocedure(f)::text,'absent')
  from unnest(array['private.app_drawing_svg_ok(text)','private.app_body_json_ok(text,jsonb)','private.app_is_workspace_owner(uuid)']) f
union all select 'function body md5','public.app_note_folder_set_table_view',coalesce((select md5(prosrc)||':'||prosecdef::text||':'||coalesce(proacl::text,'none') from pg_proc where oid=to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)')),'absent')
union all select 'table ACL',c.relname::text,c.relrowsecurity::text||':'||coalesce(c.relacl::text,'none')
  from pg_class c where c.oid=to_regclass('public.app_workspaces')
union all select 'policy count',c.relname::text,(select count(*) from pg_policy p where p.polrelid=c.oid)::text
  from pg_class c where c.oid=to_regclass('public.app_workspaces')
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261216223000'
order by 1,2;
