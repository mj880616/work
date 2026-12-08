-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·칸·색인 없음, 함수는 이전 판).
with f as (
  select to_regprocedure('public.app_photo_find(text[],date,date,integer)') as fn
), history as (
  select count(*) filter(where name='photo_find_fast') as named, count(*) as n from supabase_migrations.schema_migrations where version='20261208230000'
), col as (
  select count(*) as n from pg_attribute a join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
   where a.attrelid=to_regclass('public.app_photo_words') and a.attname='word_key' and not a.attisdropped
     and a.attgenerated='s' and a.atttypid='text'::regtype and pg_get_expr(d.adbin,d.adrelid)='lower(word)' and a.attacl is null
), any_col as (
  select count(*) as n from pg_attribute where attrelid=to_regclass('public.app_photo_words') and attname='word_key' and not attisdropped
), idx as (
  select count(*) as n from pg_index i where i.indexrelid=to_regclass('public.app_photo_words_key_idx') and i.indrelid=to_regclass('public.app_photo_words')
     and not i.indisunique and i.indnatts=2 and pg_get_expr(i.indpred,i.indrelid)='(hidden_at IS NULL)'
)
select 'function, column, index and history agree' as item,case when f.fn is not null and (
  (history.n=0 and any_col.n=0 and to_regclass('public.app_photo_words_key_idx') is null
     and exists(select 1 from pg_proc where oid=f.fn and length(prosrc)=2601 and md5(prosrc)='c61fe3dbe4b38964475baf29a8a9e4cc'))
  or (history.n=1 and history.named=1 and col.n=1 and idx.n=1
     and exists(select 1 from pg_proc where oid=f.fn and length(prosrc)=3243 and md5(prosrc)='29c36ca240502926b9fb08c070dc44d5'))) then '예' else '아니오' end as value
  from f,history,col,any_col,idx
union all select 'only one app_photo_find',case when (select count(*) from pg_proc where proname='app_photo_find' and pronamespace='public'::regnamespace)=1 then '예' else '아니오' end
union all select 'security invoker, stable, search_path empty',case when exists(select 1 from pg_proc where oid=(select fn from f)
  and not prosecdef and proconfig=array['search_path=""'] and provolatile='s') then '예' else '아니오' end
union all select 'find: authenticated only',case when has_function_privilege('authenticated',(select fn from f),'execute')
  and not has_function_privilege('anon',(select fn from f),'execute') and not has_function_privilege('service_role',(select fn from f),'execute')
  and not exists(select 1 from pg_proc where oid=(select fn from f) and (proacl is null or proacl::text ~ '(^|[{,])=')) then '예' else '아니오' end
union all select 'words table RLS on, one policy, no anon',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_photo_words'))
  and (select count(*) from pg_policy where polrelid=to_regclass('public.app_photo_words'))=1
  and not has_table_privilege('anon','public.app_photo_words','select,insert,update,delete') then '예' else '아니오' end
union all select 'word_key not writable by authenticated',case when (select n from any_col)=0 then '예'
  when not has_column_privilege('authenticated','public.app_photo_words','word_key','insert')
   and not has_column_privilege('authenticated','public.app_photo_words','word_key','update') then '예' else '아니오' end;
