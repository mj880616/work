-- SELECT only. Works after apply (record + the two doc columns + their checks) and after rollback/dry-run (none of them).
-- The hash/count items must equal the precheck values of the same name (no grant, other column, other constraint, policy, trigger or index change; no row added or removed).
-- 읽기 전용 역할에서 돈다: information_schema 대신 pg_catalog만 읽는다(#978).
with history as (
  select count(*) as n,count(*) filter(where name='meeting_doc_columns') as named from supabase_migrations.schema_migrations where version='20261208140000'
), col as (
  select count(*) as n,count(*) filter(where a.atttypid='jsonb'::regtype and not a.attnotnull and not a.atthasdef and a.attacl is null) as good
  from pg_attribute a
  where a.attrelid=to_regclass('public.app_meetings') and a.attname in ('transcript_doc','notes_doc') and not a.attisdropped
), chk as (
  select count(*) as n,count(*) filter(where contype='c' and convalidated) as good
  from pg_constraint where conrelid=to_regclass('public.app_meetings') and conname in ('app_meetings_transcript_doc_check','app_meetings_notes_doc_check')
)
select 'columns, checks and history agree' as item,case when (history.n=0 and col.n=0 and chk.n=0) or (history.n=1 and history.named=1 and col.n=2 and col.good=2 and chk.n=2 and chk.good=2) then '예' else '아니오' end as value
  from history,col,chk
union all select 'RLS still enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_meetings') and relrowsecurity) then '예' else '아니오' end
union all select 'one permissive owner policy',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_meetings') and polpermissive)=1 then '예' else '아니오' end
union all select 'no anon or public table privilege',case when not has_table_privilege('anon','public.app_meetings','select,insert,update,delete')
  and not exists(select 1 from pg_class where oid=to_regclass('public.app_meetings') and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'meetings rows',count(*)::text from public.app_meetings
union all select 'other columns hash',md5(coalesce(string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(pg_get_expr(d.adbin,d.adrelid),'none')||':'||coalesce(a.attacl::text,'none'),',' order by a.attname),''))
  from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
  where a.attrelid=to_regclass('public.app_meetings') and a.attnum>0 and not a.attisdropped and a.attname not in ('transcript_doc','notes_doc')
union all select 'other constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),''))
  from pg_constraint where conrelid=to_regclass('public.app_meetings') and conname not in ('app_meetings_transcript_doc_check','app_meetings_notes_doc_check')
union all select 'indexes hash',md5(coalesce(string_agg(indexname||':'||indexdef,',' order by indexname),'')) from pg_indexes where schemaname='public' and tablename='app_meetings'
union all select 'owner RLS grants hash',md5(coalesce(string_agg(relowner::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,''),''),''))
  from pg_class where oid=to_regclass('public.app_meetings')
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),''))
  from pg_policy where polrelid=to_regclass('public.app_meetings')
union all select 'triggers count',count(*)::text from pg_trigger where tgrelid=to_regclass('public.app_meetings') and not tgisinternal
union all select 'triggers hash',md5(coalesce(string_agg(tgname||':'||tgenabled::text||':'||pg_get_triggerdef(oid),',' order by tgname),'')) from pg_trigger where tgrelid=to_regclass('public.app_meetings') and not tgisinternal;
