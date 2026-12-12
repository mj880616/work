-- SELECT only. 적용 뒤 예/아니오 항목은 모두 예. pg_catalog·migration 기록만 읽는다(앱 표 줄·이름·본문 없음).
-- 표 권한 해시는 사전 확인과 같아야 한다(칸·정책만 더했고 표 권한은 그대로).
-- expect: history row = 예
-- expect: deleted_at on tracks without grant = 예
-- expect: three restrictive trash policies for authenticated = 예
-- expect: owner policies unchanged = 예
-- expect: guard trigger invoker and enabled = 예
-- expect: trash function definer for authenticated only = 예
-- expect: trash rpcs know repeat_track = 예
-- expect: auto purge knows repeat tracks and no API execute = 예
-- expect: no anon or service_role on three = 예
-- expect: table grants hash = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261213030000' and name='repeat_track_trash')=1 then '예' else '아니오' end as value
union all select 'deleted_at on tracks without grant',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_repeat_tracks') and attname='deleted_at' and atttypid='timestamptz'::regtype and not attnotnull and attacl is null and not attisdropped)=1
    and not has_column_privilege('authenticated','public.app_repeat_tracks','deleted_at','update') and not has_column_privilege('authenticated','public.app_repeat_tracks','deleted_at','insert') then '예' else '아니오' end
union all select 'three restrictive trash policies for authenticated',case when (select count(*) from pg_policy where polrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')) and not polpermissive and polcmd='*'
    and polroles=array[(select oid from pg_roles where rolname='authenticated')] and polname in ('app_repeat_tracks_trash_hidden','app_repeat_checks_trash_hidden','app_repeat_entries_trash_hidden'))=3 then '예' else '아니오' end
union all select 'owner policies unchanged',case when (select count(*) from pg_policy where polrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')) and polpermissive)=3 then '예' else '아니오' end
union all select 'guard trigger invoker and enabled',case when exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_repeat_tracks') and tgname='app_repeat_tracks_a_trash_guard' and tgenabled='O')
    and (select count(*) from pg_proc where oid=to_regprocedure('private.app_repeat_track_trash_guard()') and not prosecdef and proconfig=array['search_path=""'] and not has_function_privilege('authenticated',oid,'execute'))=1 then '예' else '아니오' end
union all select 'trash function definer for authenticated only',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_repeat_track_trash(uuid)') and prosecdef and proconfig=array['search_path=""']
    and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'trash rpcs know repeat_track',case when (select count(*) from pg_proc where oid in (to_regprocedure('public.app_trash_list(text)'),to_regprocedure('public.app_trash_restore(text,uuid)'),to_regprocedure('public.app_trash_purge(text,uuid)'))
    and prosecdef and prosrc like '%repeat_track%' and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute'))=3 then '예' else '아니오' end
union all select 'auto purge knows repeat tracks and no API execute',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_trash_auto_purge()') and prosecdef and prosrc like '%app_repeat_tracks%'
    and not has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute'))=1 then '예' else '아니오' end
union all select 'no anon or service_role on three',case when (select count(*) from unnest(array['public.app_repeat_tracks','public.app_repeat_checks','public.app_repeat_entries']) t(n)
    where has_table_privilege('anon',t.n,'select,insert,update,delete') or has_any_column_privilege('anon',t.n,'select,insert,update')
       or has_table_privilege('service_role',t.n,'select,insert,update,delete') or has_any_column_privilege('service_role',t.n,'select,insert,update'))=0 then '예' else '아니오' end
union all select 'table grants hash',(select md5(string_agg(relname||':'||coalesce(relacl::text,'none'),'|' order by relname)) from pg_class where oid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')));
