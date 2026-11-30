-- SELECT only. pg_catalog만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·함수가 함께 없음).
with f as (select to_regprocedure('public.app_photo_find(text[],date,date,integer)') as e),
history as (select count(*) filter(where name='photo_find') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261130150100')
select 'function and history agree' as item,case when
  (history.n=0 and f.e is null) or (history.n=1 and history.named=1 and f.e is not null) then '예' else '아니오' end as ok
  from f,history
union all select 'security invoker, stable, empty search_path',case when (select e from f) is null or exists(
  select 1 from pg_proc p where p.oid=(select e from f) and not p.prosecdef and p.provolatile='s'
    and p.proconfig = array['search_path=""']) then '예' else '아니오' end
union all select 'execute: authenticated only (no anon, PUBLIC, service_role)',case when (select e from f) is null or (
  has_function_privilege('authenticated',(select e from f),'execute')
  and not has_function_privilege('anon',(select e from f),'execute')
  and not has_function_privilege('service_role',(select e from f),'execute')
  and not exists(select 1 from pg_proc where oid=(select e from f) and proacl::text ~ '(^|[{,])=')) then '예' else '아니오' end;
