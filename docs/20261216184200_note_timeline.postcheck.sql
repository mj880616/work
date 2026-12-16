-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄 없음). 적용 뒤 모두 예.
-- expect: history row = 예
-- expect: timeline RLS on with one owner policy = 예
-- expect: authenticated column grants as designed = 예
-- expect: no anon or service_role = 예
-- expect: invoker functions with empty search_path = 예
-- expect: folder function definer authenticated only = 예
-- expect: folder timeline column not directly writable = 예
-- expect: trigger enabled = 예
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261216184200' and name='note_timeline')=1 then '예' else '아니오' end as value
union all select 'timeline RLS on with one owner policy',case when exists(select 1 from pg_class c where c.oid=to_regclass('public.app_note_timeline') and c.relrowsecurity
    and (select count(*) from pg_policy p where p.polrelid=c.oid)=1
    and exists(select 1 from pg_policy p where p.polrelid=c.oid and p.polroles=array[to_regrole('authenticated')::oid] and pg_get_expr(p.polqual,p.polrelid) like '%app_is_workspace_owner%' and pg_get_expr(p.polwithcheck,p.polrelid) like '%app_is_workspace_owner%')) then '예' else '아니오' end
union all select 'authenticated column grants as designed',case when has_table_privilege('authenticated','public.app_note_timeline','select') and not has_table_privilege('authenticated','public.app_note_timeline','insert,update,delete,truncate')
    and has_column_privilege('authenticated','public.app_note_timeline','note_id','insert') and has_column_privilege('authenticated','public.app_note_timeline','photo_files','insert')
    and not has_column_privilege('authenticated','public.app_note_timeline','workspace_id','insert') and not has_column_privilege('authenticated','public.app_note_timeline','source','insert')
    and has_column_privilege('authenticated','public.app_note_timeline','deleted_at','update') and not has_column_privilege('authenticated','public.app_note_timeline','note_id','update')
    and not has_column_privilege('authenticated','public.app_note_timeline','version','update') and not has_column_privilege('authenticated','public.app_note_timeline','updated_at','update') then '예' else '아니오' end
union all select 'no anon or service_role',case when not has_table_privilege('anon','public.app_note_timeline','select,insert,update,delete') and not has_any_column_privilege('anon','public.app_note_timeline','select,insert,update')
    and not has_table_privilege('service_role','public.app_note_timeline','select,insert,update,delete') and not has_any_column_privilege('service_role','public.app_note_timeline','select,insert,update') then '예' else '아니오' end
union all select 'invoker functions with empty search_path',case when (select count(*) from pg_proc where oid in (to_regprocedure('private.app_note_timeline_shape_ok(text[],jsonb,jsonb)'),to_regprocedure('private.app_note_timeline_before()'))
    and not prosecdef and proconfig=array['search_path=""'] and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=2 then '예' else '아니오' end
union all select 'folder function definer authenticated only',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_note_folder_set_timeline_def(uuid,jsonb)') and prosecdef and proconfig=array['search_path=""'])
    and has_function_privilege('authenticated','public.app_note_folder_set_timeline_def(uuid,jsonb)','execute') and not has_function_privilege('anon','public.app_note_folder_set_timeline_def(uuid,jsonb)','execute')
    and not has_function_privilege('service_role','public.app_note_folder_set_timeline_def(uuid,jsonb)','execute') then '예' else '아니오' end
union all select 'folder timeline column not directly writable',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_note_folders') and attname='timeline_def' and not attisdropped)
    and not has_column_privilege('authenticated','public.app_note_folders','timeline_def','insert,update') and not has_column_privilege('anon','public.app_note_folders','timeline_def','select,insert,update') then '예' else '아니오' end
union all select 'trigger enabled',case when (select count(*) from pg_trigger where tgenabled='O' and tgname='app_note_timeline_before' and tgrelid=to_regclass('public.app_note_timeline'))=1 then '예' else '아니오' end;
