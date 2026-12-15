-- SELECT only. Save before apply. System catalogs and the migration history only (no call rows, no names).
-- 두 통화 표의 칸·권한·정책 해시·검사, 새 함수 있음/없음, migration 기록을 남긴다(되돌린 뒤 같은지 대조).
select 'column' as kind,attrelid::regclass::text||'.'||attname::text as name,format_type(atttypid,atttypmod)||':'||attnotnull::text||':'||coalesce(attacl::text,'') as definition
  from pg_attribute where attrelid in (to_regclass('public.app_feed_items'),to_regclass('public.app_call_personal')) and attnum>0 and not attisdropped
union all select 'table acl',c.oid::regclass::text,coalesce(c.relacl::text,'default')||':'||c.relrowsecurity::text from pg_class c where c.oid in (to_regclass('public.app_feed_items'),to_regclass('public.app_call_personal'))
union all select 'policies',polrelid::regclass::text,md5(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname)) from pg_policy where polrelid in (to_regclass('public.app_feed_items'),to_regclass('public.app_call_personal')) group by polrelid
union all select 'constraint',conrelid::regclass::text||'.'||conname::text,md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid in (to_regclass('public.app_feed_items'),to_regclass('public.app_call_personal'))
union all select 'new function',f,coalesce(to_regprocedure(f)::text,'absent') from unnest(array['public.app_call_tg_names_near(uuid,date)','public.app_call_counterpart_set(uuid,text,text,text)']) f
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261024140000','20261025200000','20261026190000','20261215160000')
order by 1,2,3;
