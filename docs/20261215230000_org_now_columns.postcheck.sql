-- SELECT only. pg_catalog·migration 기록만 읽는다(조직 행·글 없음). 적용 뒤 예/아니오는 모두 예, 표 권한·정책·트리거는 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: now columns present = 예
-- expect: now count not null default 0 = 예
-- expect: brief nullable = 예
-- expect: now checks present = 예
-- expect: authenticated may write now columns only = 예
-- expect: scope columns fixed = 예
-- expect: no anon public or service role privilege = 예
-- expect: briefs table grants = 기록
-- expect: briefs policies hash = 기록
-- expect: briefs triggers = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261215230000' and name='org_now_columns')=1 then '예' else '아니오' end as value
union all select 'now columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and not attisdropped and (attname,atttypid) in (('now_text','text'::regtype),('now_parts','jsonb'::regtype),('now_evidence','jsonb'::regtype),('now_key','text'::regtype),('now_at','timestamptz'::regtype),('now_day','date'::regtype),('now_count','int4'::regtype)))=7 then '예' else '아니오' end
union all select 'now count not null default 0',case when exists(select 1 from pg_attribute a join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=to_regclass('public.app_org_key_people_briefs') and a.attname='now_count' and a.attnotnull and pg_get_expr(d.adbin,d.adrelid)='0') then '예' else '아니오' end
union all select 'brief nullable',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and attname='brief' and not attnotnull and not attisdropped) then '예' else '아니오' end
union all select 'now checks present',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_org_key_people_briefs') and contype='c' and conname in ('app_org_key_people_briefs_now_text_check','app_org_key_people_briefs_now_parts_check','app_org_key_people_briefs_now_evidence_check','app_org_key_people_briefs_now_key_check','app_org_key_people_briefs_now_count_check','app_org_key_people_briefs_now_made_check','app_org_key_people_briefs_now_content_check'))=7 then '예' else '아니오' end
union all select 'authenticated may write now columns only',case when (select count(*) from unnest(array['now_text','now_parts','now_evidence','now_key','now_at','now_day','now_count']) c cross join unnest(array['insert','update']) p where has_column_privilege('authenticated','public.app_org_key_people_briefs',c,p))=14 and not has_table_privilege('authenticated','public.app_org_key_people_briefs','insert') and not has_table_privilege('authenticated','public.app_org_key_people_briefs','update') then '예' else '아니오' end
union all select 'scope columns fixed',case when not has_column_privilege('authenticated','public.app_org_key_people_briefs','workspace_id','update') and not has_column_privilege('authenticated','public.app_org_key_people_briefs','organization_id','update') then '예' else '아니오' end
union all select 'no anon public or service role privilege',case when not has_table_privilege('anon','public.app_org_key_people_briefs','select,insert,update,delete,truncate,references,trigger') and not exists(select 1 from pg_class where oid=to_regclass('public.app_org_key_people_briefs') and relacl::text ~ '(^|[{,])(anon|service_role)?=') and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and attacl::text ~ '(^|[{,])(anon|service_role)?=') then '예' else '아니오' end
union all select 'briefs table grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_org_key_people_briefs'))
union all select 'briefs policies hash',(select md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_org_key_people_briefs'))
union all select 'briefs triggers',(select coalesce(string_agg(tgname::text||':'||tgfoid::regprocedure::text||':'||tgenabled::text,',' order by tgname),'') from pg_trigger where tgrelid=to_regclass('public.app_org_key_people_briefs') and not tgisinternal);
