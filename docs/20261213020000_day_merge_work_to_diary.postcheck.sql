-- SELECT only. 적용 뒤 실행한다. 예/아니오 항목은 모두 예. 'work days'·'work lines'·해시는 precheck와 같아야 하고,
-- 'merged diaries'·'created diaries'·'moved lines'는 기록이다(사람이 보는 결과 숫자: 붙인 날·새로 만든 날·옮긴 줄).
-- expect: merged diaries = 기록
-- expect: created diaries = 기록
-- expect: moved lines = 기록
-- expect: diary rows = 기록
select 'migration recorded' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261213020000' and name='day_merge_work_to_diary')=1 then '예' else '아니오' end as value
union all select 'every work day merged',case when not exists(select 1 from public.app_notes where kind='work' and deleted_at is null and not (metadata ? 'merged_to_diary')) then '예' else '아니오' end
union all select 'one diary per work day',case when (select count(*) from public.app_notes where kind='diary' and metadata ? 'day_merge')=(select count(*) from public.app_notes where kind='work' and deleted_at is null) then '예' else '아니오' end
union all select 'moved lines match work lines',case when (select coalesce(sum((metadata->'day_merge'->>'lines')::integer),0) from public.app_notes where kind='diary' and metadata ? 'day_merge')
  =(select coalesce(sum(cardinality(string_to_array(raw_text,E'\n'))),0) from public.app_notes where kind='work' and deleted_at is null) then '예' else '아니오' end
union all select 'RLS enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_notes') and relrowsecurity) then '예' else '아니오' end
union all select 'no anon or public table privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete')
  and not exists(select 1 from pg_class where oid=to_regclass('public.app_notes') and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'merged diaries',count(*)::text from public.app_notes where kind='diary' and (metadata->'day_merge'->>'created')='false'
union all select 'created diaries',count(*)::text from public.app_notes where kind='diary' and (metadata->'day_merge'->>'created')='true'
union all select 'moved lines',coalesce(sum((metadata->'day_merge'->>'lines')::integer),0)::text from public.app_notes where kind='diary' and metadata ? 'day_merge'
union all select 'work days',count(*)::text from public.app_notes where kind='work' and deleted_at is null
union all select 'work lines',coalesce(sum(cardinality(string_to_array(raw_text,E'\n'))),0)::text from public.app_notes where kind='work' and deleted_at is null
union all select 'diary rows',count(*)::text from public.app_notes where kind='diary'
union all select 'constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_notes')
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_notes')
union all select 'triggers hash',md5(coalesce(string_agg(tgname||':'||tgenabled::text||':'||tgfoid::regprocedure::text,'|' order by tgname),'')) from pg_trigger where tgrelid=to_regclass('public.app_notes') and not tgisinternal
union all select 'owner RLS grants hash',md5(coalesce(string_agg(relowner::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,''),''),'')) from pg_class where oid=to_regclass('public.app_notes');
