-- SELECT only. 적용 전 저장. 시스템 카탈로그(함수 모양·본문 해시·권한, 삭제 트리거), cron 예약(이름·시각·켜짐·명령 해시만), migration 기록만(앱 표 줄 없음).
select 'function' as kind,p.oid::regprocedure::text as name,p.prosecdef::text||':'||coalesce(p.proconfig::text,'none')||':'||coalesce(p.proacl::text,'none')||':'||md5(p.prosrc) as definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname in ('app_trash_auto_purge','app_trash_space_before_delete','app_trash_org_before_delete','app_trash_report_before_delete',
    'app_trash_library_folder_before_delete','app_trash_note_before_delete','app_trash_share_page_before_delete','app_trash_org_record_before_delete','app_trash_project_record_before_delete','app_library_folder_lift')
union all select 'delete trigger',t.tgrelid::regclass::text||'.'||t.tgname,t.tgenabled::text||':'||md5(pg_get_triggerdef(t.oid))
  from pg_trigger t where t.tgrelid in (to_regclass('public.app_spaces'),to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_share_pages'),to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline'),to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')) and not t.tgisinternal and (t.tgtype::integer & 8)<>0
union all select 'cron job',jobname,schedule||':active='||active::text||':cmd_md5='||md5(command)||':user='||username from cron.job
union all select 'cron timezone','cron.timezone',coalesce(current_setting('cron.timezone',true),'none')
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261208200000','20261212003000','20261212100000')
order by 1,2;
