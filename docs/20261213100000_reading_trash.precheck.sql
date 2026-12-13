-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·제목·주소·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 해시 항목은 사후 확인과 비교용으로 값만 남긴다(기록 — 표 권한은 바꾸지 않는다).
-- expect: new migration absent = 예
-- expect: auto purge applied = 예
-- expect: repeat track trash applied = 예
-- expect: reading table present = 예
-- expect: trash column absent = 예
-- expect: trash policy absent = 예
-- expect: trash trigger functions absent = 예
-- expect: no user trigger on table = 예
-- expect: trash index absent = 예
-- expect: needed columns present = 예
-- expect: one owner policy only = 예
-- expect: no anon public service grants = 예
-- expect: definer readers known = 예
-- expect: replaced functions match repository = 예
-- expect: RLS enabled and not forced = 예
-- expect: table grants hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261213100000') then '예' else '아니오' end as value
union all select 'auto purge applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261212100000' and name='trash_auto_purge')=1 then '예' else '아니오' end
union all select 'repeat track trash applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261213030000' and name='repeat_track_trash')=1 then '예' else '아니오' end
union all select 'reading table present',case when to_regclass('public.app_reading_items') is not null then '예' else '아니오' end
union all select 'trash column absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_reading_items') and attname='deleted_at' and not attisdropped) then '예' else '아니오' end
union all select 'trash policy absent',case when not exists(select 1 from pg_policy where polrelid=to_regclass('public.app_reading_items') and polname='app_reading_items_trash_hidden') then '예' else '아니오' end
union all select 'trash trigger functions absent',case when to_regprocedure('private.app_trash_reading_before_delete()') is null and to_regprocedure('private.app_trash_reading_dup_before_insert()') is null and to_regprocedure('private.app_trash_reading_relink_before_update()') is null then '예' else '아니오' end
union all select 'no user trigger on table',case when not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_reading_items') and not tgisinternal) then '예' else '아니오' end
union all select 'trash index absent',case when to_regclass('public.app_reading_items_trash_idx') is null then '예' else '아니오' end
union all select 'needed columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_reading_items') and not attisdropped and attname in ('id','workspace_id','url','title','site','saved_at','news_article_id','outside_article_id'))=8 and to_regclass('public.app_reading_items_url_unique') is not null then '예' else '아니오' end
union all select 'one owner policy only',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_reading_items'))=1 and exists(select 1 from pg_policy where polrelid=to_regclass('public.app_reading_items') and polname='reading_items_owner_all' and polpermissive and polroles=array['authenticated'::regrole::oid]) then '예' else '아니오' end
union all select 'no anon public service grants',case when not exists(select 1 from pg_class where oid=to_regclass('public.app_reading_items') and coalesce(relacl::text ~ '(^|[{,])(anon|service_role)?=', false)) then '예' else '아니오' end
union all select 'definer readers known',case when not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prosecdef and p.prosrc ~ 'app_reading_items([^a-z0-9_]|$)' and p.oid not in (coalesce(to_regprocedure('public.app_reading_keep(uuid,text,uuid,boolean,timestamptz)')::oid,0::oid),coalesce(to_regprocedure('public.app_news_user_save(uuid,text,text,jsonb)')::oid,0::oid),coalesce(to_regprocedure('public.app_news_prune(timestamptz,integer)')::oid,0::oid),coalesce(to_regprocedure('public.app_outside_prune(timestamptz,integer)')::oid,0::oid),coalesce(to_regprocedure('public.app_news_trim_bodies(timestamptz,integer)')::oid,0::oid))) and not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('v','m') and pg_get_viewdef(c.oid) ~ 'app_reading_items([^a-z0-9_]|$)') then '예' else '아니오' end
union all select 'replaced functions match repository',case when (select count(*) from pg_proc where (oid=to_regprocedure('public.app_trash_list(text)') and prosecdef and md5(prosrc)='4bc88ce615d1a552c0fdd096c4bb2516') or (oid=to_regprocedure('public.app_trash_restore(text,uuid)') and prosecdef and md5(prosrc)='51552053453569e94cddd8349878faf9') or (oid=to_regprocedure('public.app_trash_purge(text,uuid)') and prosecdef and md5(prosrc)='5a2fcc0f33281054eb40ef723de7a033') or (oid=to_regprocedure('private.app_trash_auto_purge()') and prosecdef and md5(prosrc)='744016595fa89b14097abe27585a9875'))=4 then '예' else '아니오' end
union all select 'RLS enabled and not forced',case when exists(select 1 from pg_class where oid=to_regclass('public.app_reading_items') and relrowsecurity and not relforcerowsecurity) then '예' else '아니오' end
union all select 'table grants hash',(select md5(coalesce(relacl::text,'none')) from pg_class where oid=to_regclass('public.app_reading_items'));
