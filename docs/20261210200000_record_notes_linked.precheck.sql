-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 노트·연결의 개수만 읽는다(행 값 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·recent migrations는 기록만.
-- expect: org record notes = 기록
-- expect: update links to organizations = 기록
-- expect: pending resyncs = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261210200000') then '예' else '아니오' end as value
union all select 'mirror and writeback recorded',case when (select count(*) from supabase_migrations.schema_migrations
  where (version='20261210100000' and name='record_notes_mirror') or (version='20261210110000' and name='record_notes_writeback'))=2 then '예' else '아니오' end
union all select 'org note function is the repository source',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_record_note_org_apply(uuid)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='bc68ea131170b6ed1439eb3a00ed62f0')=1 then '예' else '아니오' end
union all select 'save function is the repository source',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)')
  and prosecdef and proconfig=array['search_path=""'] and md5(prosrc)='4b5b7dd256ed3da3b1c3dc3fdd2db606')=1 then '예' else '아니오' end
union all select 'new functions and triggers absent',case when to_regprocedure('private.app_record_note_on_links()') is null and to_regprocedure('private.app_record_note_on_linked_note()') is null
  and not exists(select 1 from pg_trigger where tgname in ('app_record_note_links_ins','app_record_note_links_upd','app_record_note_links_del','app_record_note_linked_note')) then '예' else '아니오' end
union all select 'link and note columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_record_links') and not attisdropped
  and attname in ('id','workspace_id','note_id','organization_id','status','google_task_id','summary'))=7
  and (select count(*) from pg_attribute where attrelid=to_regclass('public.app_notes') and not attisdropped and attname in ('attachments','kind','record_kind'))=3 then '예' else '아니오' end
union all select 'notes and links RLS on, anon nothing',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_record_links')))=2
  and not has_table_privilege('anon','public.app_notes','select,insert,update,delete')
  and not has_table_privilege('anon','public.app_record_links','select,insert,update,delete') then '예' else '아니오' end
union all select 'org record notes',(select count(*)::text from public.app_notes where record_kind='org')
union all select 'update links to organizations',(select count(*)::text from public.app_record_links l join public.app_notes b on b.id=l.note_id
  where l.organization_id is not null and l.status='confirmed' and l.google_task_id is null and b.kind='basket' and b.deleted_at is null)
union all select 'pending resyncs',(select count(*)::text from public.app_record_note_pending)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
