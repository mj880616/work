-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 찾기 함수(정의 해시·옵션·권한), 찾는 말 표의 칸·색인 이름, 이번·이전 기록을 남긴다(되돌린 뒤 같은지 대조).
select 'find function' as kind,p.oid::regprocedure::text as name,p.prosecdef::text||':'||p.provolatile::text||':'||coalesce(p.proconfig::text,'none')||':'||coalesce(p.proacl::text,'none')||':'||md5(p.prosrc) as definition
  from pg_proc p where p.proname='app_photo_find' and p.pronamespace='public'::regnamespace
union all select 'words column',a.attname::text,format_type(a.atttypid,a.atttypmod)||':'||a.attgenerated::text||':'||coalesce(a.attacl::text,'none')
  from pg_attribute a where a.attrelid=to_regclass('public.app_photo_words') and a.attnum>0 and not a.attisdropped
union all select 'words index',c.relname::text,i.indisunique::text||':'||i.indnatts::text
  from pg_index i join pg_class c on c.oid=i.indexrelid where i.indrelid=to_regclass('public.app_photo_words')
union all select 'history',version,name from supabase_migrations.schema_migrations where version in('20261130150000','20261130150100','20261208230000')
order by 1,2;
