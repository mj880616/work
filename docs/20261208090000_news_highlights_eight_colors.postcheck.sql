-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·검사 정의가 함께 맞음).
with t as (select to_regclass('public.app_news_highlights') as f),
history as (select count(*) filter(where name='news_highlights_eight_colors') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261208090000'),
chk as (select count(*) as n,
    count(*) filter(where convalidated and pg_get_constraintdef(oid) like '%''orange''%' and pg_get_constraintdef(oid) like '%''deep_green''%'
      and pg_get_constraintdef(oid) like '%''deep_blue''%' and pg_get_constraintdef(oid) like '%''deep_pink''%' and pg_get_constraintdef(oid) like '%memo IS NULL%') as new_def,
    count(*) filter(where convalidated and pg_get_constraintdef(oid) like '%''orange''%' and pg_get_constraintdef(oid) like '%memo IS NULL%'
      and pg_get_constraintdef(oid) not like '%deep_%') as old_def
  from pg_constraint where conrelid=(select f from t) and conname='app_news_highlights_mark_check' and contype='c')
select 'history and mark check agree' as item,case when (history.n=0 and chk.n=1 and chk.old_def=1) or (history.n=1 and history.named=1 and chk.n=1 and chk.new_def=1) then '예' else '아니오' end as ok from history,chk
union all select 'only one mark check in public',case when (select count(*) from pg_constraint where connamespace='public'::regnamespace and conname='app_news_highlights_mark_check')=1 then '예' else '아니오' end
union all select 'highlights: RLS on, 1 owner policy for authenticated only, no triggers',case when (select f from t) is not null
  and (select relrowsecurity from pg_class where oid=(select f from t))
  and (select count(*) from pg_policy where polrelid=(select f from t))=1
  and exists(select 1 from pg_policy where polrelid=(select f from t) and polname='news_highlights_owner_all' and polcmd='*' and polroles=array[to_regrole('authenticated')::oid])
  and (select count(*) from pg_trigger where tgrelid=(select f from t) and not tgisinternal)=0 then '예' else '아니오' end
union all select 'anon PUBLIC service_role have nothing',case when (select f from t) is not null and not (
  has_table_privilege('anon',(select f from t),'select,insert,update,delete,truncate,references,trigger')
  or has_any_column_privilege('anon',(select f from t),'select,insert,update,references')
  or has_table_privilege('service_role',(select f from t),'select,insert,update,delete,truncate,references,trigger')
  or has_any_column_privilege('service_role',(select f from t),'select,insert,update,references')
  or exists(select 1 from pg_class where oid=(select f from t) and relacl::text ~ '(^|[{,])=')) then '예' else '아니오' end
union all select 'authenticated: same column grants as before',case when (select f from t) is not null
  and has_table_privilege('authenticated',(select f from t),'select') and has_table_privilege('authenticated',(select f from t),'delete')
  and not has_table_privilege('authenticated',(select f from t),'insert,update,truncate,references,trigger')
  and not has_column_privilege('authenticated',(select f from t),'workspace_id','update') and not has_column_privilege('authenticated',(select f from t),'quote','update')
  and has_column_privilege('authenticated',(select f from t),'mark_kind','insert') and has_column_privilege('authenticated',(select f from t),'mark_color','insert')
  and has_column_privilege('authenticated',(select f from t),'mark_color','update') and not has_column_privilege('authenticated',(select f from t),'mark_kind','update') then '예' else '아니오' end;
