-- SELECT only. 적용 전 pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·제목 없음). 적용 전 기대: 모두 예, 표 권한 해시는 기록용.
-- expect: new migration absent = 예
-- expect: reading trash applied = 예
-- expect: bargaining cases applied = 예
-- expect: cases table with trash column = 예
-- expect: feature and owner helpers present = 예
-- expect: replaced functions match repository = 예
-- expect: table grants hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261217160000') then '예' else '아니오' end as value
union all select 'reading trash applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261213100000' and name='reading_trash')=1 then '예' else '아니오' end
union all select 'bargaining cases applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261214100000' and name='bargaining_cases')=1 then '예' else '아니오' end
union all select 'cases table with trash column',case when to_regclass('public.app_bargaining_cases') is not null and exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_bargaining_cases') and attname='deleted_at' and not attisdropped) then '예' else '아니오' end
union all select 'feature and owner helpers present',case when to_regprocedure('private.app_workspace_has_feature(uuid,text)') is not null and to_regprocedure('private.app_is_workspace_owner(uuid)') is not null then '예' else '아니오' end
union all select 'replaced functions match repository',case when (select count(*) from pg_proc where (oid=to_regprocedure('public.app_trash_list(text)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='622c1436ccfe499a3c849f8da465c4e1') or (oid=to_regprocedure('public.app_trash_restore(text,uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='75928874525342d4f7a2b466aee9d620') or (oid=to_regprocedure('public.app_trash_purge(text,uuid)') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='26412322dbcc3b8244f3cc81cdbcb26e') or (oid=to_regprocedure('private.app_trash_auto_purge()') and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='42f7437bef7abf6968a87d1206730136'))=4 then '예' else '아니오' end
union all select 'table grants hash',(select md5(coalesce(relacl::text,'none')) from pg_class where oid=to_regclass('public.app_bargaining_cases'));
