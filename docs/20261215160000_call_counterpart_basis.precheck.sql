-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(통화 행·이름 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 권한·정책 해시는 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: call feed migrations applied = 예
-- expect: tables present = 예
-- expect: basis columns absent = 예
-- expect: new functions absent = 예
-- expect: feed items grants = 기록
-- expect: call personal grants = 기록
-- expect: policies hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261215160000') then '예' else '아니오' end as value
union all select 'call feed migrations applied',case when (select count(*) from supabase_migrations.schema_migrations where (version,name) in (('20261024140000','call_tg_feed'),('20261025200000','call_personal_box'),('20261026190000','tg_sender_names')))=3 then '예' else '아니오' end
union all select 'tables present',case when to_regclass('public.app_feed_items') is not null and to_regclass('public.app_call_personal') is not null and to_regclass('public.app_tg_senders') is not null and to_regclass('public.app_tg_day_senders') is not null then '예' else '아니오' end
union all select 'basis columns absent',case when not exists(select 1 from pg_attribute where attrelid in (to_regclass('public.app_feed_items'),to_regclass('public.app_call_personal')) and not attisdropped and attname='counterpart_basis') then '예' else '아니오' end
union all select 'new functions absent',case when to_regprocedure('public.app_call_tg_names_near(uuid,date)') is null and to_regprocedure('public.app_call_counterpart_set(uuid,text,text,text)') is null then '예' else '아니오' end
union all select 'feed items grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_feed_items'))
union all select 'call personal grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_call_personal'))
union all select 'policies hash',(select md5(coalesce(string_agg(polrelid::regclass::text||polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polrelid::regclass::text,polname),'')) from pg_policy where polrelid in (to_regclass('public.app_feed_items'),to_regclass('public.app_call_personal')));
