begin;
-- 20261130150100_photo_find의 짝 되돌리기. 새 함수 1개와 이번 기록 1행만 지운다. 표·찾는 말 줄은 그대로다.
-- 지우기 전에 화면을 이 함수를 부르지 않는 판으로 둔다(부르면 '함수 없음'으로 찾기 실패).
-- SQL Editor(폰 경로 C) 전용이다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261130150100' and name = 'photo_find') <> 1 then
    raise exception 'PHOTO_FIND_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop function public.app_photo_find(text[], date, date, integer);

delete from supabase_migrations.schema_migrations
  where version = '20261130150100' and name = 'photo_find';
commit;
