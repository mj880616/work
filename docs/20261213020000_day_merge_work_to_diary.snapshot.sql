-- SELECT only. 적용 전 저장. 시스템 카탈로그(app_notes 검사 조건·색인·정책·트리거·권한)와 migration 기록만 읽는다(앱 표 줄 없음).
select 'constraint' as kind,conname::text as name,pg_get_constraintdef(oid) as definition from pg_constraint where conrelid=to_regclass('public.app_notes')
union all select 'index',indexname::text,indexdef from pg_indexes where schemaname='public' and tablename='app_notes'
union all select 'policy',polname::text,polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy where polrelid=to_regclass('public.app_notes')
union all select 'trigger',tgname::text,tgenabled::text||':'||tgfoid::regprocedure::text from pg_trigger where tgrelid=to_regclass('public.app_notes') and not tgisinternal
union all select 'owner RLS grants',relname::text,relowner::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none') from pg_class where oid=to_regclass('public.app_notes')
union all select 'history',version::text,name::text from supabase_migrations.schema_migrations where version in ('20261020051027','20261213010000','20261213020000')
order by 1,2;
