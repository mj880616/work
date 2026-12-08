-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·칸·검사가 함께 없음).
with t as (select to_regclass('public.app_notes') as f),
history as (select count(*) filter(where name='note_tags_column') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261208210000'),
cols as (select count(*) as n from pg_attribute a join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
  where a.attrelid=(select f from t) and a.attname='tags' and not a.attisdropped and a.atttypid='text[]'::regtype and a.attnotnull and a.attacl is null
    and pg_get_expr(d.adbin,d.adrelid)='''{}''::text[]'),
anycol as (select count(*) as n from pg_attribute where attrelid=(select f from t) and attname='tags' and not attisdropped),
chk as (select count(*) as n from pg_constraint where conrelid=(select f from t) and conname='app_notes_tags_check' and contype='c' and convalidated)
select 'column, check and history agree' as item,case when (history.n=0 and anycol.n=0 and chk.n=0)
  or (history.n=1 and history.named=1 and anycol.n=1 and cols.n=1 and chk.n=1) then '예' else '아니오' end as ok
  from history,cols,anycol,chk
union all select 'notes: RLS on, owner policy plus trash hidden only',case when (select f from t) is not null
  and (select relrowsecurity and not relforcerowsecurity from pg_class where oid=(select f from t))
  and (select count(*) from pg_policy where polrelid=(select f from t))=2
  and exists(select 1 from pg_policy where polrelid=(select f from t) and polname='notes_owner_all' and polcmd='*' and polpermissive and polroles=array[to_regrole('authenticated')::oid])
  and exists(select 1 from pg_policy where polrelid=(select f from t) and polname='app_notes_trash_hidden' and polcmd='*' and not polpermissive) then '예' else '아니오' end
union all select 'anon has nothing on notes',case when (select f from t) is not null and not (
  has_table_privilege('anon',(select f from t),'select,insert,update,delete,truncate,references,trigger')
  or has_any_column_privilege('anon',(select f from t),'select,insert,update,references')) then '예' else '아니오' end
union all select 'authenticated keeps table privileges',case when has_table_privilege('authenticated','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'notes table readable',case when (select f from t) is not null and (select count(*) from public.app_notes)>=0 then '예' else '아니오' end;
