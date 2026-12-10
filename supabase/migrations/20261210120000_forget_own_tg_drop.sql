begin;
-- FGS2 FORGET-내말빼기(요청 #4007, 사용자 2026-12-10 "텔 방에 내가 쓴 말은 잊지말기에서 빼줘"): 이미 만들어진 잊지 말기 줄 중
-- 내가 쓴 텔레그램 말에서 나온 처리 전 줄을 기존 '무시'와 같은 상태로 옮긴다(지우지 않음). 서버 새 규칙(ai-assist·collector-feed)과 같은 판정:
--   1) 소식 줄 public.app_journal_memorable: status='suggested'·source='telegram'이고, 근거 소식(app_feed_items, telegram) 원문 줄
--      ("HH:MM 라벨[ (전달)]:")의 보낸 이가 모두 그 방·그날 '나'(app_tg_day_senders → app_tg_senders.is_self)인 줄
--      → status='dropped', drop_reason='기타', decided_at = 표시 시각. 줄 모양이 하나도 없거나 '나'를 모르면 그대로.
--   2) 텔레그램 요청 줄 public.app_todo_candidates: status='open'·source_kind='telegram'이고 부탁한 사람 열쇠(ask_from)가
--      같은 작업공간 '나' 이름표(app_tg_senders.is_self)의 sender_key와 같은 줄 → status='dismissed', decided_at = 표시 시각.
-- 섞인 묶음(나+남)·통화·가족 줄은 건드리지 않는다. 글·이름을 읽어 밖으로 내보내지 않는다(옮긴 수는 postcheck가 센다).
-- 표시 시각 = 2026-12-10 12:00:00+09 고정: 되돌리기는 이 시각으로 옮긴 줄만 처리 전으로 되돌린다(짝 rollback).
-- 안 하는 것: 표·칸·제약·정책·권한·함수 변경, 삭제, 다른 상태의 줄, rtw_* 객체.
-- 짝: docs/20261210120000_forget_own_tg_drop.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210120000')
     or to_regclass('public.app_journal_memorable') is null or to_regclass('public.app_journal_memorable_picks') is null
     or to_regclass('public.app_feed_items') is null or to_regclass('public.app_todo_candidates') is null
     or to_regclass('public.app_tg_day_senders') is null or to_regclass('public.app_tg_senders') is null
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_todo_candidates') and attname = 'ask_from' and not attisdropped)
     or exists (select 1 from public.app_journal_memorable where decided_at = timestamptz '2026-12-10 12:00:00+09')
     or exists (select 1 from public.app_todo_candidates where decided_at = timestamptz '2026-12-10 12:00:00+09') then
    raise exception 'FORGET_OWN_TG_DROP_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

update public.app_journal_memorable m
   set status = 'dropped', drop_reason = '기타', decided_at = timestamptz '2026-12-10 12:00:00+09'
 where m.status = 'suggested' and m.source = 'telegram'
   and m.id in (
     select lab.id
       from (select j.id, f.workspace_id, f.room_key, f.day, x.l[1] as label
               from public.app_journal_memorable j
               join public.app_feed_items f on f.id = j.feed_item_id and f.workspace_id = j.workspace_id and f.source = 'telegram'
               cross join lateral regexp_matches(coalesce(f.raw_text, ''), '^\d{2}:\d{2} ([A-Z]{1,3})(?: \(전달\))?:', 'gn') as x(l)
              where j.status = 'suggested' and j.source = 'telegram') lab
      group by lab.id
     having bool_and(exists (select 1 from public.app_tg_day_senders d
                               join public.app_tg_senders s on s.id = d.sender_id and s.workspace_id = d.workspace_id and s.is_self
                              where d.workspace_id = lab.workspace_id and d.room_key = lab.room_key and d.day = lab.day and d.label = lab.label)));

update public.app_todo_candidates c
   set status = 'dismissed', decided_at = timestamptz '2026-12-10 12:00:00+09'
 where c.status = 'open' and c.source_kind = 'telegram' and c.ask_from is not null
   and exists (select 1 from public.app_tg_senders s where s.workspace_id = c.workspace_id and s.is_self and s.sender_key = c.ask_from);

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261210120000', 'forget_own_tg_drop', array['FGS2 FORGET own telegram lines: open/suggested forget lines whose source telegram messages are all mine (is_self) or whose asker key is mine moved to dropped/dismissed with fixed decided_at 2026-12-10 12:00+09; no schema, policy, grant or function change; no delete']);
commit;
