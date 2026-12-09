-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·칸·검사가 함께 없음).
with t as (select to_regclass('public.app_business_now') as f),
history as (select count(*) filter(where name='business_now_auto_lines') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261209110000'),
col as (select count(*) as n from pg_attribute where attrelid=(select f from t) and attname='auto_lines' and not attisdropped
  and atttypid='jsonb'::regtype and not attnotnull and not atthasdef
  and has_column_privilege('authenticated',attrelid,attnum,'insert') and has_column_privilege('authenticated',attrelid,attnum,'update')),
anycol as (select count(*) as n from pg_attribute where attrelid=(select f from t) and attname='auto_lines' and not attisdropped),
chk as (select count(*) as n from pg_constraint where conrelid=(select f from t) and conname='app_business_now_auto_lines_check' and contype='c' and convalidated)
select 'column, check and history agree' as item,case when (history.n=0 and anycol.n=0 and chk.n=0)
  or (history.n=1 and history.named=1 and anycol.n=1 and col.n=1 and chk.n=1) then '예' else '아니오' end as ok
  from history,col,anycol,chk
union all select 'business now: RLS on, owner policy only, one trigger',case when (select f from t) is not null
  and (select relrowsecurity from pg_class where oid=(select f from t))
  and (select count(*) from pg_policy where polrelid=(select f from t))=1
  and exists(select 1 from pg_policy where polrelid=(select f from t) and polname='business_now_owner_all' and polcmd='*' and polroles=array[to_regrole('authenticated')::oid])
  and (select count(*) from pg_trigger where tgrelid=(select f from t) and not tgisinternal)=1 then '예' else '아니오' end
union all select 'anon has nothing on business now',case when (select f from t) is not null and not (
  has_table_privilege('anon',(select f from t),'select,insert,update,delete,truncate,references,trigger')
  or has_any_column_privilege('anon',(select f from t),'select,insert,update,references')) then '예' else '아니오' end
union all select 'authenticated cannot move rows',case when not has_column_privilege('authenticated','public.app_business_now','workspace_id','update')
  and not has_column_privilege('authenticated','public.app_business_now','space_id','update')
  and not has_column_privilege('authenticated','public.app_business_now','week_start','update') then '예' else '아니오' end;
