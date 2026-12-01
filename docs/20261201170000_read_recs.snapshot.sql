-- SELECT only. Save before apply. pg_catalog·information 카탈로그와 migration 기록만 읽는다(앱 표 줄 값 없음).
-- 바뀌는 두 기존 표(app_now_interests·app_home_day_picks)의 칸·제약·색인·정책·권한 정의와, 새 표가 아직 없음을 남긴다(되돌린 뒤 같은지 대조).
select 'column' as kind,c.relname||'.'||a.attname as name,format_type(a.atttypid,a.atttypmod)||':required='||a.attnotnull::text||':default='||coalesce(pg_get_expr(d.adbin,d.adrelid),'none')||':acl='||coalesce(a.attacl::text,'none') as definition
from pg_attribute a join pg_class c on c.oid=a.attrelid left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
where a.attrelid in (to_regclass('public.app_now_interests'),to_regclass('public.app_home_day_picks')) and a.attnum>0 and not a.attisdropped
union all select 'constraint',conrelid::regclass::text||'.'||conname,pg_get_constraintdef(oid) from pg_constraint where conrelid in (to_regclass('public.app_now_interests'),to_regclass('public.app_home_day_picks'))
union all select 'index',tablename||'.'||indexname,indexdef from pg_indexes where schemaname='public' and tablename in ('app_now_interests','app_home_day_picks')
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy where polrelid in (to_regclass('public.app_now_interests'),to_regclass('public.app_home_day_picks'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text||':'||pg_get_triggerdef(oid) from pg_trigger where tgrelid in (to_regclass('public.app_now_interests'),to_regclass('public.app_home_day_picks')) and not tgisinternal
union all select 'table RLS grants',relname,relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none') from pg_class where oid in (to_regclass('public.app_now_interests'),to_regclass('public.app_home_day_picks'))
union all select 'new table',n,coalesce(to_regclass(n)::text,'absent') from unnest(array['public.app_ai_feedback']) n
union all select 'owner function',p.oid::regprocedure::text,p.prosecdef::text from pg_proc p where p.oid=to_regprocedure('private.app_is_workspace_owner(uuid)')
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261102140000','20261109180000','20261201170000')
order by 1,2;
