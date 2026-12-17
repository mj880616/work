-- SELECT only. Works after apply (record + table) and after rollback/dry-run (no record + no table). Aggregates only; no row values.
-- 적용 뒤 기대: migration recorded 예 / table and guard 예 / RLS on 예 / three policies one restrictive 예 / anon or public privilege 아니오 /
--   authenticated insert or delete 아니오 / authenticated update columns = status,remind_at,decided_at,updated_at /
--   service_role delete 아니오 / service_role update columns = status,auto_closed,decided_at,updated_at / guard executable by nobody 예 / one trigger 예 / rows 0.
-- 되돌린 뒤 기대: migration recorded 아니오 / table and guard 아니오(나머지 줄은 표가 없어 '해당 없음').
with t as (select to_regclass('public.app_waiting_items') as oid), g as (select to_regprocedure('private.app_waiting_feature_guard()') as oid)
select 'migration recorded' as item,case when exists(select 1 from supabase_migrations.schema_migrations where version='20261216200000' and name='waiting_items') then '예' else '아니오' end as value
union all select 'table and guard',case when (select oid from t) is not null and (select oid from g) is not null then '예' else '아니오' end
union all select 'RLS on',case when (select oid from t) is null then '해당 없음' when (select relrowsecurity and not relforcerowsecurity from pg_class where oid=(select oid from t)) then '예' else '아니오' end
union all select 'three policies one restrictive',case when (select oid from t) is null then '해당 없음'
  when (select count(*) from pg_policy where polrelid=(select oid from t))=3 and (select count(*) from pg_policy where polrelid=(select oid from t) and not polpermissive)=1
   and not exists(select 1 from pg_policy where polrelid=(select oid from t) and polroles<>array['authenticated'::regrole]::oid[]) then '예' else '아니오' end
union all select 'anon or public privilege',case when (select oid from t) is null then '해당 없음'
  when exists(select 1 from pg_class where oid=(select oid from t) and coalesce(relacl::text,'') ~ '(^|[{,])(anon)?=')
    or exists(select 1 from pg_attribute where attrelid=(select oid from t) and attacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'authenticated insert or delete',case when (select oid from t) is null then '해당 없음'
  when has_table_privilege('authenticated',(select oid from t),'insert') or has_table_privilege('authenticated',(select oid from t),'delete') then '예' else '아니오' end
union all select 'authenticated update columns',case when (select oid from t) is null then '해당 없음' else
  (select string_agg(attname,',' order by attnum) from pg_attribute where attrelid=(select oid from t) and attnum>0 and not attisdropped and has_column_privilege('authenticated',(select oid from t),attname,'update')) end
union all select 'service_role delete',case when (select oid from t) is null then '해당 없음' when has_table_privilege('service_role',(select oid from t),'delete') then '예' else '아니오' end
union all select 'service_role update columns',case when (select oid from t) is null then '해당 없음' else
  (select string_agg(attname,',' order by attnum) from pg_attribute where attrelid=(select oid from t) and attnum>0 and not attisdropped and has_column_privilege('service_role',(select oid from t),attname,'update')) end
union all select 'guard executable by nobody',case when (select oid from g) is null then '해당 없음'
  when exists(select 1 from pg_proc where oid=(select oid from g) and prosecdef and proconfig=array['search_path=""'] and coalesce(proacl::text,'') !~ '(^|[{,])=')
   and not has_function_privilege('authenticated',(select oid from g),'execute') and not has_function_privilege('service_role',(select oid from g),'execute') then '예' else '아니오' end
union all select 'one trigger',case when (select oid from t) is null then '해당 없음' when (select count(*) from pg_trigger where tgrelid=(select oid from t) and not tgisinternal)=1 then '예' else '아니오' end
union all select 'rows',case when (select oid from t) is null then '해당 없음' else (select reltuples::bigint::text from pg_class where oid=(select oid from t)) end;
