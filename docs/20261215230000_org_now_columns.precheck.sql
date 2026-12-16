-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(조직 행·글 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 표 권한·정책·트리거 해시는 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: org key people migration applied = 예
-- expect: briefs table present with rls = 예
-- expect: brief not null text = 예
-- expect: now columns absent = 예
-- expect: now checks absent = 예
-- expect: briefs table grants = 기록
-- expect: briefs policies hash = 기록
-- expect: briefs triggers = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261215230000') then '예' else '아니오' end as value
union all select 'org key people migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261029014700' and name='org_key_people')=1 then '예' else '아니오' end
union all select 'briefs table present with rls',case when to_regclass('public.app_org_key_people_briefs') is not null and (select relrowsecurity from pg_class where oid=to_regclass('public.app_org_key_people_briefs')) then '예' else '아니오' end
union all select 'brief not null text',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and attname='brief' and atttypid='text'::regtype and attnotnull and not attisdropped) then '예' else '아니오' end
union all select 'now columns absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and not attisdropped and attname in ('now_text','now_parts','now_evidence','now_key','now_at','now_day','now_count')) then '예' else '아니오' end
union all select 'now checks absent',case when not exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_org_key_people_briefs') and conname like 'app_org_key_people_briefs_now%') then '예' else '아니오' end
union all select 'briefs table grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_org_key_people_briefs'))
union all select 'briefs policies hash',(select md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_org_key_people_briefs'))
union all select 'briefs triggers',(select coalesce(string_agg(tgname::text||':'||tgfoid::regprocedure::text||':'||tgenabled::text,',' order by tgname),'') from pg_trigger where tgrelid=to_regclass('public.app_org_key_people_briefs') and not tgisinternal);
