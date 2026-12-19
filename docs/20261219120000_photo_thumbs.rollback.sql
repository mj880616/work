begin;
-- 20261219120000_photo_thumbs의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 사본 표만 지운다. 원본 그림은 드라이브에 그대로이고, 화면은 표가 없으면 예전처럼 원본 길로 받는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261219120000' and name = 'photo_thumbs') <> 1 then
    raise exception 'PHOTO_THUMBS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table if exists public.app_photo_thumbs;
delete from supabase_migrations.schema_migrations where version = '20261219120000' and name = 'photo_thumbs';
commit;
