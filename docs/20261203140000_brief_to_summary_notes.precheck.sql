-- SELECT only. Counts, yes/no only; no document name, no brief text, no note text (AGENTS.md 3절 '남의 기록 안 보기'). Run before dry-run/apply (also the dry-run before/after comparison).
-- 'docs with done brief' = 노트로 옮길 자료 수(자료마다 가장 최근에 다 된 브리핑 한 건). 'already migrated notes'는 0이어야 한다(이 이전이 만든 노트 표지 summary_from).
-- 나머지 숫자는 시험 적용(dry-run) 뒤 같은 값인지 비교하는 용도다(기록). 노트·폴더 줄 수는 사후 확인의 예/아니오 판정과 함께 CC가 사전 값 + 옮길 수로 대조한다.
-- expect: new migration absent = 예
-- expect: prerequisites recorded = 예
-- expect: tables and columns present = 예
-- expect: RLS enabled = 예
-- expect: anon table privilege = 아니오
-- expect: already migrated notes = 0
-- expect: docs with done brief = 0~5000
-- expect: workspaces with done brief = 기록
-- expect: briefs total = 기록
-- expect: briefs done = 기록
-- expect: briefs done with edited = 기록
-- expect: briefs queued or running = 기록
-- expect: briefs failed = 기록
-- expect: done briefs v3 = 기록
-- expect: done briefs v2 = 기록
-- expect: done briefs v1 or other = 기록
-- expect: workspaces with summary folder = 기록
-- expect: workspaces needing new folder = 기록
-- expect: notes total = 기록
-- expect: note folders total = 기록
select 'new migration absent' as item, case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261203140000') then '예' else '아니오' end as value
union all select 'prerequisites recorded', case when (select count(*) from supabase_migrations.schema_migrations where (version, name) in (('20261113220000', 'document_briefs'), ('20261125143000', 'document_brief_edit'), ('20261028170000', 'note_folders'))) = 3
  and (select count(*) from supabase_migrations.schema_migrations where version in ('20261017052234', '20261026100000')) = 2 then '예' else '아니오' end
union all select 'tables and columns present', case when to_regclass('public.app_documents') is not null
  and (select count(*) from pg_attribute where attrelid = 'public.app_document_briefs'::regclass and not attisdropped and attname in ('id', 'workspace_id', 'document_id', 'status', 'brief', 'edited', 'page_count', 'created_at', 'updated_at', 'finished_at')) = 10
  and (select count(*) from pg_attribute where attrelid = 'public.app_notes'::regclass and not attisdropped and attname in ('id', 'workspace_id', 'kind', 'title', 'raw_text', 'metadata', 'ai_export_allowed', 'occurred_at', 'created_at', 'updated_at', 'deleted_at')) = 11
  and (select count(*) from pg_attribute where attrelid = 'public.app_note_folders'::regclass and not attisdropped and attname in ('id', 'workspace_id', 'parent_id', 'name', 'sort_order')) = 5 then '예' else '아니오' end
union all select 'RLS enabled', case when (select count(*) from pg_class where oid in ('public.app_notes'::regclass, 'public.app_note_folders'::regclass, 'public.app_document_briefs'::regclass) and relrowsecurity) = 3 then '예' else '아니오' end
union all select 'anon table privilege', case when has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete') or has_table_privilege('anon', 'public.app_note_folders', 'select,insert,update,delete') then '예' else '아니오' end
union all select 'already migrated notes', (select count(*) from public.app_notes where metadata ->> 'summary_from' is not null)::text
union all select 'docs with done brief', (select count(distinct b.document_id) from public.app_document_briefs b join public.app_documents d on d.id = b.document_id and d.workspace_id = b.workspace_id where b.status = 'done' and jsonb_typeof(b.brief) = 'object')::text
union all select 'workspaces with done brief', (select count(distinct workspace_id) from public.app_document_briefs where status = 'done' and jsonb_typeof(brief) = 'object')::text
union all select 'briefs total', (select count(*) from public.app_document_briefs)::text
union all select 'briefs done', (select count(*) from public.app_document_briefs where status = 'done')::text
union all select 'briefs done with edited', (select count(*) from public.app_document_briefs where status = 'done' and jsonb_typeof(edited) = 'object')::text
union all select 'briefs queued or running', (select count(*) from public.app_document_briefs where status in ('queued', 'running'))::text
union all select 'briefs failed', (select count(*) from public.app_document_briefs where status = 'failed')::text
union all select 'done briefs v3', (select count(*) from public.app_document_briefs where status = 'done' and jsonb_typeof(brief) = 'object' and brief -> 'v' = '3'::jsonb)::text
union all select 'done briefs v2', (select count(*) from public.app_document_briefs where status = 'done' and jsonb_typeof(brief) = 'object' and brief -> 'v' = '2'::jsonb)::text
union all select 'done briefs v1 or other', (select count(*) from public.app_document_briefs where status = 'done' and jsonb_typeof(brief) = 'object' and brief -> 'v' is distinct from '3'::jsonb and brief -> 'v' is distinct from '2'::jsonb)::text
union all select 'workspaces with summary folder', (select count(distinct workspace_id) from public.app_note_folders where parent_id is null and name = '자료 요약')::text
union all select 'workspaces needing new folder', (select count(*) from (select distinct b.workspace_id from public.app_document_briefs b join public.app_documents d on d.id = b.document_id and d.workspace_id = b.workspace_id where b.status = 'done' and jsonb_typeof(b.brief) = 'object') w
  where not exists (select 1 from public.app_note_folders f where f.workspace_id = w.workspace_id and f.parent_id is null and f.name = '자료 요약'))::text
union all select 'notes total', (select count(*) from public.app_notes)::text
union all select 'note folders total', (select count(*) from public.app_note_folders)::text;
