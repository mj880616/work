begin;
-- 20261211082000_photo_word_skips의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: '이 사진에 이 말은 추천하지 않음' 표(거절한 추천 기록이 사라져 다시 추천될 수 있음 — 사진의 찾는 말 줄은 그대로), 기록 1행.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211082000' and name = 'photo_word_skips') <> 1 then
    raise exception 'PHOTO_WORD_SKIPS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table if exists public.app_photo_word_skips;
delete from supabase_migrations.schema_migrations where version = '20261211082000' and name = 'photo_word_skips';
commit;
