-- SELECT only. pg_catalog·migration 기록만 읽는다(통화 행·이름 없음). 적용 뒤 예/아니오는 모두 예, 정책 해시는 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: basis columns nullable text = 예
-- expect: basis checks present = 예
-- expect: no api role may write basis directly = 예
-- expect: functions definer with fixed search path = 예
-- expect: functions service role only = 예
-- expect: feed items grants = 기록
-- expect: call personal grants = 기록
-- expect: policies hash = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261215160000' and name='call_counterpart_basis')=1 then '예' else '아니오' end as value
union all select 'basis columns nullable text',case when (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_feed_items'),to_regclass('public.app_call_personal')) and not attisdropped and attname='counterpart_basis' and atttypid='text'::regtype and not attnotnull)=2 then '예' else '아니오' end
union all select 'basis checks present',case when (select count(*) from pg_constraint where contype='c' and conname in ('app_feed_items_counterpart_basis_check','app_call_personal_counterpart_basis_check'))=2 then '예' else '아니오' end
union all select 'no api role may write basis directly',case when (select count(*) from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['public.app_feed_items','public.app_call_personal']) t cross join unnest(array['insert','update']) p where has_column_privilege(r,t,'counterpart_basis',p))=0 then '예' else '아니오' end
union all select 'functions definer with fixed search path',case when (select count(*) from pg_proc where oid in (to_regprocedure('public.app_call_tg_names_near(uuid,date)'),to_regprocedure('public.app_call_counterpart_set(uuid,text,text,text)')) and prosecdef and proconfig=array['search_path=""'])=2 then '예' else '아니오' end
union all select 'functions service role only',case when (select count(*) from pg_proc where oid in (to_regprocedure('public.app_call_tg_names_near(uuid,date)'),to_regprocedure('public.app_call_counterpart_set(uuid,text,text,text)')) and has_function_privilege('service_role',oid,'execute') and not has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and coalesce(proacl::text,'') !~ '(^|[{,])=X' and proacl is not null)=2 then '예' else '아니오' end
union all select 'feed items grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_feed_items'))
union all select 'call personal grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_call_personal'))
union all select 'policies hash',(select md5(coalesce(string_agg(polrelid::regclass::text||polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polrelid::regclass::text,polname),'')) from pg_policy where polrelid in (to_regclass('public.app_feed_items'),to_regclass('public.app_call_personal')));
