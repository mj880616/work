-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 사업 기록 세 표의 칸·정책·트리거·권한과, 세 표를 읽는 함수의 정의 해시를 기록한다(되돌린 뒤 같은지 대조).
select 'column' as kind,c.relname||'.'||a.attname as name,format_type(a.atttypid,a.atttypmod)||':required='||a.attnotnull::text||':default='||a.atthasdef::text||':acl='||coalesce(a.attacl::text,'none') as definition
  from pg_attribute a join pg_class c on c.oid=a.attrelid
 where a.attrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')) and a.attnum>0 and not a.attisdropped
union all select 'policy',polrelid::regclass::text||'.'||polname,polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'')
  from pg_policy where polrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text||':'||tgtype::text||':'||tgfoid::regprocedure::text
  from pg_trigger where tgrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')) and not tgisinternal
union all select 'owner RLS grants',relname,relowner::regrole::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none')
  from pg_class where oid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
union all select 'function',p.oid::regprocedure::text,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc)
  from pg_proc p where p.oid in (to_regprocedure('private.app_business_records_guard()'),to_regprocedure('private.app_report_line_marks_guard()'),to_regprocedure('public.app_mcp_business_reports(date,date,text)'),to_regprocedure('public.app_mcp_write(text,jsonb)'),to_regprocedure('public.app_mcp_write_undo(uuid)'),to_regprocedure('private.app_record_overlap_guard()'),to_regprocedure('public.app_mcp_project_status(text)'),to_regprocedure('public.app_search_records(text,text[],integer,integer,text)'),to_regprocedure('private.app_workstream_in_context(uuid,uuid,uuid)'),to_regprocedure('private.app_unlink_retained_project_records()'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261208100000','20261208200000','20261210300000')
order by 1,2,3;
