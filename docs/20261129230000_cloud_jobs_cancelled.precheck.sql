-- SELECT only. Counts and hashes; no row text. Run before dry-run/apply (also the dry-run before/after comparison).
-- 적용 전 기대: 앞 단계 기록 예 / 이번 기록 없음 예 / 상태 검사식에 cancelled 없음 예 / 저장된 cancelled 0 / RLS 예 / anon 권한 아니오.
-- expect: prerequisite recorded = 예
-- expect: new migration absent = 예
-- expect: status check without cancelled = 예
-- expect: saved cancelled = 0
-- expect: RLS enabled = 예
-- expect: anon privilege = 아니오
-- expect: job rows = 기록
-- expect: upload slot rows = 기록
-- expect: other constraints hash = 기록
-- expect: indexes hash = 기록
-- expect: policies hash = 기록
-- expect: grants hash = 기록
select 'prerequisite recorded' as item,case when (select count(*) from supabase_migrations.schema_migrations where (version='20261104162800' and name='cloud_jobs') or (version='20261115120000' and name='cloud_files_all_owners'))=2 then '예' else '아니오' end as value
union all select 'new migration absent',case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261129230000') then '예' else '아니오' end
union all select 'status check without cancelled',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_cloud_jobs') and conname='app_cloud_jobs_status_check' and contype='c' and convalidated
  and pg_get_constraintdef(oid) ~ 'skipped' and pg_get_constraintdef(oid) ~ 'paused' and pg_get_constraintdef(oid) !~ 'cancelled')=1 then '예' else '아니오' end
union all select 'saved cancelled',count(*)::text from public.app_cloud_jobs where status='cancelled'
union all select 'RLS enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_cloud_jobs') and relrowsecurity) then '예' else '아니오' end
union all select 'anon privilege',case when has_table_privilege('anon','public.app_cloud_jobs','select,insert,update,delete') then '예' else '아니오' end
union all select 'job rows',count(*)::text from public.app_cloud_jobs
union all select 'upload slot rows',count(*)::text from public.app_cloud_job_uploads
union all select 'other constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_cloud_jobs') and conname<>'app_cloud_jobs_status_check'
union all select 'indexes hash',md5(coalesce(string_agg(indexname||':'||indexdef,',' order by indexname),'')) from pg_indexes where schemaname='public' and tablename='app_cloud_jobs'
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_cloud_jobs')
union all select 'grants hash',md5(coalesce(string_agg(c.relname||':'||coalesce(c.relacl::text,'')||':'||coalesce((select string_agg(a.attname||':'||coalesce(a.attacl::text,''),',' order by a.attname) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),''),',' order by c.relname),'')) from pg_class c where c.oid=to_regclass('public.app_cloud_jobs');
