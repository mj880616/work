begin;
-- 20261208090000_news_highlights_eight_colors의 짝 되돌리기. app_news_highlights_mark_check를 20261125113000_news_highlights_marks의 원래 정의(다섯 색)로 되돌리고 이번 기록 1행을 지운다.
-- 새 세 색(deep_green·deep_blue·deep_pink)으로 칠한 줄이 하나라도 있으면 데이터를 지우거나 고치지 않고 멈춘다(그 줄이 원래 검사를 어기게 되므로): 먼저 화면을 이전 판으로 되돌리고 그 줄을 어떻게 할지 사용자가 정한 뒤 다시 계획한다.
-- 정책·권한·트리거·함수·행은 건드리지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_news_highlights in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261208090000' and name = 'news_highlights_eight_colors') <> 1 then
    raise exception 'NEWS_HIGHLIGHTS_EIGHT_COLORS_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_news_highlights where mark_color in ('deep_green', 'deep_blue', 'deep_pink')) then
    raise exception 'NEWS_HIGHLIGHTS_EIGHT_COLORS_ROLLBACK_BLOCKED: highlights in the new colors exist; keep the new check';
  end if;
end
$$;

alter table public.app_news_highlights drop constraint app_news_highlights_mark_check;
alter table public.app_news_highlights add constraint app_news_highlights_mark_check check (
  (mark_kind is null and mark_color is null)
  or (mark_kind = 'highlight' and mark_color is not null and mark_color in ('yellow', 'green', 'blue', 'pink', 'orange') and memo is null));

delete from supabase_migrations.schema_migrations where version = '20261208090000' and name = 'news_highlights_eight_colors';
commit;
