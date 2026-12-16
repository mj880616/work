begin;
-- 20261211230000_photo_looks의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 사진 생김새 숫자 묶음 표·닮은 사진 표(닮은 사진 '추천'이 사라짐 — 사진의 찾는 말 줄·거절 기록은 그대로), 기록 1행.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211230000' and name = 'photo_looks') <> 1 then
    raise exception 'PHOTO_LOOKS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table if exists public.app_photo_alikes;
drop table if exists public.app_photo_looks;
delete from supabase_migrations.schema_migrations where version = '20261211230000' and name = 'photo_looks';
commit;
