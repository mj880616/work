-- SELECT only. 적용 전 pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·제목 없음). 적용 전 기대: 모두 예, 표 권한 해시는 기록용.
-- expect: new migration absent = 예
-- expect: document trash cols applied = 예
-- expect: bargaining trash applied = 예
-- expect: documents table with used columns = 예
-- expect: hide policy and RLS in place = 예
-- expect: intercept and index absent = 예
-- expect: no other delete trigger = 예
-- expect: replaced functions match repository = 예
-- expect: table grants hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261218100000') then '예' else '아니오' end as value
union all select 'document trash cols applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261217150000' and name='document_trash_cols')=1 then '예' else '아니오' end
union all select 'bargaining trash applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261217160000' and name='bargaining_trash')=1 then '예' else '아니오' end
union all select 'documents table with used columns',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_documents') and not attisdropped and attname in ('id','workspace_id','title','file_name','file_id','deleted_at'))=6 then '예' else '아니오' end
union all select 'hide policy and RLS in place',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_documents'))=2 and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_documents') and polname='app_documents_trash_hidden' and not polpermissive) and exists(select 1 from pg_class where oid=to_regclass('public.app_documents') and relrowsecurity and not relforcerowsecurity) then '예' else '아니오' end
union all select 'intercept and index absent',case when to_regprocedure('private.app_trash_document_before_delete()') is null and to_regclass('public.app_documents_trash_idx') is null then '예' else '아니오' end
union all select 'no other delete trigger',case when not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_documents') and not tgisinternal and (tgtype & 8)<>0) then '예' else '아니오' end
union all select 'replaced functions match repository',case when (select count(*) from pg_proc where (oid=to_regprocedure('public.app_trash_list(text)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='ab96bf288ed7993741b22e72583dfe83') or (oid=to_regprocedure('public.app_trash_restore(text,uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='7371365d01784e5f7f83cb8a99e4d077') or (oid=to_regprocedure('public.app_trash_purge(text,uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='fcf96c24dfd6b48cba5e412f47cd4ac8'))=3 then '예' else '아니오' end
union all select 'table grants hash',(select md5(coalesce(relacl::text,'none')) from pg_class where oid=to_regclass('public.app_documents'));
