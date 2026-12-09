begin;
-- 20261209230000_news_highlights_part의 짝 되돌리기(SQL Editor·폰 경로 C 전용).
-- 지우기 전에 화면을 이전 판으로 되돌린다(새 화면은 새 칸이 없으면 요약·시사점 칸 형광펜만 '아직 쓸 수 없어요'로 거절하고 본문 형광펜·메모는 그대로 된다).
-- 요약·시사점 칸에 칠한 줄(source_part 있음)이 하나라도 있으면 자료를 지우거나 고치지 않고 멈춘다
--   (칸을 지우면 그 줄이 본문 줄로 바뀌어 섞이므로): 그 형광펜을 어떻게 할지 사용자가 정한 뒤 다시 계획한다.
-- 지우는 것: 새 칸 1개(source_part)와 새 검사·칸 권한, 이번 기록 1행. 정책·권한·트리거·함수·다른 행은 건드리지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_news_highlights in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261209230000' and name = 'news_highlights_part') <> 1 then
    raise exception 'NEWS_HIGHLIGHTS_PART_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_news_highlights where source_part is not null) then
    raise exception 'NEWS_HIGHLIGHTS_PART_ROLLBACK_BLOCKED: summary or implications highlights exist; keep the column';
  end if;
end
$$;

alter table public.app_news_highlights drop constraint app_news_highlights_part_check;
alter table public.app_news_highlights drop column source_part;

delete from supabase_migrations.schema_migrations
  where version = '20261209230000' and name = 'news_highlights_part';
commit;
