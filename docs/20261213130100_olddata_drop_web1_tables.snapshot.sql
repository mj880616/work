-- SELECT only. 적용 전 저장(캡처). 지우기 전 두 표의 모양(열·제약·색인)·정책·권한·줄 수(숫자만). 줄 내용은 읽지 않는다.
select 'table' as kind, c.relname as name, 'rls=' || c.relrowsecurity::text || ':owner=' || pg_get_userbyid(c.relowner) || ':acl=' || coalesce(c.relacl::text, 'none') as definition
  from pg_class c where c.oid in (to_regclass('public.main_project_archive_state'), to_regclass('public.main_upcoming_events'))
union all select 'column', c.relname || '.' || a.attname, format_type(a.atttypid, a.atttypmod) || ':notnull=' || a.attnotnull::text || ':default=' || coalesce(pg_get_expr(ad.adbin, ad.adrelid), 'none')
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
  where c.oid in (to_regclass('public.main_project_archive_state'), to_regclass('public.main_upcoming_events'))
union all select 'constraint', c.relname || '.' || k.conname, pg_get_constraintdef(k.oid)
  from pg_constraint k join pg_class c on c.oid = k.conrelid where k.conrelid in (to_regclass('public.main_project_archive_state'), to_regclass('public.main_upcoming_events'))
union all select 'index', c.relname || '.' || i.indexname, i.indexdef
  from pg_indexes i join pg_class c on c.relname = i.tablename and c.relnamespace = 'public'::regnamespace
  where i.schemaname = 'public' and i.tablename in ('main_project_archive_state', 'main_upcoming_events')
union all select 'policy', c.relname || '.' || p.polname, p.polcmd::text || ':permissive=' || p.polpermissive::text || ':roles=' || p.polroles::text
  from pg_policy p join pg_class c on c.oid = p.polrelid where p.polrelid in (to_regclass('public.main_project_archive_state'), to_regclass('public.main_upcoming_events'))
union all select 'rows', t.t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t.t), false, true, '')))[1]::text
  from (values ('main_project_archive_state'), ('main_upcoming_events')) as t(t) where to_regclass('public.' || t.t) is not null
union all select 'backup table', c.relname, 'present' from pg_class c where c.relnamespace = to_regnamespace('ops_backup') and c.relname like '20261213130100\_%'
union all select 'history', version, name from supabase_migrations.schema_migrations where version = '20261213130100'
order by 1, 2;
