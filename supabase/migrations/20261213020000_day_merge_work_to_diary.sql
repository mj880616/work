begin;
-- DAY-합치기 ①-나(요청 #4273, 사용자 지시 2026-12-12 22:12 "기존에 오늘 한 일을 그 날 하루 기록에 넣어"). 설계 docs/design/day-merge.md(가안) 3절.
-- 한 번 정리: 지금까지의 '오늘 한 일'(app_notes kind='work', 하루 1행, 줄을 줄바꿈으로 이어 담음)을 그날 하루 기록(kind='diary')에 넣는다.
--   - 그날 하루 기록이 있으면 그 글 뒤에 줄들을 붙인다. 새 편집기 저장형(doc)이 있으면 줄마다 문단 하나를 doc 끝에도 붙여 글자와 서식이 어긋나지 않게 한다.
--     사진만 있던 날(글 자리 ' ')은 그 줄들이 글이 된다.
--   - 그날 하루 기록이 없으면 그 줄들로 하루 기록을 새로 만든다(AI 재료 켜짐 — ①-가 20261213010000_diary_ai_open 뒤).
--   - 옛 업무일지 행은 지우지 않고 글도 바꾸지 않는다. metadata.merged_to_diary(옮겨 간 하루 기록 id)만 남긴다.
--   - 되돌리기용으로 하루 기록 metadata.day_merge에 {work_id, lines, created, prev_raw(붙이기 전 글), doc_blocks(붙이기 전 문단 수), at}을 남긴다.
--     짝 rollback(SQL Editor 전용)이 그 뒤로 사람이 고치지 않은 하루 기록만 원래대로 돌린다.
-- 결과는 개수만 확인한다(옮긴 날 수·줄 수·새로 만든 하루 기록 수). 기록 내용은 열지 않는다(AGENTS.md 3절 '남의 기록 안 보기').
-- 순서: ①-가 적용 → 앱 PR ②(홈 '오늘 한 일'이 하루 기록에 쓰기) 배포 → 이 파일. 그래야 그사이 새로 적은 '오늘 한 일'도 함께 옮겨진다.
-- 바꾸지 않는 것: 표 모양·검사 조건·권한·정책·트리거·함수. 주인만 RLS 그대로.
-- 짝: docs/20261213020000_day_merge_work_to_diary.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table public.app_notes in share row exclusive mode;

-- 사전 조건: ①-가가 적용됐고, 아직 옮긴 흔적이 없고, 붙인 뒤 20,000자를 넘는 날이 없어야 한다. 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213020000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261213010000' and name = 'diary_ai_open') <> 1
     or exists (select 1 from pg_constraint where conrelid = 'public.app_notes'::regclass and conname = 'app_notes_diary_private_check')
     or exists (select 1 from pg_class where oid = 'public.app_notes'::regclass and not relrowsecurity)
     or exists (select 1 from pg_class where oid = 'public.app_notes'::regclass and relacl::text ~ '(^|[{,])(anon)?=')
     or exists (select 1 from public.app_notes where kind in ('work', 'diary') and (metadata ? 'merged_to_diary' or metadata ? 'day_merge'))
     or exists (select 1 from public.app_notes w join public.app_notes d
                  on d.workspace_id = w.workspace_id and d.journal_day = w.journal_day and d.kind = 'diary'
                where w.kind = 'work' and w.deleted_at is null
                  and length(case when btrim(d.raw_text) = '' then replace(w.raw_text, E'\n', E'\n\n')
                                  when d.doc is not null then rtrim(d.raw_text, E'\n') || E'\n\n' || replace(w.raw_text, E'\n', E'\n\n')
                                  else rtrim(d.raw_text, E'\n') || E'\n' || w.raw_text end) > 20000) then
    raise exception 'DAY_MERGE_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 하루 기록이 있는 날: 그 글 뒤에 붙인다(사진만 있던 날은 줄들이 글이 됨).
update public.app_notes d
   set raw_text = case when btrim(d.raw_text) = '' then (case when d.doc is null then w.raw_text else replace(w.raw_text, E'\n', E'\n\n') end)
                       when d.doc is not null then rtrim(d.raw_text, E'\n') || E'\n\n' || replace(w.raw_text, E'\n', E'\n\n')
                       else rtrim(d.raw_text, E'\n') || E'\n' || w.raw_text end,
       doc = case when d.doc is null then null
                  when d.doc ? 'v' then jsonb_set(d.doc, '{doc,content}', coalesce(d.doc #> '{doc,content}', '[]'::jsonb)
                    || (select jsonb_agg(jsonb_build_object('type', 'paragraph', 'attrs', jsonb_build_object('style', 'body2'),
                          'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', t.line))) order by t.n)
                        from unnest(string_to_array(w.raw_text, E'\n')) with ordinality as t(line, n)))
                  else jsonb_set(d.doc, '{content}', coalesce(d.doc -> 'content', '[]'::jsonb)
                    || (select jsonb_agg(jsonb_build_object('type', 'paragraph', 'attrs', jsonb_build_object('style', 'body2'),
                          'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', t.line))) order by t.n)
                        from unnest(string_to_array(w.raw_text, E'\n')) with ordinality as t(line, n))) end,
       metadata = d.metadata || jsonb_build_object('day_merge', jsonb_build_object(
         'work_id', w.id, 'lines', cardinality(string_to_array(w.raw_text, E'\n')), 'created', false,
         'prev_raw', d.raw_text,
         'doc_blocks', case when d.doc is null then null
                            when d.doc ? 'v' then jsonb_array_length(coalesce(d.doc #> '{doc,content}', '[]'::jsonb))
                            else jsonb_array_length(coalesce(d.doc -> 'content', '[]'::jsonb)) end,
         'at', now())),
       updated_at = now()
  from public.app_notes w
 where d.kind = 'diary' and w.kind = 'work' and w.deleted_at is null
   and d.workspace_id = w.workspace_id and d.journal_day = w.journal_day;

-- 2) 하루 기록이 없는 날: 그 줄들로 새 하루 기록을 만든다(쓴 때·만든 때는 그 업무일지 행 그대로).
insert into public.app_notes (workspace_id, kind, journal_day, raw_text, ai_export_allowed, occurred_at, created_at, updated_at, metadata)
select w.workspace_id, 'diary', w.journal_day, w.raw_text, true, w.occurred_at, w.created_at, now(),
       jsonb_build_object('day_merge', jsonb_build_object('work_id', w.id, 'lines', cardinality(string_to_array(w.raw_text, E'\n')),
         'created', true, 'at', now()))
  from public.app_notes w
 where w.kind = 'work' and w.deleted_at is null
   and not exists (select 1 from public.app_notes d where d.kind = 'diary' and d.workspace_id = w.workspace_id and d.journal_day = w.journal_day);

-- 3) 옛 업무일지 행은 그대로 두고 옮겨 간 하루 기록 id만 남긴다(글·updated_at 그대로).
update public.app_notes w
   set metadata = w.metadata || jsonb_build_object('merged_to_diary', d.id)
  from public.app_notes d
 where w.kind = 'work' and w.deleted_at is null and d.kind = 'diary'
   and d.workspace_id = w.workspace_id and d.journal_day = w.journal_day
   and (d.metadata -> 'day_merge' ->> 'work_id') = w.id::text;

