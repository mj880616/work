-- SELECT only. Works after apply (record + three checks accepting noted) and after rollback/dry-run (no record + checks without it).
-- The hash/count items must equal the precheck values of the same name (no grant, policy or other constraint change; no row added or removed).
with t(rel, con) as (values
  (to_regclass('public.app_todo_feedback'), 'app_todo_feedback_outcome_check'),
  (to_regclass('public.app_journal_memorable'), 'app_journal_memorable_status_check'),
  (to_regclass('public.app_family_notes'), 'app_family_notes_status_check')),
history as (select count(*) as n,count(*) filter(where name='forget_noted') as named from supabase_migrations.schema_migrations where version='20261129120000'),
checks as (select count(*) filter(where c.convalidated) as valid,count(*) as n,count(*) filter(where pg_get_constraintdef(c.oid) ~ 'noted') as with_new
  from pg_constraint c join t on c.conrelid=t.rel and c.conname=t.con)
select 'three checks and history agree' as item,case when checks.n=3 and checks.valid=3 and (
  (history.n=0 and checks.with_new=0) or (history.n=1 and history.named=1 and checks.with_new=3)) then '예' else '아니오' end as value from history,checks
union all select 'RLS still enabled on three tables',case when (select count(*) from pg_class c join t on c.oid=t.rel where c.relrowsecurity)=3 then '예' else '아니오' end
union all select 'no anon privilege',case when not (has_table_privilege('anon','public.app_todo_feedback','select,insert,update,delete') or has_table_privilege('anon','public.app_journal_memorable','select,insert,update,delete') or has_table_privilege('anon','public.app_family_notes','select,insert,update,delete')) then '예' else '아니오' end
union all select 'feedback rows',count(*)::text from public.app_todo_feedback
union all select 'memorable rows',count(*)::text from public.app_journal_memorable
union all select 'family rows',count(*)::text from public.app_family_notes
union all select 'other constraints hash',md5(coalesce(string_agg(c.conrelid::regclass::text||':'||c.conname||':'||pg_get_constraintdef(c.oid),',' order by c.conrelid::regclass::text,c.conname),'')) from pg_constraint c join t on c.conrelid=t.rel where c.conname<>t.con
union all select 'policies hash',md5(coalesce(string_agg(p.polrelid::regclass::text||p.polname::text||p.polcmd::text||p.polroles::text||p.polpermissive::text||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' order by p.polrelid::regclass::text,p.polname),'')) from pg_policy p join t on p.polrelid=t.rel
union all select 'grants hash',md5(coalesce(string_agg(c.relname||':'||coalesce(c.relacl::text,'')||':'||coalesce((select string_agg(a.attname||':'||coalesce(a.attacl::text,''),',' order by a.attname) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),''),',' order by c.relname),'')) from pg_class c join t on c.oid=t.rel;
