-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록·칸·검사·색인·트리거·함수가 함께 없음).
with t as (select to_regclass('public.app_notes') as f),
history as (select count(*) filter(where name='note_parent') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261203120000'),
cols as (select count(*) as n from pg_attribute where attrelid=(select f from t) and attname='parent_note_id' and atttypid='uuid'::regtype and not attnotnull and not attisdropped),
chk as (select count(*) as n from pg_constraint where conrelid=(select f from t) and conname='app_notes_parent_not_self' and contype='c'),
trg as (select count(*) as n from pg_trigger where tgrelid=(select f from t) and tgname='app_notes_parent_guard' and tgenabled='O'),
fn as (select count(*) as n,count(*) filter(where p.prosecdef and p.proconfig=array['search_path=""']
    and not has_function_privilege('anon',p.oid,'execute') and not has_function_privilege('authenticated',p.oid,'execute')
    and not has_function_privilege('service_role',p.oid,'execute')) as valid
  from pg_proc p where p.oid=to_regprocedure('private.app_note_parent_guard()')),
idx as (select count(*) as n from pg_class where oid=to_regclass('public.app_notes_parent_idx'))
select 'column, check, index, trigger, function and history agree' as item,case when (history.n=0 and cols.n=0 and chk.n=0 and trg.n=0 and fn.n=0 and idx.n=0)
  or (history.n=1 and history.named=1 and cols.n=1 and chk.n=1 and trg.n=1 and fn.n=1 and fn.valid=1 and idx.n=1) then '예' else '아니오' end as ok
  from history,cols,chk,trg,fn,idx
union all select 'notes: RLS on, owner policy plus trash hidden only',case when (select f from t) is not null
  and (select relrowsecurity and not relforcerowsecurity from pg_class where oid=(select f from t))
  and (select count(*) from pg_policy where polrelid=(select f from t))=2
  and exists(select 1 from pg_policy where polrelid=(select f from t) and polname='notes_owner_all' and polcmd='*' and polpermissive and polroles=array[to_regrole('authenticated')::oid])
  and exists(select 1 from pg_policy where polrelid=(select f from t) and polname='app_notes_trash_hidden' and polcmd='*' and not polpermissive) then '예' else '아니오' end
union all select 'trash trigger still installed',case when exists(select 1 from pg_trigger where tgrelid=(select f from t) and tgname='app_notes_a_trash_before_delete' and tgenabled='O') then '예' else '아니오' end
union all select 'anon has nothing on notes',case when (select f from t) is not null and not (
  has_table_privilege('anon',(select f from t),'select,insert,update,delete,truncate,references,trigger')
  or has_any_column_privilege('anon',(select f from t),'select,insert,update,references')) then '예' else '아니오' end
union all select 'notes table readable',case when (select f from t) is not null and (select count(*) from public.app_notes)>=0 then '예' else '아니오' end;
