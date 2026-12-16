-- SELECT only. 적용 뒤 모두 예. pg_catalog·migration 기록을 읽고, 음주 챙길 것은 개수만 본다(내용 안 읽음).
-- expect: history row = 예
-- expect: entries fkey without kind = 예
-- expect: drink log check validated = 예
-- expect: no drink track outside log = 예
-- expect: reshape function definer for authenticated only = 예
-- expect: kind check trigger invoker and enabled = 예
-- expect: shape still not updatable by authenticated = 예
-- expect: no anon or service_role on tracks and entries = 예
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261212213000' and name='repeat_track_reshape')=1 then '예' else '아니오' end as value
union all select 'entries fkey without kind',case when (select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('public.app_repeat_entries') and conname='app_repeat_entries_track_fkey')='FOREIGN KEY (track_id, workspace_id) REFERENCES app_repeat_tracks(id, workspace_id) ON DELETE CASCADE' then '예' else '아니오' end
union all select 'drink log check validated',case when exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_repeat_tracks') and conname='app_repeat_tracks_drink_log_check' and convalidated) then '예' else '아니오' end
union all select 'no drink track outside log',case when (select count(*) from public.app_repeat_tracks where shape='drink' and cadence<>'log')=0 then '예' else '아니오' end
union all select 'reshape function definer for authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_repeat_track_reshape(uuid,timestamptz,text,text,text,integer,integer[],jsonb,integer,timestamptz)')
    and prosecdef and proconfig=array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'kind check trigger invoker and enabled',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_repeat_entry_kind_check()') and not prosecdef and proconfig=array['search_path=""']
    and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('authenticated',oid,'execute'))=1
    and exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_repeat_entries') and tgname='app_repeat_entries_a_kind' and tgenabled='O') then '예' else '아니오' end
union all select 'shape still not updatable by authenticated',case when not has_column_privilege('authenticated','public.app_repeat_tracks','shape','update') and not has_column_privilege('authenticated','public.app_repeat_entries','kind','update') then '예' else '아니오' end
union all select 'no anon or service_role on tracks and entries',case when (select count(*) from unnest(array['public.app_repeat_tracks','public.app_repeat_entries']) t(n)
    where has_table_privilege('anon',t.n,'select,insert,update,delete') or has_any_column_privilege('anon',t.n,'select,insert,update')
       or has_table_privilege('service_role',t.n,'select,insert,update,delete') or has_any_column_privilege('service_role',t.n,'select,insert,update'))=0 then '예' else '아니오' end;
