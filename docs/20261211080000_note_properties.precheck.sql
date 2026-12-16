-- SELECT only. Run before dry-run/apply. 읽기 전용 역할에서 돈다(카탈로그·기록·줄 수만 읽음, 줄 내용 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 줄 수·권한·정책·트리거 해시는 기록만 하고 사후 확인에서 같은 값이어야 한다.
-- expect: new migration absent = 예
-- expect: previous step applied = 예
-- expect: props columns and functions absent = 예
-- expect: owner check function present = 예
-- expect: notes and folders RLS on and no anon privilege = 예
-- expect: notes rows = 기록
-- expect: folders rows = 기록
-- expect: notes folders grants policies triggers hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261211080000') then '예' else '아니오' end as value
union all select 'previous step applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261028170000' and name='note_folders')=1 and to_regclass('public.app_note_folders') is not null and to_regclass('public.app_notes') is not null then '예' else '아니오' end
union all select 'props columns and functions absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_notes') and attname='props' and not attisdropped) and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_note_folders') and attname in('props_def','table_view') and not attisdropped) and to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)') is null and to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)') is null then '예' else '아니오' end
union all select 'owner check function present',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then '예' else '아니오' end
union all select 'notes and folders RLS on and no anon privilege',case when (select count(*) from pg_class where oid in(to_regclass('public.app_notes'),to_regclass('public.app_note_folders')) and relrowsecurity)=2 and not has_any_column_privilege('anon','public.app_notes','select,insert,update,references') and not has_any_column_privilege('anon','public.app_note_folders','select,insert,update,references') then '예' else '아니오' end
union all select 'notes rows',(select count(*)::text from public.app_notes)
union all select 'folders rows',(select count(*)::text from public.app_note_folders)
union all select 'notes folders grants policies triggers hash',md5(coalesce((select string_agg(c.relname||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,''),',' order by c.relname) from pg_class c where c.oid in(to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))),'')
  ||coalesce((select string_agg(p.polrelid::regclass::text||p.polname::text||p.polcmd::text||p.polpermissive::text||p.polroles::text||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' order by p.polrelid::regclass::text,p.polname) from pg_policy p where p.polrelid in(to_regclass('public.app_notes'),to_regclass('public.app_note_folders'))),'')
  ||coalesce((select string_agg(t.tgrelid::regclass::text||t.tgname::text||':'||t.tgenabled::text||':'||t.tgfoid::regproc::text,',' order by t.tgrelid::regclass::text,t.tgname) from pg_trigger t where t.tgrelid in(to_regclass('public.app_notes'),to_regclass('public.app_note_folders')) and not t.tgisinternal),''));
