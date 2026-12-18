-- SELECT only. Aggregates and hashes; no profile text. Run before dry-run/apply (also the dry-run before/after comparison).
-- 적용 전 기대: 앞 단계(profile_view_prefs_upcoming_done) 기록 예 / 이번 기록 없음 예 / 화면 기억 검사에 upcoming_done 칸이 있고 전체 한도 4000 예 /
--   4000바이트 넘는 화면 기억 0 / RLS 예 / anon 아니오 / 정책 2개 예. 한도 근처(3800바이트 넘음) 개수·가장 큰 크기는 숫자만 기록(내용은 읽지 않는다).
-- 이 값이 다르면 적용하지 않고 멈춘다(권한·정책을 넓히지 않는다).
-- read_only 요청은 표 소유자가 아닌 역할로 돈다. pg_constraint·pg_get_constraintdef로 읽는다(information_schema 안 씀).
-- expect: prerequisite recorded = 예
-- expect: new migration absent = 예
-- expect: view prefs check with upcoming_done and 4000 limit = 예
-- expect: view prefs over 4000 bytes = 0
-- expect: view prefs over 3800 bytes = 기록
-- expect: largest view prefs bytes = 기록
-- expect: RLS enabled = 예
-- expect: anon or public table privilege = 아니오
-- expect: two owner policies = 예
-- expect: profiles rows = 기록
-- expect: view prefs check definition hash = 기록
-- expect: other constraints hash = 기록
-- expect: policies hash = 기록
-- expect: owner RLS grants hash = 기록
-- expect: column grants hash = 기록
-- expect: triggers hash = 기록
-- expect: indexes hash = 기록
select 'prerequisite recorded' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261214180000' and name='profile_view_prefs_upcoming_done')=1 then '예' else '아니오' end as value
union all select 'new migration absent',case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261217190000') then '예' else '아니오' end
union all select 'view prefs check with upcoming_done and 4000 limit',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_profiles') and conname='app_profiles_view_prefs_check' and contype='c' and convalidated
  and pg_get_constraintdef(oid) ~ 'resurface' and pg_get_constraintdef(oid) ~ 'phone_folders_new' and pg_get_constraintdef(oid) ~ 'row_size' and pg_get_constraintdef(oid) ~ 'recent_folded' and pg_get_constraintdef(oid) ~ 'files_look' and pg_get_constraintdef(oid) ~ 'news_font' and pg_get_constraintdef(oid) ~ 'photo_zoom' and pg_get_constraintdef(oid) ~ 'files_two' and pg_get_constraintdef(oid) ~ 'files_panes' and pg_get_constraintdef(oid) ~ 'box_shut' and pg_get_constraintdef(oid) ~ 'files_tree' and pg_get_constraintdef(oid) ~ 'files_pins' and pg_get_constraintdef(oid) ~ 'files_last' and pg_get_constraintdef(oid) ~ 'category_roles' and pg_get_constraintdef(oid) ~ 'org_row_order' and pg_get_constraintdef(oid) ~ 'library_two' and pg_get_constraintdef(oid) ~ 'biz_week_open' and pg_get_constraintdef(oid) ~ 'note_zoom' and pg_get_constraintdef(oid) ~ 'record_backup' and pg_get_constraintdef(oid) ~ 'home_off' and pg_get_constraintdef(oid) ~ 'xxl' and pg_get_constraintdef(oid) ~ 'drive_import_folder' and pg_get_constraintdef(oid) ~ 'files_sort' and pg_get_constraintdef(oid) ~ 'note_blocks' and pg_get_constraintdef(oid) ~ 'note_list_sort' and pg_get_constraintdef(oid) ~ '"reading"' and pg_get_constraintdef(oid) ~ 'files_prev_shut' and pg_get_constraintdef(oid) ~ 'brief_sort' and pg_get_constraintdef(oid) ~ '"brief"' and pg_get_constraintdef(oid) ~ 'note_board_bg' and pg_get_constraintdef(oid) ~ 'brief_lens' and pg_get_constraintdef(oid) ~ 'share_folder' and pg_get_constraintdef(oid) ~ 'pick_tone' and pg_get_constraintdef(oid) ~ 'note_open' and pg_get_constraintdef(oid) ~ 'mocha' and pg_get_constraintdef(oid) ~ 'rec_size' and pg_get_constraintdef(oid) ~ 'burst' and pg_get_constraintdef(oid) ~ 'forget_shut' and pg_get_constraintdef(oid) !~ '"orgs"\.size\(\) < 1' and pg_get_constraintdef(oid) ~ 'forget_shut' and pg_get_constraintdef(oid) ~ 'voice_dest' and pg_get_constraintdef(oid) ~ 'voice_auto' and pg_get_constraintdef(oid) ~ 'ed_grips_off' and pg_get_constraintdef(oid) ~ 'upcoming_done' and pg_get_constraintdef(oid) ~ '<= 4000\D' and pg_get_constraintdef(oid) ~ 'split_shut' and pg_get_constraintdef(oid) ~ 'note_cols' and pg_get_constraintdef(oid) ~ '"library"')=1 then '예' else '아니오' end
union all select 'view prefs over 4000 bytes',count(*)::text from public.app_profiles where view_prefs is not null and octet_length(view_prefs::text) > 4000
union all select 'view prefs over 3800 bytes',count(*)::text from public.app_profiles where view_prefs is not null and octet_length(view_prefs::text) > 3800
union all select 'largest view prefs bytes',coalesce(max(octet_length(view_prefs::text)),0)::text from public.app_profiles
union all select 'RLS enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_profiles') and relrowsecurity) then '예' else '아니오' end
union all select 'anon or public table privilege',case when has_table_privilege('anon','public.app_profiles','select,insert,update,delete')
  or exists(select 1 from pg_class where oid=to_regclass('public.app_profiles') and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'two owner policies',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_profiles'))=2
  and exists(select 1 from pg_policies where schemaname='public' and tablename='app_profiles' and policyname='task12a_owner_all' and cmd='ALL' and roles=array['authenticated']::name[])
  and exists(select 1 from pg_policies where schemaname='public' and tablename='app_profiles' and policyname='task12a_profile_self_select' and cmd='SELECT' and roles=array['authenticated']::name[]) then '예' else '아니오' end
union all select 'view prefs check definition hash',md5(coalesce(string_agg(pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_profiles') and conname='app_profiles_view_prefs_check'
union all select 'profiles rows',count(*)::text from public.app_profiles
union all select 'other constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_profiles') and conname<>'app_profiles_view_prefs_check'
union all select 'indexes hash',md5(coalesce(string_agg(indexname||':'||indexdef,',' order by indexname),'')) from pg_indexes where schemaname='public' and tablename='app_profiles'
union all select 'owner RLS grants hash',md5(coalesce(string_agg(relowner::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,''),''),''))
  from pg_class where oid=to_regclass('public.app_profiles')
union all select 'column grants hash',md5(coalesce(string_agg(attname||':'||coalesce(attacl::text,''),',' order by attname),'')) from pg_attribute where attrelid=to_regclass('public.app_profiles') and attnum>0 and not attisdropped
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),''))
  from pg_policy where polrelid=to_regclass('public.app_profiles')
union all select 'triggers hash',md5(coalesce(string_agg(tgname||':'||tgenabled::text||':'||pg_get_triggerdef(oid),',' order by tgname),'')) from pg_trigger where tgrelid=to_regclass('public.app_profiles') and not tgisinternal;
