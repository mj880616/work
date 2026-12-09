-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 노트 표의 트리거·정책·표 권한, 두 함수의 정의 해시와 이번 기록 유무를 남긴다(되돌린 뒤 같은지 대조).
select 'trigger' as kind,t.tgname as name,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) as definition from pg_trigger t where t.tgrelid=to_regclass('public.app_notes') and not t.tgisinternal
union all select 'policy',p.polname,p.polcmd::text||' '||p.polpermissive::text||' '||p.polroles::text||' '||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||' | '||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')
  from pg_policy p where p.polrelid=to_regclass('public.app_notes')
union all select 'function',p.proname,md5(p.prosrc)||' definer='||p.prosecdef||' config='||coalesce(p.proconfig::text,'')||' acl='||coalesce(p.proacl::text,'')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname in ('app_note_parent_guard','app_note_trash_cascade')
union all select 'table acl','public.app_notes',coalesce(c.relacl::text,'') from pg_class c where c.oid=to_regclass('public.app_notes')
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261209170000'
order by 1,2;
