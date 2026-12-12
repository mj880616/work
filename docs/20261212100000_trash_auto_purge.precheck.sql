-- SELECT only. dry-run/apply 전에(승인형 DB workflow 또는 SQL Editor 폰 경로 C) 실행한다. pg_catalog·cron 예약 표(이름·시각·명령 해시만)·migration 기록만 읽는다
-- (앱 표 줄·행 수·이름·본문 없음). 적용 전 기대: 예/아니오 항목은 모두 예. 해시 항목은 사후 확인과 같은 값이어야 한다(기록).
-- 휴지통 줄 수(30일 지난 것 등)는 날짜가 흐르면 바뀌어 dry-run 뒤 같은 값 비교를 흔들 수 있어 넣지 않는다.
-- expect: new migration absent = 예
-- expect: org record trash applied = 예
-- expect: project record trash applied = 예
-- expect: auto purge function absent = 예
-- expect: pg_cron ready = 예
-- expect: cron timezone UTC = 예
-- expect: auto purge job absent = 예
-- expect: trash columns present = 예
-- expect: trash triggers match repository = 예
-- expect: library folder lift matches repository = 예
-- expect: postgres owns or bypasses RLS on twelve = 예
-- expect: cron jobs = 기록
-- expect: other cron jobs hash = 기록
-- expect: delete triggers hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212100000') then '예' else '아니오' end as value
union all select 'org record trash applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261208200000' and name='org_record_trash_db')=1 then '예' else '아니오' end
union all select 'project record trash applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261212003000' and name='project_record_trash_db')=1 then '예' else '아니오' end
union all select 'auto purge function absent',case when to_regprocedure('private.app_trash_auto_purge()') is null then '예' else '아니오' end
union all select 'pg_cron ready',case when to_regprocedure('cron.schedule(text,text,text)') is not null and to_regprocedure('cron.unschedule(text)') is not null and to_regclass('cron.job') is not null then '예' else '아니오' end
union all select 'cron timezone UTC',case when coalesce(current_setting('cron.timezone',true),'') in ('GMT','UTC','Etc/UTC') then '예' else '아니오' end
union all select 'auto purge job absent',case when not exists(select 1 from cron.job where jobname='web2_trash_auto_purge') then '예' else '아니오' end
union all select 'trash columns present',case when (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_spaces'),to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_share_pages'),to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline'),to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')) and attname='deleted_at' and atttypid='timestamptz'::regtype and not attisdropped)=12
  and (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_spaces'),to_regclass('public.app_library_folders')) and attname='deleted_root_id' and atttypid='uuid'::regtype and not attisdropped)=2
  and (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_spaces'),to_regclass('public.app_library_folders')) and attname in ('parent_id','workspace_id') and atttypid='uuid'::regtype and not attisdropped)=4
  and (select count(*) from pg_attribute where attrelid=to_regclass('public.app_share_page_media') and attname='page_id' and not attisdropped)=1 then '예' else '아니오' end
union all select 'trash triggers match repository',case when (select count(*) from pg_trigger t join pg_proc p on p.oid=t.tgfoid
  where t.tgenabled='O' and (t.tgtype::integer & 11)=11 and p.prosecdef and p.proconfig=array['search_path=""']
  and ((t.tgrelid=to_regclass('public.app_spaces') and t.tgname='app_spaces_a_trash_before_delete' and p.oid=to_regprocedure('private.app_trash_space_before_delete()') and md5(p.prosrc)='d2daa1ee70e63eebced078b04081d220')
    or (t.tgrelid=to_regclass('public.app_suborganizations') and t.tgname='app_suborganizations_a_trash_before_delete' and p.oid=to_regprocedure('private.app_trash_org_before_delete()') and md5(p.prosrc)='71323189e2b93a11c30598a34f1988b8')
    or (t.tgrelid=to_regclass('public.app_meetings') and t.tgname='app_meetings_a_trash_before_delete' and p.oid=to_regprocedure('private.app_trash_report_before_delete()') and md5(p.prosrc)='4635231874e06957fb17c543f576c2a9')
    or (t.tgrelid=to_regclass('public.app_library_folders') and t.tgname='app_library_folders_a_trash_before_delete' and p.oid=to_regprocedure('private.app_trash_library_folder_before_delete()') and md5(p.prosrc)='286573f7efa657275d0160a6cfec7b3f')
    or (t.tgrelid=to_regclass('public.app_notes') and t.tgname='app_notes_a_trash_before_delete' and p.oid=to_regprocedure('private.app_trash_note_before_delete()') and md5(p.prosrc)='07f8d3e314a94de60c3119392fe737c8')
    or (t.tgrelid=to_regclass('public.app_share_pages') and t.tgname='app_share_pages_a_trash_before_delete' and p.oid=to_regprocedure('private.app_trash_share_page_before_delete()') and md5(p.prosrc)='61aada1515ae4d6d9c31f425cda0d0e9')
    or (t.tgrelid in (to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline'),to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
        and t.tgname in ('app_suborganization_updates_a_trash_before_delete','app_suborganization_status_items_a_trash_before_delete','app_suborganization_timeline_a_trash_before_delete')
        and p.oid=to_regprocedure('private.app_trash_org_record_before_delete()') and md5(p.prosrc)='39a8345c6faed068cbff08405d0f5258')
    or (t.tgrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
        and t.tgname in ('app_business_records_a_trash_before_delete','app_project_progress_updates_a_trash_before_delete','app_project_workstreams_a_trash_before_delete')
        and p.oid=to_regprocedure('private.app_trash_project_record_before_delete()') and md5(p.prosrc)='5410f86e7bcd17c001383515072c826a')))=12 then '예' else '아니오' end
union all select 'library folder lift matches repository',case when (select count(*) from pg_trigger t join pg_proc p on p.oid=t.tgfoid where t.tgrelid=to_regclass('public.app_library_folders') and t.tgname='app_library_folders_lift_on_delete' and t.tgenabled='O' and p.oid=to_regprocedure('private.app_library_folder_lift()') and md5(p.prosrc)='7f19d33fb581fe5dec4483c38ce14ec2')=1 then '예' else '아니오' end
union all select 'postgres owns or bypasses RLS on twelve',case when (select count(*) from pg_class c join pg_roles r on r.rolname='postgres' and (r.rolbypassrls or r.oid=c.relowner) where c.oid in (to_regclass('public.app_spaces'),to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_share_pages'),to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline'),to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')))=12 then '예' else '아니오' end
union all select 'cron jobs',(select count(*) from cron.job)::text
union all select 'other cron jobs hash',coalesce((select md5(string_agg(jobid::text||':'||jobname||':'||schedule||':'||active::text||':'||md5(command),',' order by jobid)) from cron.job where jobname is distinct from 'web2_trash_auto_purge'),'none')
union all select 'delete triggers hash',(select md5(string_agg(tgrelid::regclass::text||'.'||tgname||':'||tgenabled::text||':'||tgfoid::regprocedure::text,'|' order by tgrelid::regclass::text,tgname)) from pg_trigger where tgrelid in (to_regclass('public.app_spaces'),to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings'),to_regclass('public.app_library_folders'),to_regclass('public.app_notes'),to_regclass('public.app_share_pages'),to_regclass('public.app_suborganization_updates'),to_regclass('public.app_suborganization_status_items'),to_regclass('public.app_suborganization_timeline'),to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')) and not tgisinternal and (tgtype::integer & 8)<>0);
