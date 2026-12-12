begin;
-- 20261213020000_day_merge_work_to_diary의 짝 되돌리기. SQL Editor(폰 경로 C) 전용(자료 UPDATE·DELETE가 있어 승인형 workflow rollback 모드가 받지 않는다).
-- 옮긴 뒤 사람이 고치지 않은 하루 기록만 되돌린다(updated_at이 옮긴 때 그대로인 행). 그 뒤 고친 하루 기록은 그대로 두고 개수만 알린다
-- — 사람이 쓴 글을 지우지 않기 위해서다(옛 업무일지 행은 처음부터 그대로 남아 있으므로 그 날의 '오늘 한 일' 원문은 잃지 않는다).
--   - 옮기면서 새로 만든 하루 기록(created=true)이고 그 뒤 안 고침 → 지운다(하루 기록은 휴지통 대상이 아니다).
--   - 원래 있던 하루 기록에 붙인 것(created=false)이고 그 뒤 안 고침 → 글을 붙이기 전 글로, doc은 붙이기 전 문단 수까지로 되돌리고 표시(day_merge)를 지운다.
--   - 옛 업무일지 행의 표시(merged_to_diary)를 지운다. 기록 1행을 지운다.
-- 실행 결과 끝 줄에 '그대로 둔 하루 기록' 개수가 나온다(0이 아니면 그 날들은 화면에서 직접 정리).
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table public.app_notes in share row exclusive mode;
delete from public.app_notes
 where kind = 'diary' and (metadata -> 'day_merge' ->> 'created') = 'true'
   and updated_at = (metadata -> 'day_merge' ->> 'at')::timestamptz;
update public.app_notes
   set raw_text = metadata -> 'day_merge' ->> 'prev_raw',
       doc = case when doc is null or (metadata -> 'day_merge' -> 'doc_blocks') is null or jsonb_typeof(metadata -> 'day_merge' -> 'doc_blocks') <> 'number' then doc
                  when doc ? 'v' then jsonb_set(doc, '{doc,content}', coalesce((select jsonb_agg(e.value order by e.n) from jsonb_array_elements(doc #> '{doc,content}') with ordinality as e(value, n)
                                        where e.n <= (metadata -> 'day_merge' ->> 'doc_blocks')::integer), '[]'::jsonb))
                  else jsonb_set(doc, '{content}', coalesce((select jsonb_agg(e.value order by e.n) from jsonb_array_elements(doc -> 'content') with ordinality as e(value, n)
                                        where e.n <= (metadata -> 'day_merge' ->> 'doc_blocks')::integer), '[]'::jsonb)) end,
       metadata = metadata - 'day_merge',
       updated_at = now()
 where kind = 'diary' and (metadata -> 'day_merge' ->> 'created') = 'false'
   and updated_at = (metadata -> 'day_merge' ->> 'at')::timestamptz;
update public.app_notes set metadata = metadata - 'merged_to_diary'
 where kind = 'work' and metadata ? 'merged_to_diary';
delete from supabase_migrations.schema_migrations where version = '20261213020000' and name = 'day_merge_work_to_diary';
select 'diaries left as edited' as item, count(*)::text as value from public.app_notes where kind = 'diary' and metadata ? 'day_merge';
commit;
