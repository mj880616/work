begin;
-- 20261216200000_waiting_items의 짝 되돌리기. 새 표·트리거 함수·이번 기록 1행만 되돌린다. 다른 표·권한·정책은 그대로.
-- 새 표에 줄이 하나라도 있으면 멈춘다(모인 '기다리는 것'과 사용자가 고른 상태가 사라지므로). 줄이 있는데 꼭 되돌려야 하면 그 판단은 사용자가 한다.
-- 되돌리면 Edge collector-feed의 '기다리는 것' 저장은 저장 실패(표 없음)로 개수만 세고, 화면은 묶음을 그리지 않는다(①-b·①-c가 표 없음에 대비).
-- SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow rollback 모드는 표 삭제를 받지 않는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261216200000' and name = 'waiting_items') <> 1
     or to_regclass('public.app_waiting_items') is null then
    raise exception 'WAITING_ITEMS_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_waiting_items) then
    raise exception 'WAITING_ITEMS_ROLLBACK_BLOCKED: rows exist';
  end if;
end
$$;

drop table public.app_waiting_items;
drop function private.app_waiting_feature_guard();

delete from supabase_migrations.schema_migrations
  where version = '20261216200000' and name = 'waiting_items';
commit;
