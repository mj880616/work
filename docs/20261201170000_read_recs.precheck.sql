-- SELECT only. Run before dry-run/apply (also the dry-run before/after comparison). Aggregates and hashes only; no row values (낱말·글 내용 없음).
-- 적용 전 기대: 이번 기록 없음 예 / 앞 단계(now_detail·home_day_picks) 기록과 소유자 함수 예 / 새 표 없음 예 / 관심 칩 표에 place·side 없음 예 /
--   하루 고르기 표에 recs 없음 예 / 관심 칩 표 옛 제약 둘 있음 예 / 두 표 RLS 예 / anon 표 권한 아니오.
--   그 밖의 개수·해시는 사후 확인과 같은 값이어야 한다(기존 줄·기존 칸 권한·정책·다른 제약·색인을 바꾸지 않음).
-- expect: new migration absent = 예
-- expect: prerequisites recorded = 예
-- expect: new table absent = 예
-- expect: interests without place and side = 예
-- expect: day picks without recs = 예
-- expect: interests old constraints = 예
-- expect: RLS enabled on both = 예
-- expect: anon table privilege = 아니오
-- expect: interests rows = 기록
-- expect: day picks rows = 기록
-- expect: interests policies hash = 기록
-- expect: day picks policies hash = 기록
-- expect: interests table grants hash = 기록
-- expect: day picks table grants hash = 기록
-- expect: interests old column grants hash = 기록
-- expect: day picks old column grants hash = 기록
-- expect: interests other constraints hash = 기록
-- expect: day picks other constraints hash = 기록
-- expect: interests other indexes hash = 기록
-- expect: day picks indexes hash = 기록
-- expect: triggers hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261201170000') then '예' else '아니오' end as value
union all select 'prerequisites recorded',case when (select count(*) from supabase_migrations.schema_migrations where (version='20261102140000' and name='now_detail') or (version='20261109180000' and name='home_day_picks'))=2
  and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then '예' else '아니오' end
union all select 'new table absent',case when to_regclass('public.app_ai_feedback') is null then '예' else '아니오' end
union all select 'interests without place and side',case when to_regclass('public.app_now_interests') is not null and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_now_interests') and attname in ('place','side') and not attisdropped) then '예' else '아니오' end
union all select 'day picks without recs',case when to_regclass('public.app_home_day_picks') is not null and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_home_day_picks') and attname in ('recs','recs_at') and not attisdropped) then '예' else '아니오' end
union all select 'interests old constraints',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_now_interests') and conname in ('app_now_interests_topic_unique','app_now_interests_topic_check'))=2 then '예' else '아니오' end
union all select 'RLS enabled on both',case when (select count(*) from pg_class where oid in (to_regclass('public.app_now_interests'),to_regclass('public.app_home_day_picks')) and relrowsecurity)=2 then '예' else '아니오' end
union all select 'anon table privilege',case when has_table_privilege('anon','public.app_now_interests','select,insert,update,delete') or has_table_privilege('anon','public.app_home_day_picks','select,insert,update,delete') then '예' else '아니오' end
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
