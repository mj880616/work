-- SELECT only. Save before apply. pg_catalog만 읽고 행 값은 읽지 않는다.
-- 새 함수가 아직 없음과 이번 기록이 없음을 기록한다(되돌린 뒤 같은지 대조). 읽는 표는 바꾸지 않으므로 정의를 읽지 않는다.
select 'function' as kind,'public.app_photo_find(text[],date,date,integer)' as name,coalesce(to_regprocedure('public.app_photo_find(text[],date,date,integer)')::text,'absent') as definition
union all select 'table',n,coalesce(to_regclass(n)::text,'absent')
  from unnest(array['public.app_photo_words','public.app_photo_tags','public.app_photo_tag_items']) n
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261130150100'
order by 1,2;
