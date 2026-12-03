begin;
-- SUMMARY-자료요약노트 ②(사용자 결정 2026-12-03 16:25 "한번에" / "AI가 만든 요약도 노트처럼 기본으로 AI 재료"): 옛 브리핑을 '자료 요약' 노트로 한 번에 옮긴다. 설계 docs/design/summary-as-note.md 4절.
-- 하는 일(행만 더한다 — 표·칸·권한·정책·함수·트리거는 하나도 안 바꾼다):
--  1) 자료마다 가장 최근에 '다 된'(status=done, 결과 있음) 브리핑 한 건을 노트(app_notes, kind=note) 한 개로 더한다.
--     손으로 고친 글(edited)이 있으면 그것을, 없으면 AI 글(brief)을 보인다 — 화면의 briefView와 같은 규칙(v3 그대로, 옛 v1·v2는 같은 모양으로 옮겨 읽음).
--     본문 = 지금 [노트로 보관]이 만드는 마크다운(app/brief-room-model.mjs archiveNote)과 같은 모양: 출처 줄 · ## 요지 · ## 소제목별 줄('- 글 (우리 관련) · N쪽') · ## 원문 인용('> “글”' + '— 발언자 · N쪽 · 소제목').
--     (파일 종류 꼬리표는 쓰지 않는다 — 원문은 노트 위 '원문' 줄이 잇는다. 자료 밑줄은 옮기지 않고 그대로 둔다: 밑줄은 자료 id에 붙어 있어 옛 표 그대로 읽힌다.)
--  2) 그 작업공간에 맨 위 '자료 요약' 폴더가 없으면 하나 더한다(있으면 그것을 쓴다 — 이름이 같은 맨 위 폴더 중 순서·만든 날이 앞선 것, 앱의 findSummaryFolder와 같은 규칙).
--  3) 노트 표시: metadata = {markdown:true, folder_id, folder:'자료 요약', summary:{doc: 자료 id, by:'ai', name: 자료 이름 사본(120자까지)}, summary_from: 브리핑 id}.
--     sig는 비운다(옮긴 글이라 '고친 글'로 취급 → 다시 만들기가 덮어쓰지 못한다). summary_from은 이 이전이 만든 노트의 표지다: 같은 브리핑으로 노트가 둘 생기지 않게(멱등)·되돌릴 때 찾는 데 쓴다.
--     ai_export_allowed는 노트 기본값(true) 그대로 — AI가 만든 요약도 노트처럼 AI 재료로 쓴다(사용자 결정). 새 권한·새 길 없음.
--     날짜(occurred_at·created_at·updated_at)는 브리핑이 끝난 때 — 노트 목록에서 브리핑 날짜대로 보인다.
-- 옛 브리핑 행(app_document_briefs)·자료·밑줄은 읽지도 바꾸지도 지우지도 않는다(읽기만 하며 새 노트의 글로 복사). 진행 중·실패한 행은 옮기지 않는다.
-- 노트 글(raw_text)은 10만 자 안으로 자른다. 제목은 '자료 요약 · 자료 이름'(한 줄, 200자 안). 글은 마크다운 글자로만 만든다(링크·그림·HTML을 새로 만들지 않음 — 옛 글 속 글자를 그대로 옮길 뿐).
-- 적용 전 확인에 맞지 않으면 아무것도 바꾸지 않고 멈춘다. 작업공간마다 내용은 열어 보지 않는다(AGENTS.md 3절) — 사전·사후 확인은 개수와 예/아니오만.
-- 되돌리기: 짝 rollback(SQL Editor 전용) — summary_from 표지가 있고 이전 뒤 고치지 않은(만든 날 = 고친 날) 노트만 지운다. '자료 요약' 폴더는 비어 있어도 남긴다.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"(확장 규칙: 행 넣기)으로만 한다. 이 브랜치는 적용 직전 정지.
-- 짝: docs/20261203140000_brief_to_summary_notes.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table public.app_notes in share row exclusive mode;
lock table public.app_note_folders in share row exclusive mode;
lock table public.app_document_briefs in share mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261203140000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261113220000' and name = 'document_briefs') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261125143000' and name = 'document_brief_edit') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261028170000' and name = 'note_folders') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261017052234') <> 1
     or to_regclass('public.app_documents') is null
     -- 읽는 칸·넣는 칸이 모두 있다.
     or (select count(*) from pg_attribute where attrelid = 'public.app_document_briefs'::regclass and not attisdropped
         and attname in ('id', 'workspace_id', 'document_id', 'status', 'brief', 'edited', 'page_count', 'created_at', 'updated_at', 'finished_at')) <> 10
     or (select count(*) from pg_attribute where attrelid = 'public.app_notes'::regclass and not attisdropped
         and attname in ('id', 'workspace_id', 'kind', 'title', 'raw_text', 'metadata', 'ai_export_allowed', 'occurred_at', 'created_at', 'updated_at', 'deleted_at')) <> 11
     or (select count(*) from pg_attribute where attrelid = 'public.app_note_folders'::regclass and not attisdropped
         and attname in ('id', 'workspace_id', 'parent_id', 'name', 'sort_order')) <> 5
     -- 권한 경계는 그대로: 두 표 모두 RLS 켜짐·anon 권한 없음.
     or exists (select 1 from pg_class where oid in ('public.app_notes'::regclass, 'public.app_note_folders'::regclass, 'public.app_document_briefs'::regclass) and not relrowsecurity)
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_note_folders', 'select,insert,update,delete')
     -- 이미 이 이전이 만든 노트가 있으면 멈춘다(두 번 돌리지 않는다).
     or exists (select 1 from public.app_notes where metadata ->> 'summary_from' is not null)
     -- 규모 확인: 한 번에 옮길 자료가 5000개보다 많으면 사람이 먼저 본다.
     or (select count(distinct document_id) from public.app_document_briefs where status = 'done' and jsonb_typeof(brief) = 'object') > 5000 then
    raise exception 'BRIEF_TO_SUMMARY_NOTES_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 작업공간마다 맨 위 '자료 요약' 폴더(없을 때만). 새 폴더는 맨 위 폴더들 앞에 선다(앱 summaryFolderOrder와 같은 규칙).
