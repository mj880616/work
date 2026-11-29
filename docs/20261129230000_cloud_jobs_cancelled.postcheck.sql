-- SELECT only. Works after apply (record + status check accepting cancelled) and after rollback/dry-run (no record + check without it).
-- The hash/count items must equal the precheck values of the same name (no grant, policy, index or other constraint change; no row added or removed).
with history as (select count(*) as n,count(*) filter(where name='cloud_jobs_cancelled') as named from supabase_migrations.schema_migrations where version='20261129230000'),
checks as (select count(*) filter(where c.convalidated) as valid,count(*) as n,count(*) filter(where pg_get_constraintdef(c.oid) ~ 'cancelled') as with_new
  from pg_constraint c where c.conrelid=to_regclass('public.app_cloud_jobs') and c.conname='app_cloud_jobs_status_check' and pg_get_constraintdef(c.oid) ~ 'skipped')
select 'status check and history agree' as item,case when checks.n=1 and checks.valid=1 and (
  (history.n=0 and checks.with_new=0) or (history.n=1 and history.named=1 and checks.with_new=1)) then '예' else '아니오' end as value from history,checks
union all select 'RLS still enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_cloud_jobs') and relrowsecurity) then '예' else '아니오' end
union all select 'no anon privilege',case when not has_table_privilege('anon','public.app_cloud_jobs','select,insert,update,delete') then '예' else '아니오' end
union all select 'job rows',count(*)::text from public.app_cloud_jobs
union all select 'upload slot rows',count(*)::text from public.app_cloud_job_uploads
union all select 'other constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_cloud_jobs') and conname<>'app_cloud_jobs_status_check'
union all select 'indexes hash',md5(coalesce(string_agg(indexname||':'||indexdef,',' order by indexname),'')) from pg_indexes where schemaname='public' and tablename='app_cloud_jobs'
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_cloud_jobs')
union all select 'grants hash',md5(coalesce(string_agg(c.relname||':'||coalesce(c.relacl::text,'')||':'||coalesce((select string_agg(a.attname||':'||coalesce(a.attacl::text,''),',' order by a.attname) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),''),',' order by c.relname),'')) from pg_class c where c.oid=to_regclass('public.app_cloud_jobs');
