-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog와 migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 아래 예/아니오 항목 모두 예. 함수 해시는 값만 남긴다.
-- expect: search function source hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261208210000') then '예' else '아니오' end as value
union all select 'previous search migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261126180000' and name='search_space_insensitive')=1 then '예' else '아니오' end
union all select 'org record trash columns applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261208100000' and name='org_record_trash_cols')=1 then '예' else '아니오' end
union all select 'deleted_at on organizations, records and timeline',case when (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_suborganizations'),to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_timeline')) and attname='deleted_at' and atttypid='timestamptz'::regtype and not attisdropped)=3 then '예' else '아니오' end
union all select 'one search function',case when (select count(*) from pg_proc where proname='app_search_records' and pronamespace='public'::regnamespace)=1 then '예' else '아니오' end
union all select 'search function is the file text version',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_search_records(text,text[],integer,integer,text)')
  and not prosecdef and provolatile='s' and proconfig=array['search_path=""'] and length(prosrc)=16215 and md5(prosrc)='b71987c1b2865f47de66c1f1bc3645ec') then '예' else '아니오' end
union all select 'authenticated can execute search',case when has_function_privilege('authenticated',to_regprocedure('public.app_search_records(text,text[],integer,integer,text)'),'execute') then '예' else '아니오' end
union all select 'anon cannot execute search',case when not has_function_privilege('anon',to_regprocedure('public.app_search_records(text,text[],integer,integer,text)'),'execute') then '예' else '아니오' end
union all select 'service_role cannot execute search',case when not has_function_privilege('service_role',to_regprocedure('public.app_search_records(text,text[],integer,integer,text)'),'execute') then '예' else '아니오' end
union all select 'search function source hash',(select md5(prosrc) from pg_proc where oid=to_regprocedure('public.app_search_records(text,text[],integer,integer,text)'));
