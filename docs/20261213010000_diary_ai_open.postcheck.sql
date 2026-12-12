-- SELECT only. 적용 뒤 실행한다. 예/아니오 항목은 모두 예, 해시·개수 항목은 precheck의 같은 이름 항목과 같아야 한다('diary rows AI off'만 0이 된다).
-- expect: diary rows AI off = 0
select 'migration recorded' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261213010000' and name='diary_ai_open')=1 then '예' else '아니오' end as value
union all select 'diary private check gone',case when not exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_notes') and conname='app_notes_diary_private_check') then '예' else '아니오' end
union all select 'RLS enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_notes') and relrowsecurity) then '예' else '아니오' end
union all select 'owner policy kept',case when exists(select 1 from pg_policy where polrelid=to_regclass('public.app_notes') and polname='notes_owner_all') then '예' else '아니오' end
union all select 'no anon or public table privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete')
  and not exists(select 1 from pg_class where oid=to_regclass('public.app_notes') and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'one-per-day index kept',case when exists(select 1 from pg_indexes where schemaname='public' and tablename='app_notes' and indexname='app_notes_journal_day_unique') then '예' else '아니오' end
union all select 'diary rows',count(*)::text from public.app_notes where kind='diary'
union all select 'diary rows AI off',count(*)::text from public.app_notes where kind='diary' and ai_export_allowed=false
union all select 'other constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_notes') and conname<>'app_notes_diary_private_check'
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_notes')
union all select 'triggers hash',md5(coalesce(string_agg(tgname||':'||tgenabled::text||':'||tgfoid::regprocedure::text,'|' order by tgname),'')) from pg_trigger where tgrelid=to_regclass('public.app_notes') and not tgisinternal
union all select 'owner RLS grants hash',md5(coalesce(string_agg(relowner::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,''),''),'')) from pg_class where oid=to_regclass('public.app_notes');
