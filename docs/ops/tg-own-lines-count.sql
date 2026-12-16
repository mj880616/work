-- 요청 #4007 '내가 쓴 텔레그램 말' 건수 확인. 읽기 전용: SELECT 한 문장, 아무것도 바꾸지 않는다.
-- CC가 SQL Editor 새 창(+) 또는 조회 전용 MCP에서 실행한다. 글·이름·방·작업공간 값은 내보내지 않고 숫자만 나온다(텔레그램은 운영자 기능 작업공간에만 있다).
-- 판정은 20261210120000_forget_own_tg_drop(이미 적용)·서버 ai-assist 새 규칙과 같다: 근거 소식 원문 줄("HH:MM 라벨:")의 보낸 이가 모두 그 방·그날 '나'(is_self)면 '내 말'.
--
-- 읽는 법(위에서부터):
--  1 '나' 표시된 사람 수 — 0이면 수집 앱 스크립트 교체(docs/ops/collector-feed.gs)·tgFeed_findSelf가 아직이다. 아래 2~5가 모두 0으로 나와도 '없음'이 아니라 '모름'이다.
--  2 처리 전 텔레그램 잊지 말기 줄 전체 / 3 그중 모두 내 말 / 4 그중 나+남 섞임(서버 새 규칙에서는 남의 줄만 근거라 남아도 됨)
--  5 처리 전 텔레그램 요청 줄 중 부탁한 사람이 나
--  6 12/10 정리 migration이 옮긴 줄(표시 시각 2026-12-10 12:00+09) — 소식 줄 / 요청 줄
--  7 12/11 이후 새로 생긴 처리 전 줄 중 모두 내 말(서버 새 규칙 배포 뒤에도 생기면 배포·'나' 표시를 다시 본다)
-- 완료 기준(#4007): 1이 1 이상이고 3·5·7이 0. 3·5가 0보다 크면 같은 규칙으로 한 번 더 옮기는 migration이 필요하다(CC 판단, 지우지 않고 '무시'로 옮김).
with lab as (
  select m.id, m.picked_at, f.workspace_id, f.room_key, f.day, x.l[1] as label
    from public.app_journal_memorable m
    join public.app_feed_items f on f.id = m.feed_item_id and f.workspace_id = m.workspace_id and f.source = 'telegram'
    cross join lateral regexp_matches(coalesce(f.raw_text, ''), '^\d{2}:\d{2} ([A-Z]{1,3})(?: \(전달\))?:', 'gn') as x(l)
   where m.status = 'suggested' and m.source = 'telegram'
), per_line as (
  select lab.id, min(lab.picked_at) as picked_at,
         bool_and(mine) as all_mine, bool_or(mine) as any_mine
    from (select lab.*, exists (select 1 from public.app_tg_day_senders d
                                  join public.app_tg_senders s on s.id = d.sender_id and s.workspace_id = d.workspace_id and s.is_self
                                 where d.workspace_id = lab.workspace_id and d.room_key = lab.room_key and d.day = lab.day and d.label = lab.label) as mine
            from lab) lab
   group by lab.id
)
select '1 self-marked people' as item, (select count(*) from public.app_tg_senders where is_self)::text as n
union all select '2 open telegram forget lines', (select count(*) from public.app_journal_memorable where status = 'suggested' and source = 'telegram')::text
union all select '3 open lines all mine', (select count(*) from per_line where all_mine)::text
union all select '4 open lines mixed (mine + others)', (select count(*) from per_line where any_mine and not all_mine)::text
union all select '5 open telegram asks from me', (select count(*) from public.app_todo_candidates c where c.status = 'open' and c.source_kind = 'telegram' and c.ask_from is not null
  and exists (select 1 from public.app_tg_senders s where s.workspace_id = c.workspace_id and s.is_self and s.sender_key = c.ask_from))::text
union all select '6 moved on 12-10 (forget / ask)', (select count(*) from public.app_journal_memorable where decided_at = timestamptz '2026-12-10 12:00:00+09')::text
  || ' / ' || (select count(*) from public.app_todo_candidates where decided_at = timestamptz '2026-12-10 12:00:00+09')::text
union all select '7 new since 12-11 all mine', (select count(*) from per_line where all_mine and picked_at >= timestamptz '2026-12-11 00:00:00+09')::text;
