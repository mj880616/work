-- SELECT only. Works after apply (record + check with the 16000 limit) and after rollback/dry-run (no record + upcoming_done check with the 4000 limit).
-- The hash/count items must equal the precheck values of the same name (no grant, policy, trigger or index change; no row added or removed).
with history as (
  select count(*) as n,count(*) filter(where name='profile_view_prefs_size_limit') as named from supabase_migrations.schema_migrations where version='20261217190000'
), checks as (
  select count(*) filter(where c.convalidated) as valid,count(*) as n,
    count(*) filter(where pg_get_constraintdef(c.oid) ~ '<= 16000\D') as with_hint,
    count(*) filter(where pg_get_constraintdef(c.oid) ~ '<= 4000\D') as with_old,
    count(*) filter(where pg_get_constraintdef(c.oid) ~ 'upcoming_done' and pg_get_constraintdef(c.oid) ~ 'ed_grips_off' and pg_get_constraintdef(c.oid) ~ 'voice_dest' and pg_get_constraintdef(c.oid) ~ 'voice_auto' and pg_get_constraintdef(c.oid) ~ 'resurface' and pg_get_constraintdef(c.oid) ~ 'phone_folders_new' and pg_get_constraintdef(c.oid) ~ 'forget_shut' and pg_get_constraintdef(c.oid) !~ '"orgs"\.size\(\) < 1' and pg_get_constraintdef(c.oid) ~ 'rec_size' and pg_get_constraintdef(c.oid) ~ 'mocha' and pg_get_constraintdef(c.oid) ~ 'note_open' and pg_get_constraintdef(c.oid) ~ 'pick_tone' and pg_get_constraintdef(c.oid) ~ 'share_folder' and pg_get_constraintdef(c.oid) ~ 'brief_lens' and pg_get_constraintdef(c.oid) ~ 'note_board_bg' and pg_get_constraintdef(c.oid) ~ 'brief_sort' and pg_get_constraintdef(c.oid) ~ '"brief"' and pg_get_constraintdef(c.oid) ~ 'files_prev_shut' and pg_get_constraintdef(c.oid) ~ '"reading"' and pg_get_constraintdef(c.oid) ~ 'note_cols' and pg_get_constraintdef(c.oid) ~ 'note_list_sort' and pg_get_constraintdef(c.oid) ~ 'row_size' and pg_get_constraintdef(c.oid) ~ 'note_blocks' and pg_get_constraintdef(c.oid) ~ 'files_sort' and pg_get_constraintdef(c.oid) ~ 'drive_import_folder' and pg_get_constraintdef(c.oid) ~ 'xxl' and pg_get_constraintdef(c.oid) ~ 'home_off' and pg_get_constraintdef(c.oid) ~ 'record_backup' and pg_get_constraintdef(c.oid) ~ 'note_zoom' and pg_get_constraintdef(c.oid) ~ 'biz_week_open' and pg_get_constraintdef(c.oid) ~ 'library_two' and pg_get_constraintdef(c.oid) ~ 'org_row_order' and pg_get_constraintdef(c.oid) ~ 'category_roles' and pg_get_constraintdef(c.oid) ~ 'files_last' and pg_get_constraintdef(c.oid) ~ 'files_tree' and pg_get_constraintdef(c.oid) ~ 'files_pins' and pg_get_constraintdef(c.oid) ~ 'box_shut' and pg_get_constraintdef(c.oid) ~ 'files_panes' and pg_get_constraintdef(c.oid) ~ 'recent_folded' and pg_get_constraintdef(c.oid) ~ 'files_look' and pg_get_constraintdef(c.oid) ~ 'news_font' and pg_get_constraintdef(c.oid) ~ 'photo_zoom' and pg_get_constraintdef(c.oid) ~ 'files_two') as with_sort
  from pg_constraint c where c.conrelid=to_regclass('public.app_profiles') and c.conname='app_profiles_view_prefs_check'
)
select 'view prefs check and history agree' as item,case when checks.n=1 and checks.valid=1 and checks.with_sort=1 and (
  (history.n=0 and checks.with_hint=0 and checks.with_old=1) or (history.n=1 and history.named=1 and checks.with_hint=1 and checks.with_old=0)) then '예' else '아니오' end as value
  from history,checks
union all select 'RLS still enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_profiles') and relrowsecurity) then '예' else '아니오' end
union all select 'two owner policies',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_profiles'))=2 then '예' else '아니오' end
union all select 'no anon or public table privilege',case when not has_table_privilege('anon','public.app_profiles','select,insert,update,delete')
  and not exists(select 1 from pg_class where oid=to_regclass('public.app_profiles') and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'profiles rows',count(*)::text from public.app_profiles
union all select 'other constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_profiles') and conname<>'app_profiles_view_prefs_check'
union all select 'indexes hash',md5(coalesce(string_agg(indexname||':'||indexdef,',' order by indexname),'')) from pg_indexes where schemaname='public' and tablename='app_profiles'
union all select 'owner RLS grants hash',md5(coalesce(string_agg(relowner::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,''),''),''))
  from pg_class where oid=to_regclass('public.app_profiles')
union all select 'column grants hash',md5(coalesce(string_agg(attname||':'||coalesce(attacl::text,''),',' order by attname),'')) from pg_attribute where attrelid=to_regclass('public.app_profiles') and attnum>0 and not attisdropped
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),''))
  from pg_policy where polrelid=to_regclass('public.app_profiles')
union all select 'triggers hash',md5(coalesce(string_agg(tgname||':'||tgenabled::text||':'||pg_get_triggerdef(oid),',' order by tgname),'')) from pg_trigger where tgrelid=to_regclass('public.app_profiles') and not tgisinternal;
