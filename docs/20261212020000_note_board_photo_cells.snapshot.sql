-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
-- 글 상자 표의 칸·검사·칸 권한과 이번 기록이 없음을 남긴다(되돌린 뒤 같은지 대조).
select 'column' as kind,a.attname::text as name,format_type(a.atttypid,a.atttypmod)||coalesce(' acl='||a.attacl::text,'') as definition
  from pg_attribute a where a.attrelid=to_regclass('public.app_note_board_texts') and a.attnum>0 and not a.attisdropped
union all select 'constraint',c.conname::text,pg_get_constraintdef(c.oid)
  from pg_constraint c where c.conrelid=to_regclass('public.app_note_board_texts') and c.contype='c'
union all select 'history',version,name from supabase_migrations.schema_migrations where version='20261212020000'
order by 1,2;
