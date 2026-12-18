-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 해시 항목은 사후 확인과 같아야 한다(기록).
-- expect: new migration absent = 예
-- expect: table present = 예
-- expect: deleted_at absent = 예
-- expect: trash hidden policy absent = 예
-- expect: file refs function absent = 예
-- expect: RLS enabled and not forced = 예
-- expect: only owner policy for authenticated = 예
-- expect: no anon or public table grant = 예
-- expect: no unknown definer function reads the table = 예
-- expect: no view reads the table = 예
-- expect: find function original shape = 예
-- expect: other policies hash = 기록
-- expect: other columns hash = 기록
-- expect: table grants hash = 기록
-- expect: other definer and reader functions hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261217150000') then '예' else '아니오' end as value
union all select 'table present',case when to_regclass('public.app_documents') is not null then '예' else '아니오' end
union all select 'deleted_at absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_documents') and attname='deleted_at' and not attisdropped) then '예' else '아니오' end
union all select 'trash hidden policy absent',case when not exists(select 1 from pg_policy where polrelid=to_regclass('public.app_documents') and polname='app_documents_trash_hidden') then '예' else '아니오' end
union all select 'file refs function absent',case when to_regprocedure('public.app_document_file_refs(uuid,text[])') is null then '예' else '아니오' end
union all select 'RLS enabled and not forced',case when exists(select 1 from pg_class where oid=to_regclass('public.app_documents') and relrowsecurity and not relforcerowsecurity) then '예' else '아니오' end
union all select 'only owner policy for authenticated',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_documents'))=1 and (select count(*) from pg_policy where polrelid=to_regclass('public.app_documents') and polname='task12a_owner_all' and polpermissive and polcmd='*' and polroles=array[(select oid from pg_roles where rolname='authenticated')])=1 then '예' else '아니오' end
union all select 'no anon or public table grant',case when not exists(select 1 from pg_class where oid=to_regclass('public.app_documents') and coalesce(relacl::text ~ '(^|[{,])(anon)?=',false)) then '예' else '아니오' end
union all select 'no unknown definer function reads the table',case when not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prosecdef and p.prosrc ~ 'app_documents([^a-z0-9_]|$)' and not ((n.nspname='private' and p.proname in ('app_account_delete_run','app_can_view_document','app_documents_receive_folder','app_enforce_workspace_links','app_is_owner_document','app_unlink_retained_project_records')) or (n.nspname='public' and p.proname in ('app_cloud_find_in','app_meeting_join_apply','app_meeting_join_undo','app_public_post','app_public_projects_snapshot','app_public_workspace_index')))) then '예' else '아니오' end
union all select 'no view reads the table',case when not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('v','m') and pg_get_viewdef(c.oid) ~ 'app_documents([^a-z0-9_]|$)') then '예' else '아니오' end
union all select 'find function original shape',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_cloud_find_in(text[],text,text,integer)') and prosecdef and proconfig=array['search_path=""'] and strpos(prosrc,'d.deleted_at')=0) then '예' else '아니오' end
union all select 'other policies hash',(select md5(coalesce(string_agg(polname||':'||polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),''),'|' order by polname),'none')) from pg_policy where polrelid=to_regclass('public.app_documents') and polname<>'app_documents_trash_hidden')
union all select 'other columns hash',(select md5(string_agg(attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull::text||':'||coalesce(attacl::text,'none'),'|' order by attnum)) from pg_attribute where attrelid=to_regclass('public.app_documents') and attnum>0 and not attisdropped and attname<>'deleted_at')
union all select 'table grants hash',(select md5(coalesce(relacl::text,'none')) from pg_class where oid=to_regclass('public.app_documents'))
union all select 'other definer and reader functions hash',(select md5(string_agg(p.oid::regprocedure::text||':'||p.prosecdef::text||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prosrc ~ 'app_documents([^a-z0-9_]|$)' and p.proname<>'app_cloud_find_in' and p.proname<>'app_document_file_refs');