insert into public.app_note_folders (workspace_id, name, sort_order)
select w.workspace_id, '자료 요약',
       coalesce((select min(f.sort_order) from public.app_note_folders f where f.workspace_id = w.workspace_id and f.parent_id is null), 1) - 1
  from (select distinct b.workspace_id
          from public.app_document_briefs b
          join public.app_documents d on d.id = b.document_id and d.workspace_id = b.workspace_id
         where b.status = 'done' and jsonb_typeof(b.brief) = 'object') w
 where not exists (select 1 from public.app_note_folders f
                    where f.workspace_id = w.workspace_id and f.parent_id is null and f.name = '자료 요약');

-- 2) 자료마다 가장 최근에 다 된 브리핑 한 건 → 노트 한 개.
insert into public.app_notes (workspace_id, kind, title, raw_text, metadata, occurred_at, created_at, updated_at)
with latest as (
  select distinct on (b.document_id)
         b.id, b.workspace_id, b.document_id, b.page_count,
         case when jsonb_typeof(b.edited) = 'object' then b.edited else b.brief end as v,
         coalesce(b.finished_at, b.updated_at) as at,
         btrim(regexp_replace(coalesce(nullif(btrim(d.title), ''), nullif(btrim(d.file_name), ''), '이름 없는 자료'), '[[:space:][:cntrl:]]+', ' ', 'g')) as nm
    from public.app_document_briefs b
    join public.app_documents d on d.id = b.document_id and d.workspace_id = b.workspace_id
   where b.status = 'done' and jsonb_typeof(b.brief) = 'object'
   order by b.document_id, b.created_at desc, b.id desc),
todo as (
  select l.*, case when l.v -> 'v' = '3'::jsonb then l.v -> 'gist' when l.v -> 'v' = '2'::jsonb then l.v -> 'glance' end as gsrc
    from latest l
   where not exists (select 1 from public.app_notes n where n.workspace_id = l.workspace_id and n.metadata ->> 'summary_from' = l.id::text)),
