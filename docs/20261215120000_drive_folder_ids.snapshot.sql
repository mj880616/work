-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows, no folder ids).
-- 설정 표의 칸·권한·정책 해시와 새 표·새 함수가 없음(또는 있음)과 migration 기록을 남긴다(되돌린 뒤 같은지 대조).
select 'column' as kind,attname::text as name,format_type(atttypid,atttypmod)||':'||attnotnull::text||':'||coalesce(attacl::text,'') as definition
  from pg_attribute where attrelid=to_regclass('public.app_drive_settings') and attnum>0 and not attisdropped
union all select 'table acl','public.app_drive_settings',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_drive_settings'))
union all select 'policies','public.app_drive_settings',(select md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_drive_settings'))
union all select 'constraint',conname::text,md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid=to_regclass('public.app_drive_settings')
union all select 'new table','public.app_drive_folder_locks',coalesce(to_regclass('public.app_drive_folder_locks')::text,'absent')
union all select 'new function',f,coalesce(to_regprocedure(f)::text,'absent') from unnest(array['public.app_drive_folder_lock_take(uuid,text,integer)','public.app_drive_folder_lock_free(uuid,text,uuid)']) f
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261010180000','20261215120000')
order by 1,2,3;
