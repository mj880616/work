begin;
-- V89-HL2 읽기 형광펜·메모 ①(사용자 결정 2026-12-08, 시안 docs/design/approved/read-highlight-memo-bookmark.html 1-가): 형광펜 8색(옅은 4 + 진한 4).
-- 바꾸는 것: 기존 표 app_news_highlights의 검사 app_news_highlights_mark_check 하나를 같은 이름으로 다시 만든다.
--  · 받는 색: 지금 다섯(yellow·green·blue·pink·orange)은 그대로 + 새 셋(deep_green·deep_blue·deep_pink). 화면: 옅은 노랑·초록·파랑·분홍 | 주황·진한 초록·진한 파랑·진한 분홍.
--  · 그 밖의 모양(모양 칸 비움 = 옛 밑줄 줄, 형광 줄은 색이 있어야 하고 메모 없음)은 글자 그대로 같다. 메모는 메모 표(app_memos)가 맡는다.
-- 바꾸지 않는 것: 인증·RLS·정책·표 권한·칸 권한·트리거·함수·기존 행(데이터 변경 없음 — 지금 색은 모두 새 검사도 통과한다).
-- 앞 단계: 20261125113000_news_highlights_marks(지금 검사의 정의). 적용은 승인형 DB workflow 확장 규칙(ALTER TABLE 검사 교체)으로만 한다(이 브랜치는 적용 직전 정지).
-- 짝: docs/20261208110000_news_highlights_eight_colors.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_news_highlights in access exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261208110000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261125113000' and name = 'news_highlights_marks') <> 1
     or to_regclass('public.app_news_highlights') is null
     or (select count(*) from pg_constraint where conrelid = 'public.app_news_highlights'::regclass and conname = 'app_news_highlights_mark_check' and contype = 'c' and convalidated
          and pg_get_constraintdef(oid) like '%''orange''%' and pg_get_constraintdef(oid) like '%memo IS NULL%'
          and pg_get_constraintdef(oid) not like '%deep_%') <> 1
     or (select count(*) from pg_constraint where connamespace = 'public'::regnamespace and conname = 'app_news_highlights_mark_check') <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_news_highlights')) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_news_highlights') and polname = 'news_highlights_owner_all') <> 1
     or (select count(*) from pg_class where oid = to_regclass('public.app_news_highlights') and relrowsecurity) <> 1
     or has_table_privilege('anon', 'public.app_news_highlights', 'select,insert,update,delete') then
    raise exception 'NEWS_HIGHLIGHTS_EIGHT_COLORS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_news_highlights drop constraint app_news_highlights_mark_check;
alter table public.app_news_highlights add constraint app_news_highlights_mark_check check (
  (mark_kind is null and mark_color is null)
  or (mark_kind = 'highlight' and mark_color is not null
      and mark_color in ('yellow', 'green', 'blue', 'pink', 'orange', 'deep_green', 'deep_blue', 'deep_pink') and memo is null));
-- (mark_color is not null을 따로 둔다: 비운 색은 in 검사가 '모름'이 되어 check를 통과하므로)

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261208110000', 'news_highlights_eight_colors', array['V89-HL2: app_news_highlights_mark_check accepts three more highlight colors (deep_green, deep_blue, deep_pink); no policy, grant, function or row changes']);
commit;
