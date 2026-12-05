-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·검사 정의가 함께 맞음).
with t as (select to_regclass('public.app_notes') as f),
history as (select count(*) filter(where name='note_attach_limit_high') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261206010000'),
chk as (select count(*) as n,
    count(*) filter(where convalidated and pg_get_constraintdef(oid) like '%jsonb_array_length(attachments) <= 1000)%' and pg_get_constraintdef(oid) like '%16777216%'
      and pg_get_constraintdef(oid) not like '%jsonb_array_length(attachments) <= 20)%' and pg_get_constraintdef(oid) like '%{19,ocr,text}%') as new_def,
    count(*) filter(where convalidated and pg_get_constraintdef(oid) like '%jsonb_array_length(attachments) <= 20)%' and pg_get_constraintdef(oid) like '%{19,ocr,text}%'
      and pg_get_constraintdef(oid) not like '%<= 1000)%' and pg_get_constraintdef(oid) not like '%16777216%') as old_def
  from pg_constraint where conrelid=(select f from t) and conname='app_notes_attachments_check' and contype='c')
select 'history and attachments check agree' as item,case when (history.n=0 and chk.n=1 and chk.old_def=1) or (history.n=1 and history.named=1 and chk.n=1 and chk.new_def=1) then '예' else '아니오' end as ok from history,chk
union all select 'only one attachments check in public',case when (select count(*) from pg_constraint where connamespace='public'::regnamespace and conname='app_notes_attachments_check')=1 then '예' else '아니오' end
union all select 'notes: RLS on, owner policy kept',case when (select f from t) is not null
  and (select relrowsecurity and not relforcerowsecurity from pg_class where oid=(select f from t))
  and exists(select 1 from pg_policy where polrelid=(select f from t) and polname='notes_owner_all' and polcmd='*' and polpermissive and polroles=array[to_regrole('authenticated')::oid])
  and exists(select 1 from pg_policy where polrelid=(select f from t) and polname='app_notes_trash_hidden' and polcmd='*' and not polpermissive) then '예' else '아니오' end
union all select 'anon has nothing on notes',case when (select f from t) is not null and not (
  has_table_privilege('anon',(select f from t),'select,insert,update,delete,truncate,references,trigger')
  or has_any_column_privilege('anon',(select f from t),'select,insert,update,references')) then '예' else '아니오' end
union all select 'notes table readable',case when (select f from t) is not null and (select count(*) from public.app_notes)>=0 then '예' else '아니오' end;