-- 사후 확인: 모든 업무일지 날이 옮겨졌고, 옮긴 줄 수가 업무일지 줄 수와 같고, 권한 경계가 그대로인지. 다르면 전체 취소.
do $$
begin
  if exists (select 1 from public.app_notes where kind = 'work' and deleted_at is null and not (metadata ? 'merged_to_diary'))
     or (select count(*) from public.app_notes where kind = 'diary' and metadata ? 'day_merge')
        <> (select count(*) from public.app_notes where kind = 'work' and deleted_at is null)
     or (select coalesce(sum((metadata -> 'day_merge' ->> 'lines')::integer), 0) from public.app_notes where kind = 'diary' and metadata ? 'day_merge')
        <> (select coalesce(sum(cardinality(string_to_array(raw_text, E'\n'))), 0) from public.app_notes where kind = 'work' and deleted_at is null)
     or exists (select 1 from public.app_notes where kind = 'diary' and length(raw_text) > 20000)
     or exists (select 1 from pg_class where oid = 'public.app_notes'::regclass and not relrowsecurity)
     or exists (select 1 from pg_class where oid = 'public.app_notes'::regclass and relacl::text ~ '(^|[{,])(anon)?=') then
    raise exception 'DAY_MERGE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261213020000', 'day_merge_work_to_diary', array['DAY-합치기 ①-나: one-time copy of every work-day line list into that day''s diary (appended, or a new diary when none), work rows kept with metadata.merged_to_diary, diary metadata.day_merge for rollback; counts only; no schema, grant, policy, trigger or function change']);
commit;
