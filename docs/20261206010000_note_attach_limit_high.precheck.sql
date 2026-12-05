-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 노트 칸 크기의 참/거짓만 읽는다(행 값 없음).
-- 적용 전 기대: 모두 예. 운영의 첨부 검사 정의를 직접 판정한다(저장소 이력만으로 확정하지 않음).
-- expect: attachments check definition = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261206010000') then '예' else '아니오' end as value
union all select 'photo ocr migration recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261013034836' and name='basket_photo_ocr_db') then '예' else '아니오' end
union all select 'exactly one attachments check, validated',case when (select count(*) from pg_constraint where connamespace='public'::regnamespace and conname='app_notes_attachments_check')=1
  and (select count(*) from pg_constraint where conrelid=to_regclass('public.app_notes') and conname='app_notes_attachments_check' and contype='c' and convalidated)=1 then '예' else '아니오' end
union all select 'attachments check still caps at 20 per note',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_notes') and conname='app_notes_attachments_check'
  and pg_get_constraintdef(oid) like '%jsonb_array_length(attachments) <= 20)%' and pg_get_constraintdef(oid) like '%{19,ocr,text}%'
  and pg_get_constraintdef(oid) not like '%{20,ocr,text}%' and pg_get_constraintdef(oid) not like '%<= 1000)%' and pg_get_constraintdef(oid) not like '%16777216%')=1 then '예' else '아니오' end
union all select 'no note near the new size cap',case when to_regclass('public.app_notes') is not null and not exists(select 1 from public.app_notes where octet_length(attachments::text)>16777216 or jsonb_array_length(attachments)>1000) then '예' else '아니오' end
union all select 'notes policy owner plus RLS on',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_notes') and polname='notes_owner_all' and polpermissive)=1
  and (select relrowsecurity and not relforcerowsecurity from pg_class where oid=to_regclass('public.app_notes')) then '예' else '아니오' end
union all select 'anon has no notes privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete') then '예' else '아니오' end
union all select 'attachments check definition',(select md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid=to_regclass('public.app_notes') and conname='app_notes_attachments_check')
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
