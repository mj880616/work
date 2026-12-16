begin;
-- 20261211081000_photo_word_fixes의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표·함수·트리거 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 찾는 말 표의 트리거 2개·트리거 함수 2개, 짝 기록 함수, 고친 짝 표(배운 짝·지운 수가 사라짐 — 사진의 찾는 말 줄은 그대로), 기록 1행.
-- 기존 정책·표 권한·찾는 말 줄은 건드리지 않는다. 되돌린 뒤 화면의 짝 기록 요청은 실패해도 조용히 넘어간다(고치기 자체는 그대로 됨).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211081000' and name = 'photo_word_fixes') <> 1 then
    raise exception 'PHOTO_WORD_FIXES_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop trigger if exists app_photo_words_hide_count on public.app_photo_words;
drop trigger if exists app_photo_words_auto_fix on public.app_photo_words;
drop function if exists private.app_photo_words_hide_count();
drop function if exists private.app_photo_words_auto_fix();
drop function if exists public.app_photo_word_learn(uuid, text, text);
drop table if exists public.app_photo_word_fixes;
delete from supabase_migrations.schema_migrations where version = '20261211081000' and name = 'photo_word_fixes';
commit;
