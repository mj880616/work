begin;
-- 20261212160000_food_ref의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 영양 참고 표 하나(넣은 참고 자료도 함께 사라짐 — 사용자 기록은 아님, 지난 식사 기록 숫자는 기록 줄에 복사돼 있어 그대로), 기록 1행.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261212160000' and name = 'food_ref') <> 1 then
    raise exception 'FOOD_REF_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table if exists public.app_food_ref;
delete from supabase_migrations.schema_migrations where version = '20261212160000' and name = 'food_ref';
commit;
