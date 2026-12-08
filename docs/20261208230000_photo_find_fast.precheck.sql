-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog와 migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 아래 예/아니오 항목 모두 예. 함수 해시·최근 기록은 값만 남긴다.
-- expect: find function source hash = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261208230000') then '예' else '아니오' end as value
union all select 'photo words and photo find steps applied',case when (select count(*) from supabase_migrations.schema_migrations where (version='20261130150000' and name='photo_words') or (version='20261130150100' and name='photo_find'))=2 then '예' else '아니오' end
union all select 'one find function',case when (select count(*) from pg_proc where proname='app_photo_find' and pronamespace='public'::regnamespace)=1 then '예' else '아니오' end
union all select 'find function is the 20261130150100 file text',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_photo_find(text[],date,date,integer)')
  and not prosecdef and provolatile='s' and proconfig=array['search_path=""'] and length(prosrc)=2601 and md5(prosrc)='c61fe3dbe4b38964475baf29a8a9e4cc') then '예' else '아니오' end
union all select 'find: authenticated only',case when has_function_privilege('authenticated',to_regprocedure('public.app_photo_find(text[],date,date,integer)'),'execute')
  and not has_function_privilege('anon',to_regprocedure('public.app_photo_find(text[],date,date,integer)'),'execute')
  and not has_function_privilege('service_role',to_regprocedure('public.app_photo_find(text[],date,date,integer)'),'execute') then '예' else '아니오' end
union all select 'word_key column absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_photo_words') and attname='word_key' and not attisdropped) then '예' else '아니오' end
union all select 'new index absent',case when to_regclass('public.app_photo_words_key_idx') is null then '예' else '아니오' end
union all select 'words table RLS on, one policy',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_photo_words')) and (select count(*) from pg_policy where polrelid=to_regclass('public.app_photo_words'))=1 then '예' else '아니오' end
union all select 'authenticated reads own membership rows',case when has_table_privilege('authenticated','public.app_workspace_members','select') and (select relrowsecurity from pg_class where oid=to_regclass('public.app_workspace_members')) then '예' else '아니오' end
union all select 'find function source hash',(select md5(prosrc) from pg_proc where oid=to_regprocedure('public.app_photo_find(text[],date,date,integer)'))
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
