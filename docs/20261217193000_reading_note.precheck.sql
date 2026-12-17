-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·제목·주소·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 해시 항목은 사후 확인과 비교용으로 값만 남긴다(기록 — 표 권한·정책·트리거는 바꾸지 않는다).
-- expect: new migration absent = 예
-- expect: reading trash applied = 예
-- expect: reading and notes tables present = 예
-- expect: note column absent = 예
-- expect: note checks and index absent = 예
-- expect: add note function absent = 예
-- expect: url not null now = 예
-- expect: origin check has three values = 예
-- expect: needed columns present = 예
-- expect: RLS enabled and not forced = 예
-- expect: no anon public service grants = 예
-- expect: table grants hash = 기록
-- expect: policies hash = 기록
-- expect: triggers = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261217193000') then '예' else '아니오' end as value
union all select 'reading trash applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261213100000' and name='reading_trash')=1 then '예' else '아니오' end
union all select 'reading and notes tables present',case when to_regclass('public.app_reading_items') is not null and to_regclass('public.app_notes') is not null then '예' else '아니오' end
union all select 'note column absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_reading_items') and attname='note_id' and not attisdropped) then '예' else '아니오' end
union all select 'note checks and index absent',case when not exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_reading_items') and conname in ('app_reading_items_note_shape_check','app_reading_items_note_fkey')) and to_regclass('public.app_reading_items_note_unique') is null then '예' else '아니오' end
union all select 'add note function absent',case when to_regprocedure('public.app_reading_add_note(uuid)') is null then '예' else '아니오' end
union all select 'url not null now',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_reading_items') and attname='url' and attnotnull and not attisdropped) then '예' else '아니오' end
union all select 'origin check has three values',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_reading_items') and conname='app_reading_items_origin_check' and pg_get_constraintdef(oid)='CHECK ((origin = ANY (ARRAY[''direct''::text, ''news''::text, ''outside''::text])))')=1 then '예' else '아니오' end
union all select 'needed columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_reading_items') and not attisdropped and attname in ('id','workspace_id','url','origin','saved_at','read_at','body','news_article_id','outside_article_id','deleted_at'))=10 and (select count(*) from pg_attribute where attrelid=to_regclass('public.app_notes') and not attisdropped and attname in ('id','workspace_id','kind','deleted_at'))=4 then '예' else '아니오' end
union all select 'RLS enabled and not forced',case when exists(select 1 from pg_class where oid=to_regclass('public.app_reading_items') and relrowsecurity and not relforcerowsecurity) then '예' else '아니오' end
union all select 'no anon public service grants',case when not exists(select 1 from pg_class where oid=to_regclass('public.app_reading_items') and coalesce(relacl::text ~ '(^|[{,])(anon|service_role)?=', false)) and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_reading_items') and coalesce(attacl::text ~ '(^|[{,])(anon|service_role)?=', false)) then '예' else '아니오' end
union all select 'table grants hash',(select md5(coalesce(relacl::text,'none')) from pg_class where oid=to_regclass('public.app_reading_items'))
union all select 'policies hash',(select md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_reading_items'))
union all select 'triggers',(select coalesce(string_agg(tgname::text||':'||tgfoid::regprocedure::text||':'||tgenabled::text,',' order by tgname),'') from pg_trigger where tgrelid=to_regclass('public.app_reading_items') and not tgisinternal);
