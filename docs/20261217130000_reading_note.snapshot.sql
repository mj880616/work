-- SELECT only. Save before apply. System catalogs and the migration history only (no app rows, titles, addresses or text).
-- 저장한 글 표의 칸(형·NOT NULL·칸 권한)·표 권한·정책·검사·색인·트리거, 새 함수 유무, migration 기록을 남긴다(되돌린 뒤 같은지 대조).
select 'column' as kind,attname::text as name,format_type(atttypid,atttypmod)||':'||attnotnull::text||':'||coalesce(attacl::text,'') as definition
  from pg_attribute where attrelid=to_regclass('public.app_reading_items') and attnum>0 and not attisdropped
union all select 'table acl',c.oid::regclass::text,coalesce(c.relacl::text,'default')||':'||c.relrowsecurity::text||':'||c.relforcerowsecurity::text from pg_class c where c.oid=to_regclass('public.app_reading_items')
union all select 'policy',polname::text,md5(polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'')) from pg_policy where polrelid=to_regclass('public.app_reading_items')
union all select 'constraint',conname::text,md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid=to_regclass('public.app_reading_items')
union all select 'index',c.relname::text,md5(pg_get_indexdef(c.oid)) from pg_index i join pg_class c on c.oid=i.indexrelid where i.indrelid=to_regclass('public.app_reading_items')
union all select 'trigger',tgname::text,tgfoid::regprocedure::text||':'||tgenabled::text from pg_trigger where tgrelid=to_regclass('public.app_reading_items') and not tgisinternal
union all select 'function','public.app_reading_add_note(uuid)',case when to_regprocedure('public.app_reading_add_note(uuid)') is null then 'absent' else 'present' end
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261213100000','20261217130000')
order by 1,2,3;
