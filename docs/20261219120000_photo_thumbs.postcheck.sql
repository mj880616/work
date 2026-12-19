-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄 없음). 적용 뒤 모두 예.
-- expect: history row = 예
-- expect: thumbs RLS on with one owner policy = 예
-- expect: authenticated read insert delete only = 예
-- expect: no anon or service_role = 예
-- expect: shape checks present = 예
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261219120000' and name='photo_thumbs')=1 then '예' else '아니오' end as value
union all select 'thumbs RLS on with one owner policy',case when exists(select 1 from pg_class c where c.oid=to_regclass('public.app_photo_thumbs') and c.relrowsecurity
    and (select count(*) from pg_policy p where p.polrelid=c.oid)=1
    and exists(select 1 from pg_policy p where p.polrelid=c.oid and p.polroles=array[to_regrole('authenticated')::oid] and pg_get_expr(p.polqual,p.polrelid) like '%app_my_owner_workspaces%' and pg_get_expr(p.polwithcheck,p.polrelid) like '%app_my_owner_workspaces%')) then '예' else '아니오' end
union all select 'authenticated read insert delete only',case when has_table_privilege('authenticated','public.app_photo_thumbs','select') and has_table_privilege('authenticated','public.app_photo_thumbs','delete')
    and has_column_privilege('authenticated','public.app_photo_thumbs','image','insert') and not has_column_privilege('authenticated','public.app_photo_thumbs','created_at','insert')
    and not has_any_column_privilege('authenticated','public.app_photo_thumbs','update') and not has_table_privilege('authenticated','public.app_photo_thumbs','truncate') then '예' else '아니오' end
union all select 'no anon or service_role',case when not has_any_column_privilege('anon','public.app_photo_thumbs','select,insert,update') and not has_table_privilege('anon','public.app_photo_thumbs','delete')
    and not has_any_column_privilege('service_role','public.app_photo_thumbs','select,insert,update') and not has_table_privilege('service_role','public.app_photo_thumbs','delete') then '예' else '아니오' end
union all select 'shape checks present',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_photo_thumbs') and contype='c' and convalidated)=2 then '예' else '아니오' end;
