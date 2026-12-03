-- SELECT only. Run after apply (the workflow's dry-run does not run this file). 모든 항목은 예/아니오 — 노트 글·자료 이름은 읽어 보이지 않는다(AGENTS.md 3절).
-- 적용 뒤: 다 된 자료마다 이 이전이 만든 노트가 정확히 하나, 노트는 브리핑과 같은 작업공간·자료 요약 맨 위 폴더·AI 재료 기본값 그대로, 표지 중복 없음, 권한 경계 그대로.
-- 되돌린 뒤(기록 없음): 이 이전이 만든 채 고치지 않았고 밑줄·메모도 없는 노트가 하나도 없고(고치거나 밑줄·메모를 단 노트는 rollback이 남김) 나머지 판정은 그대로 예.
with h as (select count(*) filter (where name = 'brief_to_summary_notes') as named, count(*) as n from supabase_migrations.schema_migrations where version = '20261203140000'),
latest as (
  select distinct on (b.document_id) b.id, b.workspace_id, b.document_id
    from public.app_document_briefs b join public.app_documents d on d.id = b.document_id and d.workspace_id = b.workspace_id
   where b.status = 'done' and jsonb_typeof(b.brief) = 'object'
   order by b.document_id, b.created_at desc, b.id desc),
mig as (select n.* from public.app_notes n where n.metadata ->> 'summary_from' is not null)
select 'every done doc has exactly one migrated note' as item, case
  when h.n = 1 and h.named = 1 then case when exists (select 1 from latest l where (select count(*) from mig m where m.workspace_id = l.workspace_id and m.metadata ->> 'summary_from' = l.id::text) <> 1) then '아니오' else '예' end
  when h.n = 0 then case when exists (select 1 from mig where created_at = updated_at
    and not exists (select 1 from public.app_news_highlights x where x.source_type = 'note' and x.source_id = mig.id)
    and not exists (select 1 from public.app_note_comments x where x.note_id = mig.id)) then '아니오' else '예' end
  else '아니오' end as value from h
union all select 'no brief has two migrated notes', case when exists (select 1 from mig group by metadata ->> 'summary_from' having count(*) > 1) then '아니오' else '예' end
union all select 'migrated notes in the brief workspace', case when exists (select 1 from mig m where not exists (select 1 from public.app_document_briefs b where b.id::text = m.metadata ->> 'summary_from' and b.workspace_id = m.workspace_id)) then '아니오' else '예' end
union all select 'migrated notes point at their document', case when exists (select 1 from mig m where not exists (select 1 from public.app_document_briefs b where b.id::text = m.metadata ->> 'summary_from' and b.document_id::text = m.metadata -> 'summary' ->> 'doc')) then '아니오' else '예' end
union all select 'migrated notes in top summary folder', case when exists (select 1 from mig m where not exists (select 1 from public.app_note_folders f where f.id::text = m.metadata ->> 'folder_id' and f.workspace_id = m.workspace_id and f.parent_id is null and f.name = '자료 요약')) then '아니오' else '예' end
union all select 'migrated notes shape', case when exists (select 1 from mig m where m.kind <> 'note' or m.ai_export_allowed is not true or m.metadata -> 'markdown' is distinct from 'true'::jsonb
  or m.metadata -> 'summary' ->> 'by' is distinct from 'ai' or m.metadata -> 'summary' -> 'sig' is not null or m.title is null or m.title !~ '^자료 요약' or m.raw_text !~ '^출처: ') then '아니오' else '예' end
union all select 'RLS still enabled', case when (select count(*) from pg_class where oid in ('public.app_notes'::regclass, 'public.app_note_folders'::regclass, 'public.app_document_briefs'::regclass) and relrowsecurity) = 3 then '예' else '아니오' end
union all select 'no anon table privilege', case when not has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete') and not has_table_privilege('anon', 'public.app_note_folders', 'select,insert,update,delete')
  and not exists (select 1 from pg_class where oid in ('public.app_notes'::regclass, 'public.app_note_folders'::regclass) and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'authenticated cannot write briefs', case when not has_table_privilege('authenticated', 'public.app_document_briefs', 'insert,update,delete') then '예' else '아니오' end;
