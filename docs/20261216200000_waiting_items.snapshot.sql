-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다(앱 표를 읽지 않음).
-- 새 표·트리거 함수 유무와 그 표가 기대는 표(작업공간·수집 항목·운영자 기능)의 권한·정책 개수를 기록한다(되돌린 뒤 같은지 대조).
select 'table' as kind,n as name,coalesce(to_regclass(n)::text,'absent') as definition
  from unnest(array['public.app_waiting_items','public.app_feed_items','public.app_workspaces','public.app_operator_features']) n
union all select 'function',f,coalesce(to_regprocedure(f)::text,'absent')
  from unnest(array['private.app_waiting_feature_guard()','private.app_workspace_has_feature(uuid,text)','private.app_is_workspace_owner(uuid)']) f
union all select 'table ACL',c.relname::text,c.relrowsecurity::text||':'||coalesce(c.relacl::text,'none')
  from pg_class c where c.oid in (to_regclass('public.app_feed_items'),to_regclass('public.app_operator_features'))
union all select 'policy count',c.relname::text,(select count(*) from pg_policy p where p.polrelid=c.oid)::text
  from pg_class c where c.oid in (to_regclass('public.app_feed_items'),to_regclass('public.app_operator_features'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261216200000'
order by 1,2;
