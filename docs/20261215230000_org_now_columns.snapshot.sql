-- SELECT only. Save before apply. System catalogs and the migration history only (no organization rows, no text).
-- 조직 AI 글 표의 칸(형·NOT NULL·칸 권한)·표 권한·정책 해시·검사·트리거, migration 기록을 남긴다(되돌린 뒤 같은지 대조).
select 'column' as kind,attname::text as name,format_type(atttypid,atttypmod)||':'||attnotnull::text||':'||coalesce(attacl::text,'') as definition
  from pg_attribute where attrelid=to_regclass('public.app_org_key_people_briefs') and attnum>0 and not attisdropped
union all select 'table acl',c.oid::regclass::text,coalesce(c.relacl::text,'default')||':'||c.relrowsecurity::text from pg_class c where c.oid=to_regclass('public.app_org_key_people_briefs')
union all select 'policy',polname::text,md5(polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'')) from pg_policy where polrelid=to_regclass('public.app_org_key_people_briefs')
union all select 'constraint',conname::text,md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid=to_regclass('public.app_org_key_people_briefs')
union all select 'trigger',tgname::text,tgfoid::regprocedure::text||':'||tgenabled::text from pg_trigger where tgrelid=to_regclass('public.app_org_key_people_briefs') and not tgisinternal
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261029014700','20261215230000')
order by 1,2,3;
