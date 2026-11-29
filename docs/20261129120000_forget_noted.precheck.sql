-- SELECT only. Counts and hashes; no row text. Run before dry-run/apply (also the dry-run before/after comparison).
-- 적용 전 기대: 앞 단계 기록 예 / 이번 기록 없음 예 / 세 검사식에 noted 없음 예 / 저장된 noted 0 / RLS 세 표 예 / anon 권한 아니오.
-- expect: prerequisite recorded = 예
-- expect: new migration absent = 예
-- expect: three checks without noted = 예
-- expect: saved noted = 0
-- expect: RLS enabled on three tables = 예
-- expect: anon privilege = 아니오
-- expect: feedback rows = 기록
-- expect: memorable rows = 기록
-- expect: family rows = 기록
-- expect: other constraints hash = 기록
-- expect: policies hash = 기록
-- expect: grants hash = 기록
with t(rel, con) as (values
  (to_regclass('public.app_todo_feedback'), 'app_todo_feedback_outcome_check'),
  (to_regclass('public.app_journal_memorable'), 'app_journal_memorable_status_check'),
  (to_regclass('public.app_family_notes'), 'app_family_notes_status_check'))
select 'prerequisite recorded' as item,case when (select count(*) from supabase_migrations.schema_migrations where version in ('20261103210000','20261103230000','20261105100000'))=3 then '예' else '아니오' end as value
union all select 'new migration absent',case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261129120000') then '예' else '아니오' end
union all select 'three checks without noted',case when (select count(*) from pg_constraint c join t on c.conrelid=t.rel and c.conname=t.con where c.contype='c' and c.convalidated and pg_get_constraintdef(c.oid) !~ 'noted')=3 then '예' else '아니오' end
union all select 'saved noted',((select count(*) from public.app_todo_feedback where outcome='noted')+(select count(*) from public.app_journal_memorable where status='noted')+(select count(*) from public.app_family_notes where status='noted'))::text
union all select 'RLS enabled on three tables',case when (select count(*) from pg_class c join t on c.oid=t.rel where c.relrowsecurity)=3 then '예' else '아니오' end
union all select 'anon privilege',case when has_table_privilege('anon','public.app_todo_feedback','select,insert,update,delete') or has_table_privilege('anon','public.app_journal_memorable','select,insert,update,delete') or has_table_privilege('anon','public.app_family_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'feedback rows',count(*)::text from public.app_todo_feedback
union all select 'memorable rows',count(*)::text from public.app_journal_memorable
union all select 'family rows',count(*)::text from public.app_family_notes
union all select 'other constraints hash',md5(coalesce(string_agg(c.conrelid::regclass::text||':'||c.conname||':'||pg_get_constraintdef(c.oid),',' order by c.conrelid::regclass::text,c.conname),'')) from pg_constraint c join t on c.conrelid=t.rel where c.conname<>t.con
union all select 'policies hash',md5(coalesce(string_agg(p.polrelid::regclass::text||p.polname::text||p.polcmd::text||p.polroles::text||p.polpermissive::text||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' order by p.polrelid::regclass::text,p.polname),'')) from pg_policy p join t on p.polrelid=t.rel
union all select 'grants hash',md5(coalesce(string_agg(c.relname||':'||coalesce(c.relacl::text,'')||':'||coalesce((select string_agg(a.attname||':'||coalesce(a.attacl::text,''),',' order by a.attname) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),''),',' order by c.relname),'')) from pg_class c join t on c.oid=t.rel;
