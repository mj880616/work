begin;
-- 20261130150000_photo_words의 짝 되돌리기. 새 표 1개(색인·정책 포함)와 이번 기록 1행만 지운다.
-- 지우면 사진마다 붙은 찾는 말(자동·직접)과 '지운 자동 말' 표시가 모두 사라진다. 사진 파일은 그대로다.
-- 다음 단계(20261130150100_photo_find, 이 표를 읽는 찾기 함수)가 적용돼 있으면 멈춘다 — 그 짝 rollback을 먼저 실행한다.
-- 지우기 전에 화면·폰 앱을 이 표를 쓰지 않는 판으로 둔다. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow는 표 삭제를 막는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261130150000' and name = 'photo_words') <> 1
     or exists (select 1 from supabase_migrations.schema_migrations where version = '20261130150100') then
    raise exception 'PHOTO_WORDS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table public.app_photo_words;

delete from supabase_migrations.schema_migrations
  where version = '20261130150000' and name = 'photo_words';
commit;
