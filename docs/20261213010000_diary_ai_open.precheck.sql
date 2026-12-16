-- SELECT only. dry-run/apply 전에(승인형 DB workflow 또는 SQL Editor 폰 경로 C) 실행한다. 카탈로그·migration 기록과 하루 기록 개수만 읽는다(글 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 해시·개수 항목은 postcheck의 같은 이름 항목과 같아야 한다.
-- expect: new migration absent = 예
-- expect: diary private check validated = 예
-- expect: RLS enabled = 예
-- expect: owner policy kept = 예
-- expect: no anon or public table privilege = 예
-- expect: one-per-day index kept = 예
-- expect: diary rows = 기록
-- expect: diary rows AI off = 기록
-- expect: other constraints hash = 기록
-- expect: policies hash = 기록
-- expect: triggers hash = 기록
-- expect: owner RLS grants hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261213010000') then '예' else '아니오' end as value
union all select 'diary private check validated',case when exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_notes') and conname='app_notes_diary_private_check' and contype='c' and convalidated) then '예' else '아니오' end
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
