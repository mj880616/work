-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 노트 표의 검사·정책·권한과 이번 기록이 없음을 남긴다(되돌린 뒤 같은지 대조). 첨부 검사 정의는 한 값이 8192자를 넘을 수 있어 길이·md5·판정 글자만 남긴다.
select 'constraint' as kind,c.conname as name,pg_get_constraintdef(c.oid) as definition from pg_constraint c where c.conrelid=to_regclass('public.app_notes') and c.conname<>'app_notes_attachments_check'
union all select 'attachments check',c.conname,'validated='||c.convalidated||' length='||length(pg_get_constraintdef(c.oid))||' md5='||md5(pg_get_constraintdef(c.oid))
  ||' cap20='||(pg_get_constraintdef(c.oid) like '%jsonb_array_length(attachments) <= 20)%')||' cap1000='||(pg_get_constraintdef(c.oid) like '%jsonb_array_length(attachments) <= 1000)%')
  ||' sizecap='||(pg_get_constraintdef(c.oid) like '%16777216%')||' ocr19='||(pg_get_constraintdef(c.oid) like '%{19,ocr,text}%')
  from pg_constraint c where c.conrelid=to_regclass('public.app_notes') and c.conname='app_notes_attachments_check'
union all select 'policy',p.polname,p.polcmd::text||' '||p.polpermissive::text||' '||p.polroles::text||' '||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||' | '||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')
  from pg_policy p where p.polrelid=to_regclass('public.app_notes')
union all select 'table acl','public.app_notes',coalesce(c.relacl::text,'') from pg_class c where c.oid=to_regclass('public.app_notes')
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261206010000'
order by 1,2;
