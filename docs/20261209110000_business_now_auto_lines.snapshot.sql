-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 사업 지금 상황 표의 칸·제약·색인·정책 식·트리거·표 권한과 이번 기록이 없음을 남긴다(되돌린 뒤 같은지 대조).
select 'column' as kind,a.attname as name,format_type(a.atttypid,a.atttypmod)||' notnull='||a.attnotnull||' default='||coalesce(pg_get_expr(d.adbin,d.adrelid),'')||' acl='||coalesce(a.attacl::text,'') as definition
  from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
  where a.attrelid=to_regclass('public.app_business_now') and a.attnum>0 and not a.attisdropped
union all select 'constraint',c.conname,pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid=to_regclass('public.app_business_now')
union all select 'index',i.relname,pg_get_indexdef(i.oid) from pg_index x join pg_class i on i.oid=x.indexrelid where x.indrelid=to_regclass('public.app_business_now')
union all select 'policy',p.polname,p.polcmd::text||' '||p.polpermissive::text||' '||p.polroles::text||' '||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||' | '||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')
  from pg_policy p where p.polrelid=to_regclass('public.app_business_now')
union all select 'trigger',t.tgname,t.tgenabled::text||' '||pg_get_triggerdef(t.oid) from pg_trigger t where t.tgrelid=to_regclass('public.app_business_now') and not t.tgisinternal
union all select 'table acl','public.app_business_now',coalesce(c.relacl::text,'') from pg_class c where c.oid=to_regclass('public.app_business_now')
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261209110000'
order by 1,2;