-- 요지: 문자열 줄 앞 3개(공백만인 줄 뺌). 하나도 없으면 옛 lead 한 줄.
gist_all as (
  select t.id, e.ord, btrim(e.val #>> '{}', E' \t\r\n') as txt
    from todo t
    cross join lateral jsonb_array_elements(case when jsonb_typeof(t.gsrc) = 'array' then t.gsrc else '[]'::jsonb end) with ordinality as e(val, ord)
   where jsonb_typeof(e.val) = 'string' and btrim(e.val #>> '{}', E' \t\r\n') <> ''),
gist3 as (select id, ord, txt from (select g.*, row_number() over (partition by id order by ord) as rn from gist_all g) x where rn <= 3),
gist_rows as (
  select id, ord, txt from gist3
  union all
  select t.id, 1, btrim(t.v ->> 'lead', E' \t\r\n') from todo t
   where jsonb_typeof(t.v -> 'lead') = 'string' and btrim(t.v ->> 'lead', E' \t\r\n') <> ''
     and not exists (select 1 from gist3 g where g.id = t.id)),
gist_md as (
  select id, '## 요지' || E'\n\n' || string_agg(txt, E'\n\n' order by ord) as md from gist_rows group by id),
-- 소제목별 줄. v3 = sections[].items[], v2 = todos·orgs·counters, v1 = touches·todos·conflicts(옛 칸 이름을 소제목으로, briefView LEGACY_TITLES와 같은 글자).
item_rows as (
  select t.id, s.ord as sord, case when jsonb_typeof(s.val -> 'title') = 'string' then btrim(s.val ->> 'title', E' \t\r\n') else '' end as title,
         i.ord as iord,
         btrim(i.val ->> 'text', E' \t\r\n')
           || case when i.val -> 'ours' = 'true'::jsonb then ' (우리 관련)' else '' end
           || case when jsonb_typeof(i.val -> 'page') = 'number' and (i.val ->> 'page') ~ '^[1-9][0-9]{0,8}$' then ' · ' || (i.val ->> 'page') || '쪽' else '' end as line
    from todo t
    cross join lateral jsonb_array_elements(case when t.v -> 'v' = '3'::jsonb and jsonb_typeof(t.v -> 'sections') = 'array' then t.v -> 'sections' else '[]'::jsonb end) with ordinality as s(val, ord)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(s.val -> 'items') = 'array' then s.val -> 'items' else '[]'::jsonb end) with ordinality as i(val, ord)
   where jsonb_typeof(s.val) = 'object' and jsonb_typeof(i.val) = 'object'
     and jsonb_typeof(i.val -> 'text') = 'string' and btrim(i.val ->> 'text', E' \t\r\n') <> ''
  union all
  -- v2: 할 일(기한 · 글) / 조직(이름 · 글) / 반박(주장 → 답)
  select t.id, k.sord, k.title, e.ord,
         case k.kind
           when 'todos' then case when jsonb_typeof(e.val -> 'due') = 'string' and btrim(e.val ->> 'due', E' \t\r\n') <> '' then btrim(e.val ->> 'due', E' \t\r\n') || ' · ' else '' end || btrim(e.val ->> 'text', E' \t\r\n')
           when 'orgs' then case when jsonb_typeof(e.val -> 'name') = 'string' and btrim(e.val ->> 'name', E' \t\r\n') <> '' then btrim(e.val ->> 'name', E' \t\r\n') || ' · ' else '' end || btrim(e.val ->> 'text', E' \t\r\n')
           else btrim(e.val ->> 'claim', E' \t\r\n') || case when jsonb_typeof(e.val -> 'reply') = 'string' and btrim(e.val ->> 'reply', E' \t\r\n') <> '' then ' → ' || btrim(e.val ->> 'reply', E' \t\r\n') else '' end
         end
    from todo t
    cross join (values (1, 'todos', '할 일·기한·숫자'), (2, 'orgs', '닿는 것'), (3, 'counters', '부딪히는 대목')) as k(sord, kind, title)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(t.v -> k.kind) = 'array' then t.v -> k.kind else '[]'::jsonb end) with ordinality as e(val, ord)
   where t.v -> 'v' = '2'::jsonb and jsonb_typeof(e.val) = 'object'
     and jsonb_typeof(e.val -> case when k.kind = 'counters' then 'claim' else 'text' end) = 'string'
     and btrim(e.val ->> case when k.kind = 'counters' then 'claim' else 'text' end, E' \t\r\n') <> ''
  union all
  -- v1: 글 줄 칸 세 개
  select t.id, k.sord, k.title, e.ord, btrim(e.val #>> '{}', E' \t\r\n')
    from todo t
    cross join (values (1, 'touches', '닿는 것'), (2, 'todos', '할 일·기한·숫자'), (3, 'conflicts', '부딪히는 대목')) as k(sord, kind, title)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(t.v -> k.kind) = 'array' then t.v -> k.kind else '[]'::jsonb end) with ordinality as e(val, ord)
   where t.v -> 'v' is distinct from '3'::jsonb and t.v -> 'v' is distinct from '2'::jsonb
     and jsonb_typeof(e.val) = 'string' and btrim(e.val #>> '{}', E' \t\r\n') <> ''),
sec_md as (
  select id, sord, case when max(title) <> '' then '## ' || max(title) || E'\n\n' else '' end || string_agg('- ' || line, E'\n' order by iord) as md
    from item_rows group by id, sord),
secs_md as (select id, string_agg(md, E'\n\n' order by sord) as md from sec_md group by id),
-- 원문 인용(모든 판 공통): 글이 비지 않은 것.
quote_md as (
  select t.id, '## 원문 인용' || E'\n\n' || string_agg(
           '> ' || replace(btrim('“' || (q.val ->> 'text') || '”', E' \t\r\n'), E'\n', E'\n> ')
           || case when tail.s <> '' then E'\n\n— ' || tail.s else '' end,
           E'\n\n' order by q.ord) as md
    from todo t
    cross join lateral jsonb_array_elements(case when jsonb_typeof(t.v -> 'quotes') = 'array' then t.v -> 'quotes' else '[]'::jsonb end) with ordinality as q(val, ord)
    cross join lateral (select concat_ws(' · ',
        nullif(case when jsonb_typeof(q.val -> 'speaker') = 'string' then btrim(q.val ->> 'speaker', E' \t\r\n') else '' end, ''),
        case when jsonb_typeof(q.val -> 'page') = 'number' and (q.val ->> 'page') ~ '^[1-9][0-9]{0,8}$' then (q.val ->> 'page') || '쪽' end,
        nullif(case when jsonb_typeof(q.val -> 'heading') = 'string' then btrim(q.val ->> 'heading', E' \t\r\n') else '' end, '')) as s) tail
   where jsonb_typeof(q.val) = 'object' and jsonb_typeof(q.val -> 'text') = 'string' and (q.val ->> 'text') <> ''
   group by t.id)
select t.workspace_id, 'note',
       left('자료 요약 · ' || t.nm, 200),
       left(concat_ws(E'\n\n',
         '출처: ' || concat_ws(' · ', '자료 요약', to_char(t.at at time zone 'Asia/Seoul', 'YYYY-MM-DD'), t.nm)
           || case when t.page_count is not null and t.page_count > 0 then ' (' || t.page_count || '쪽)' else '' end,
         g.md, s.md, q.md), 100000),
       jsonb_build_object('markdown', true,
         'folder_id', (select f.id from public.app_note_folders f
                        where f.workspace_id = t.workspace_id and f.parent_id is null and f.name = '자료 요약'
                        order by f.sort_order, f.created_at, f.id limit 1),
         'folder', '자료 요약',
         'summary', jsonb_build_object('doc', t.document_id, 'by', 'ai', 'name', left(t.nm, 120)),
         'summary_from', t.id),
       t.at, t.at, t.at
  from todo t
  left join gist_md g on g.id = t.id
  left join secs_md s on s.id = t.id
  left join quote_md q on q.id = t.id;

-- 사후 확인: 다 된 자료마다 이 이전이 만든 노트가 정확히 하나, 작업공간은 브리핑과 같고, 노트 모양이 맞고, 폴더가 작업공간마다 하나뿐. 하나라도 틀리면 전체 취소.
do $$
begin
  if exists (select 1 from (select distinct on (b.document_id) b.id, b.workspace_id
                              from public.app_document_briefs b join public.app_documents d on d.id = b.document_id and d.workspace_id = b.workspace_id
                             where b.status = 'done' and jsonb_typeof(b.brief) = 'object'
                             order by b.document_id, b.created_at desc, b.id desc) l
              where (select count(*) from public.app_notes n where n.workspace_id = l.workspace_id and n.metadata ->> 'summary_from' = l.id::text) <> 1)
     or exists (select 1 from public.app_notes n
                 where n.metadata ->> 'summary_from' is not null
                   and (n.kind <> 'note' or n.ai_export_allowed is not true or n.deleted_at is not null
                        or not exists (select 1 from public.app_document_briefs b where b.id::text = n.metadata ->> 'summary_from' and b.workspace_id = n.workspace_id)
                        or not exists (select 1 from public.app_note_folders f where f.id::text = n.metadata ->> 'folder_id' and f.workspace_id = n.workspace_id and f.parent_id is null and f.name = '자료 요약'))) then
    raise exception 'BRIEF_TO_SUMMARY_NOTES_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261203140000', 'brief_to_summary_notes', array['SUMMARY-자료요약노트 2: 다 된 옛 브리핑(자료마다 가장 최근 1건)을 자료 요약 노트로 한 번에 더함(app_notes insert, 맨 위 자료 요약 폴더 없으면 더함). 표·권한·정책·함수·트리거 변경 없음, 옛 브리핑 행은 그대로']);
commit;
