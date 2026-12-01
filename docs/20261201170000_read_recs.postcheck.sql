-- SELECT only. Works after apply (record + new table + new columns) and after rollback/dry-run (no record + none of them).
-- 예/아니오 항목은 모두 예. 개수·해시 항목은 사전 확인의 같은 이름 값과 같아야 한다(기존 줄·기존 칸 권한·정책·다른 제약·색인 그대로).
with history as (
  select count(*) as n,count(*) filter(where name='read_recs') as named from supabase_migrations.schema_migrations where version='20261201170000'
), shape as (
  select to_regclass('public.app_ai_feedback') as f,
    (select count(*) from pg_attribute where attrelid=to_regclass('public.app_now_interests') and attname in ('place','side') and not attisdropped) as icols,
    (select count(*) from pg_attribute where attrelid=to_regclass('public.app_home_day_picks') and attname in ('recs','recs_at') and not attisdropped) as dcols,
    (select count(*) from pg_constraint where conrelid=to_regclass('public.app_now_interests') and conname='app_now_interests_topic_unique') as old_unique,
    (select count(*) from pg_constraint where conrelid=to_regclass('public.app_now_interests') and conname in ('app_now_interests_place_topic_unique','app_now_interests_place_check','app_now_interests_side_check')) as new_cons,
    (select count(*) from pg_constraint where conrelid=to_regclass('public.app_now_interests') and conname='app_now_interests_topic_check'
       and pg_get_constraintdef(oid) ~ 'place' = (to_regclass('public.app_ai_feedback') is not null)) as topic_check_ok
)
select 'new objects and history agree' as item,case when shape.topic_check_ok=1 and (
  (history.n=0 and shape.f is null and shape.icols=0 and shape.dcols=0 and shape.old_unique=1 and shape.new_cons=0)
  or (history.n=1 and history.named=1 and shape.f is not null and shape.icols=2 and shape.dcols=2 and shape.old_unique=0 and shape.new_cons=3)) then '예' else '아니오' end as value
  from history,shape
union all select 'feedback table: RLS on, 1 owner policy for authenticated only',case when (select f from shape) is null or (
  (select relrowsecurity from pg_class where oid=(select f from shape))
  and (select count(*) from pg_policy where polrelid=(select f from shape))=1
  and (select count(*) from pg_policy where polrelid=(select f from shape) and polroles=array[to_regrole('authenticated')::oid] and polpermissive
       and pg_get_expr(polqual,polrelid) ~ 'app_is_workspace_owner' and pg_get_expr(polwithcheck,polrelid) ~ 'app_is_workspace_owner')=1) then '예' else '아니오' end
union all select 'feedback table: anon, PUBLIC and service_role have nothing',case when (select f from shape) is null or (
  not has_table_privilege('anon',(select f from shape),'select,insert,update,delete,truncate,references,trigger')
  and not has_any_column_privilege('anon',(select f from shape),'select,insert,update,references')
  and not has_table_privilege('service_role',(select f from shape),'select,insert,update,delete,truncate,references,trigger')
  and not has_any_column_privilege('service_role',(select f from shape),'select,insert,update,references')
  and not exists(select 1 from pg_class where oid=(select f from shape) and relacl::text ~ '(^|[{,])=')) then '예' else '아니오' end
union all select 'feedback table: authenticated edits body and active only',case when (select f from shape) is null or (
  has_table_privilege('authenticated',(select f from shape),'select,delete')
  and not has_table_privilege('authenticated',(select f from shape),'insert,update,truncate,references,trigger')
  and has_column_privilege('authenticated',(select f from shape),'body','insert,update')
  and has_column_privilege('authenticated',(select f from shape),'active','update')
  and not has_column_privilege('authenticated',(select f from shape),'applied','insert')
  and not has_column_privilege('authenticated',(select f from shape),'applied','update')
  and not has_column_privilege('authenticated',(select f from shape),'rating','update')
  and not has_column_privilege('authenticated',(select f from shape),'place','update')
  and not has_column_privilege('authenticated',(select f from shape),'workspace_id','update')) then '예' else '아니오' end
union all select 'new columns: authenticated only, no anon or service_role column grant',case when not exists(
  select 1 from pg_attribute where attrelid in (to_regclass('public.app_now_interests'),to_regclass('public.app_home_day_picks'))
    and attname in ('place','side','recs','recs_at') and not attisdropped
    and (attacl::text ~ '(^|[{,])(anon|service_role)?=')) then '예' else '아니오' end
union all select 'interests place and side defaults on every row',case when (select icols from shape)=0 or not exists(
  select 1 from public.app_now_interests where to_jsonb(app_now_interests)->>'place'<>'read' or to_jsonb(app_now_interests)->>'side'<>'like') then '예' else '아니오' end
union all select 'interests rows',count(*)::text from public.app_now_interests
union all select 'day picks rows',count(*)::text from public.app_home_day_picks
union all select 'interests policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_now_interests')
union all select 'day picks policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_home_day_picks')
union all select 'interests table grants hash',md5(coalesce((select relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'') from pg_class where oid=to_regclass('public.app_now_interests')),''))
union all select 'day picks table grants hash',md5(coalesce((select relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'') from pg_class where oid=to_regclass('public.app_home_day_picks')),''))
union all select 'interests old column grants hash',md5(coalesce(string_agg(attname||':'||coalesce(attacl::text,''),',' order by attname),'')) from pg_attribute where attrelid=to_regclass('public.app_now_interests') and attnum>0 and not attisdropped and attname not in ('place','side')
union all select 'day picks old column grants hash',md5(coalesce(string_agg(attname||':'||coalesce(attacl::text,''),',' order by attname),'')) from pg_attribute where attrelid=to_regclass('public.app_home_day_picks') and attnum>0 and not attisdropped and attname not in ('recs','recs_at')
union all select 'interests other constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_now_interests')
  and conname not in ('app_now_interests_topic_unique','app_now_interests_topic_check','app_now_interests_place_topic_unique','app_now_interests_place_check','app_now_interests_side_check')
union all select 'day picks other constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_home_day_picks') and conname<>'app_home_day_picks_recs_check'
union all select 'interests other indexes hash',md5(coalesce(string_agg(indexname||':'||indexdef,',' order by indexname),'')) from pg_indexes where schemaname='public' and tablename='app_now_interests'
  and indexname not in ('app_now_interests_topic_unique','app_now_interests_place_topic_unique')
union all select 'day picks indexes hash',md5(coalesce(string_agg(indexname||':'||indexdef,',' order by indexname),'')) from pg_indexes where schemaname='public' and tablename='app_home_day_picks'
union all select 'triggers hash',md5(coalesce(string_agg(tgrelid::regclass::text||':'||tgname||':'||tgenabled::text,',' order by tgrelid::regclass::text,tgname),'')) from pg_trigger
  where tgrelid in (to_regclass('public.app_now_interests'),to_regclass('public.app_home_day_picks')) and not tgisinternal;

