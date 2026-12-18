-- SELECT only. pg_catalog·migration 기록만 읽는다(조직 행·글 없음). 적용 뒤 예/아니오는 모두 예, 표 권한·정책·트리거는 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: edited columns present = 예
-- expect: edited checks present = 예
-- expect: content check accepts edited = 예
-- expect: authenticated may write edited columns only = 예
-- expect: scope columns fixed = 예
-- expect: no anon public or service role privilege = 예
-- expect: briefs table grants = 기록
-- expect: briefs policies hash = 기록
-- expect: briefs triggers = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261217100000' and name='org_now_edited')=1 then '예' else '아니오' end as value
union all select 'edited columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and not attisdropped and not attnotnull and (attname,atttypid) in (('now_edited','text'::regtype),('now_edited_at','timestamptz'::regtype),('now_edited_seen','timestamptz'::regtype)))=3 then '예' else '아니오' end
union all select 'edited checks present',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_org_key_people_briefs') and contype='c' and conname in ('app_org_key_people_briefs_now_edited_check','app_org_key_people_briefs_now_edited_made_check'))=2 then '예' else '아니오' end
union all select 'content check accepts edited',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_org_key_people_briefs') and conname='app_org_key_people_briefs_now_content_check' and pg_get_constraintdef(oid)='CHECK (((brief IS NOT NULL) OR (now_text IS NOT NULL) OR (now_edited IS NOT NULL)))')=1 then '예' else '아니오' end
union all select 'authenticated may write edited columns only',case when (select count(*) from unnest(array['now_edited','now_edited_at','now_edited_seen']) c cross join unnest(array['insert','update']) p where has_column_privilege('authenticated','public.app_org_key_people_briefs',c,p))=6 and not has_table_privilege('authenticated','public.app_org_key_people_briefs','insert') and not has_table_privilege('authenticated','public.app_org_key_people_briefs','update') then '예' else '아니오' end
union all select 'scope columns fixed',case when not has_column_privilege('authenticated','public.app_org_key_people_briefs','workspace_id','update') and not has_column_privilege('authenticated','public.app_org_key_people_briefs','organization_id','update') then '예' else '아니오' end
union all select 'no anon public or service role privilege',case when not has_table_privilege('anon','public.app_org_key_people_briefs','select,insert,update,delete,truncate,references,trigger') and not exists(select 1 from pg_class where oid=to_regclass('public.app_org_key_people_briefs') and relacl::text ~ '(^|[{,])(anon|service_role)?=') and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and attacl::text ~ '(^|[{,])(anon|service_role)?=') then '예' else '아니오' end
union all select 'briefs table grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_org_key_people_briefs'))
union all select 'briefs policies hash',(select md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_org_key_people_briefs'))
union all select 'briefs triggers',(select coalesce(string_agg(tgname::text||':'||tgfoid::regprocedure::text||':'||tgenabled::text,',' order by tgname),'') from pg_trigger where tgrelid=to_regclass('public.app_org_key_people_briefs') and not tgisinternal);
