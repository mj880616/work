-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 해시 항목은 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: needed migrations applied = 예
-- expect: deleted_at absent on tracks = 예
-- expect: trash objects absent = 예
-- expect: owner policies only = 예
-- expect: RLS enabled and not forced on three = 예
-- expect: no update or delete table grant on tracks = 예
-- expect: replaced functions match repository = 예
-- expect: policies hash = 기록
-- expect: table grants hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261213030000') then '예' else '아니오' end as value
union all select 'needed migrations applied',case when (select count(*) from supabase_migrations.schema_migrations where (version,name) in (('20261212110000','repeat_tracks'),('20261212213000','repeat_track_reshape'),('20261212003000','project_record_trash_db'),('20261212100000','trash_auto_purge')))=4 then '예' else '아니오' end
union all select 'deleted_at absent on tracks',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_repeat_tracks') and attname='deleted_at' and not attisdropped) then '예' else '아니오' end
union all select 'trash objects absent',case when to_regprocedure('public.app_repeat_track_trash(uuid)') is null and to_regprocedure('private.app_repeat_track_trash_guard()') is null and to_regclass('public.app_repeat_tracks_trash_idx') is null
    and not exists(select 1 from pg_policy where polrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')) and polname like '%trash%')
    and not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_repeat_tracks') and tgname='app_repeat_tracks_a_trash_guard') then '예' else '아니오' end
union all select 'owner policies only',case when (select count(*) from pg_policy where polrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')))=3 and (select count(*) from pg_policy where polrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')) and polpermissive and polname in ('repeat_tracks_owner_all','repeat_checks_owner_all','repeat_entries_owner_all'))=3 then '예' else '아니오' end
union all select 'RLS enabled and not forced on three',case when (select count(*) from pg_class where oid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')) and relrowsecurity and not relforcerowsecurity)=3 then '예' else '아니오' end
union all select 'no update or delete table grant on tracks',case when not has_table_privilege('authenticated','public.app_repeat_tracks','update,delete') and not has_table_privilege('anon','public.app_repeat_tracks','select,insert,update,delete') then '예' else '아니오' end
union all select 'replaced functions match repository',case when (select count(*) from pg_proc where prosecdef and ((oid=to_regprocedure('public.app_trash_list(text)') and md5(prosrc)='98fe3e3f3859989e9eb77fe35be6d272') or (oid=to_regprocedure('public.app_trash_restore(text,uuid)') and md5(prosrc)='6ae3821f6634ee784cb83f5494f18737') or (oid=to_regprocedure('public.app_trash_purge(text,uuid)') and md5(prosrc)='06bedba2dc3c5d8fd74894a5d0daf099') or (oid=to_regprocedure('private.app_trash_auto_purge()') and md5(prosrc)='cb7c8904dffee683c7537d69497c24aa')))=4 then '예' else '아니오' end
union all select 'policies hash',(select md5(string_agg(polrelid::regclass::text||'.'||polname||':'||polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),''),'|' order by polrelid::regclass::text,polname)) from pg_policy where polrelid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')))
union all select 'table grants hash',(select md5(string_agg(relname||':'||coalesce(relacl::text,'none'),'|' order by relname)) from pg_class where oid in (to_regclass('public.app_repeat_tracks'),to_regclass('public.app_repeat_checks'),to_regclass('public.app_repeat_entries')));
