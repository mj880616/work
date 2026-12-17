-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·제목·주소·본문 없음). 적용 뒤 예/아니오는 모두 예, 표 권한·정책·트리거는 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: note column present = 예
-- expect: note foreign key cascades to notes = 예
-- expect: one row per note index = 예
-- expect: url may be empty = 예
-- expect: origin check adds note = 예
-- expect: note shape check present = 예
-- expect: add note function definer fixed path = 예
-- expect: add note function authenticated only = 예
-- expect: no screen grant on note or origin = 예
-- expect: RLS enabled and not forced = 예
-- expect: no anon public service grants = 예
-- expect: table grants hash = 기록
-- expect: policies hash = 기록
-- expect: triggers = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261217130000' and name='reading_note')=1 then '예' else '아니오' end as value
union all select 'note column present',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_reading_items') and attname='note_id' and atttypid='uuid'::regtype and not attnotnull and not attisdropped) then '예' else '아니오' end
union all select 'note foreign key cascades to notes',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_reading_items') and conname='app_reading_items_note_fkey' and contype='f' and confrelid=to_regclass('public.app_notes') and confdeltype='c')=1 then '예' else '아니오' end
union all select 'one row per note index',case when exists(select 1 from pg_index where indexrelid=to_regclass('public.app_reading_items_note_unique') and indisunique and indpred is not null) then '예' else '아니오' end
union all select 'url may be empty',case when exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_reading_items') and attname='url' and not attnotnull and not attisdropped) and (select count(*) from pg_constraint where conrelid=to_regclass('public.app_reading_items') and conname='app_reading_items_url_check')=1 then '예' else '아니오' end
union all select 'origin check adds note',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_reading_items') and conname='app_reading_items_origin_check' and pg_get_constraintdef(oid)='CHECK ((origin = ANY (ARRAY[''direct''::text, ''news''::text, ''outside''::text, ''note''::text])))')=1 then '예' else '아니오' end
union all select 'note shape check present',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_reading_items') and conname='app_reading_items_note_shape_check' and contype='c' and convalidated)=1 then '예' else '아니오' end
union all select 'add note function definer fixed path',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_reading_add_note(uuid)') and prosecdef and proconfig=array['search_path=""']) then '예' else '아니오' end
union all select 'add note function authenticated only',case when has_function_privilege('authenticated','public.app_reading_add_note(uuid)','execute') and not has_function_privilege('anon','public.app_reading_add_note(uuid)','execute') and not exists(select 1 from pg_proc where oid=to_regprocedure('public.app_reading_add_note(uuid)') and (proacl is null or proacl::text ~ '(^|[{,])(anon|service_role)?=')) then '예' else '아니오' end
union all select 'no screen grant on note or origin',case when not has_column_privilege('authenticated','public.app_reading_items','note_id','insert') and not has_column_privilege('authenticated','public.app_reading_items','note_id','update') and not has_column_privilege('authenticated','public.app_reading_items','origin','insert') and not has_column_privilege('authenticated','public.app_reading_items','origin','update') and not has_column_privilege('authenticated','public.app_reading_items','url','update') then '예' else '아니오' end
union all select 'RLS enabled and not forced',case when exists(select 1 from pg_class where oid=to_regclass('public.app_reading_items') and relrowsecurity and not relforcerowsecurity) then '예' else '아니오' end
union all select 'no anon public service grants',case when not exists(select 1 from pg_class where oid=to_regclass('public.app_reading_items') and coalesce(relacl::text ~ '(^|[{,])(anon|service_role)?=', false)) and not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_reading_items') and coalesce(attacl::text ~ '(^|[{,])(anon|service_role)?=', false)) then '예' else '아니오' end
union all select 'table grants hash',(select md5(coalesce(relacl::text,'none')) from pg_class where oid=to_regclass('public.app_reading_items'))
union all select 'policies hash',(select md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_reading_items'))
union all select 'triggers',(select coalesce(string_agg(tgname::text||':'||tgfoid::regprocedure::text||':'||tgenabled::text,',' order by tgname),'') from pg_trigger where tgrelid=to_regclass('public.app_reading_items') and not tgisinternal);
