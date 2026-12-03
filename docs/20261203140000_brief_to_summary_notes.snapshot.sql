-- SELECT only. Save before apply. System catalogs and the migration history only (no note, folder, document or brief row values). 공개 artifact에 남아도 되는 구조 정보만.
-- 이 이전은 구조(칸·검사·정책·권한·트리거)를 바꾸지 않는다: 적용 뒤 같은 snapshot을 다시 떠서 history 한 줄만 늘었는지 대조한다.
select 'column' as kind, c.relname || '.' || a.attname as name,
       format_type(a.atttypid, a.atttypmod) || ':required=' || a.attnotnull::text || ':default=' || coalesce(pg_get_expr(d.adbin, d.adrelid), 'none') || ':acl=' || coalesce(a.attacl::text, 'none') as definition
  from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
 where a.attrelid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'), to_regclass('public.app_document_briefs')) and a.attnum > 0 and not a.attisdropped
union all select 'constraint', conrelid::regclass::text || '.' || conname, pg_get_constraintdef(oid)
  from pg_constraint where conrelid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'), to_regclass('public.app_document_briefs'))
union all select 'policy', polrelid::regclass::text || '.' || polname, polcmd::text || polroles::text || polpermissive::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), '')
  from pg_policy where polrelid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'), to_regclass('public.app_document_briefs'))
union all select 'trigger', tgrelid::regclass::text || '.' || tgname, tgenabled::text || ':' || pg_get_triggerdef(oid)
  from pg_trigger where tgrelid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'), to_regclass('public.app_document_briefs')) and not tgisinternal
union all select 'owner RLS grants', relname, relowner::text || ':' || relrowsecurity::text || ':' || relforcerowsecurity::text || ':' || coalesce(relacl::text, 'none')
  from pg_class where oid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'), to_regclass('public.app_document_briefs'))
union all select 'history', version, name from supabase_migrations.schema_migrations
 where version in ('20261113220000', '20261125143000', '20261028170000', '20261017052234', '20261026100000', '20261203140000')
order by 1, 2;
