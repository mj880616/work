-- SELECT only. Works after apply (record + tables) and after rollback/dry-run (no record + no tables). Aggregates only; no row values.
-- 적용 뒤 기대: migration recorded 예 / tables and helpers 예 / RLS on both 예 / one owner policy each 예 / anon service_role or public privilege 아니오 /
--   authenticated insert or update whole table 아니오 / authenticated update of id workspace_id created_at 아니오 / helpers immutable invoker 예 /
--   folder view function accepts wardrobe 예 / triggers 0 / rows 0 0.
-- expect: anon service_role or public privilege = 아니오
-- expect: authenticated insert or update whole table = 아니오
-- expect: authenticated update of id workspace_id created_at = 아니오
-- expect: triggers = 0
-- expect: rows = 기록
-- 되돌린 뒤 기대: migration recorded 아니오 / tables and helpers 아니오 / folder view function accepts wardrobe 아니오(나머지 줄은 '해당 없음').
with m as (select to_regclass('public.app_body_measures') as oid), s as (select to_regclass('public.app_body_shapes') as oid),
 f as (select to_regprocedure('private.app_drawing_svg_ok(text)') as a, to_regprocedure('private.app_body_json_ok(text,jsonb)') as b)
select 'migration recorded' as item,case when exists(select 1 from supabase_migrations.schema_migrations where version='20261216223000' and name='wardrobe_body') then '예' else '아니오' end as value
union all select 'tables and helpers',case when (select oid from m) is not null and (select oid from s) is not null and (select a from f) is not null and (select b from f) is not null then '예' else '아니오' end
union all select 'RLS on both',case when (select oid from m) is null then '해당 없음'
  when (select count(*) from pg_class where oid in ((select oid from m),(select oid from s)) and relrowsecurity and not relforcerowsecurity)=2 then '예' else '아니오' end
union all select 'one owner policy each',case when (select oid from m) is null then '해당 없음'
  when (select count(*) from pg_policy where polrelid in ((select oid from m),(select oid from s)) and polpermissive and polcmd='*'
        and polroles=array[to_regrole('authenticated')::oid] and pg_get_expr(polqual,polrelid)='private.app_is_workspace_owner(workspace_id)'
        and pg_get_expr(polwithcheck,polrelid)='private.app_is_workspace_owner(workspace_id)')=2
   and (select count(*) from pg_policy where polrelid in ((select oid from m),(select oid from s)))=2 then '예' else '아니오' end
union all select 'anon service_role or public privilege',case when (select oid from m) is null then '해당 없음'
  when exists(select 1 from pg_class where oid in ((select oid from m),(select oid from s)) and coalesce(relacl::text,'') ~ '(^|[{,])(anon|service_role)?=')
    or exists(select 1 from pg_attribute where attrelid in ((select oid from m),(select oid from s)) and attacl::text ~ '(^|[{,])(anon|service_role)?=') then '예' else '아니오' end
union all select 'authenticated insert or update whole table',case when (select oid from m) is null then '해당 없음'
  when has_table_privilege('authenticated',(select oid from m),'insert,update') or has_table_privilege('authenticated',(select oid from s),'insert,update') then '예' else '아니오' end
union all select 'authenticated update of id workspace_id created_at',case when (select oid from m) is null then '해당 없음'
  when has_column_privilege('authenticated',(select oid from m),'id','update') or has_column_privilege('authenticated',(select oid from m),'workspace_id','update')
    or has_column_privilege('authenticated',(select oid from m),'created_at','update') or has_column_privilege('authenticated',(select oid from s),'id','update')
    or has_column_privilege('authenticated',(select oid from s),'workspace_id','update') or has_column_privilege('authenticated',(select oid from s),'created_at','update') then '예' else '아니오' end
union all select 'helpers immutable invoker',case when (select a from f) is null then '해당 없음'
  when (select count(*) from pg_proc where oid in ((select a from f),(select b from f)) and not prosecdef and provolatile='i' and proconfig=array['search_path=""'])=2
   and not has_function_privilege('anon',(select a from f),'execute') and not has_function_privilege('anon',(select b from f),'execute') then '예' else '아니오' end
union all select 'folder view function accepts wardrobe',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='2682a526b97e87b2a78a275d062605bd')=1
  and has_function_privilege('authenticated',to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)'),'execute')
  and not has_function_privilege('anon',to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)'),'execute') then '예' else '아니오' end
union all select 'triggers',case when (select oid from m) is null then '해당 없음' else (select count(*) from pg_trigger where tgrelid in ((select oid from m),(select oid from s)) and not tgisinternal)::text end
union all select 'rows',case when (select oid from m) is null then '해당 없음' else
  (select reltuples::bigint::text from pg_class where oid=(select oid from m))||' '||(select reltuples::bigint::text from pg_class where oid=(select oid from s)) end;
