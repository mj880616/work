begin;
-- 20261201170000_read_recs의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow는 표·칸 삭제를 막는다).
-- 지우는 것: 새 표 app_ai_feedback(색인·정책 포함), app_now_interests의 place·side 칸과 새 제약, app_home_day_picks의 recs·recs_at 칸과 검사, 이번 기록 1행.
-- 되살리는 것: app_now_interests의 옛 제약 둘(app_now_interests_topic_unique, app_now_interests_topic_check)을 20261102140000 now_detail과 같은 모양으로.
-- 멈추는 때(값을 지워서 통과시키지 않는다 — 먼저 화면·서버를 이 칸을 쓰지 않는 판으로 되돌리고, 남은 값을 어떻게 할지 정한 뒤 다시 계획한다):
--   의견 칸에 줄이 하나라도 있음 / 관심 칩에 read·like가 아닌 줄이 있음(옛 제약으로 되돌리면 겹치거나 30자를 넘을 수 있음).
-- 하루 추천 묶음(recs)은 다시 만들 수 있는 값이라 지워도 멈추지 않는다(그날 묶음은 다음에 다시 고른다).
-- 권한: 지우는 칸·표의 권한은 함께 사라진다. 기존 칸 권한·정책은 손대지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261201170000' and name = 'read_recs') <> 1 then
    raise exception 'READ_RECS_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_ai_feedback) then
    raise exception 'READ_RECS_ROLLBACK_BLOCKED: feedback rows saved; decide them first';
  end if;
  if exists (select 1 from public.app_now_interests where place <> 'read' or side <> 'like') then
    raise exception 'READ_RECS_ROLLBACK_BLOCKED: interests outside read/like saved; decide them first';
  end if;
end
$$;

drop table public.app_ai_feedback;

alter table public.app_now_interests drop constraint app_now_interests_topic_check;
alter table public.app_now_interests drop constraint app_now_interests_place_topic_unique;
alter table public.app_now_interests drop constraint app_now_interests_side_check;
alter table public.app_now_interests drop constraint app_now_interests_place_check;
alter table public.app_now_interests drop column side;
alter table public.app_now_interests drop column place;
alter table public.app_now_interests add constraint app_now_interests_topic_unique unique (workspace_id, topic);
alter table public.app_now_interests add constraint app_now_interests_topic_check check (
    char_length(topic) between 1 and 30 and topic = btrim(topic) and topic !~ '[[:cntrl:]]');

alter table public.app_home_day_picks drop constraint app_home_day_picks_recs_check;
alter table public.app_home_day_picks drop column recs_at;
alter table public.app_home_day_picks drop column recs;

delete from supabase_migrations.schema_migrations
  where version = '20261201170000' and name = 'read_recs';
commit;
