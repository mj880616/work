-- SELECT only. Run before dry-run/apply. pg_catalog·migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 모두 예. recent migrations는 기록만.
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261219030000') then '예' else '아니오' end as value
union all select 'tg_send_2_db recorded',case when (select count(*) from supabase_migrations.schema_migrations where version='20261217140000' and name='tg_send_2_db')=1 then '예' else '아니오' end
union all select 'address book tables present',case when to_regclass('public.app_tg_contacts') is not null and to_regclass('public.app_tg_send_candidates') is not null and to_regclass('public.app_tg_send_sessions') is not null then '예' else '아니오' end
union all select 'helper functions present',case when to_regprocedure('private.app_tg_send_user_ws(uuid)') is not null and to_regprocedure('private.app_tg_send_my_ws()') is not null and to_regprocedure('private.app_tg_send_ready(uuid,boolean)') is not null then '예' else '아니오' end
union all select 'new functions absent',case when not (to_regprocedure('public.app_tg_app_find_open(uuid)') is not null or to_regprocedure('public.app_tg_app_candidates_put(uuid,jsonb)') is not null or to_regprocedure('public.app_tg_contact_app_add(text)') is not null) then '예' else '아니오' end
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
