begin;
-- 20261209110000_business_now_auto_lines의 짝 되돌리기(SQL Editor·폰 경로 C 전용).
-- 지우기 전에 화면을 이전 판으로 되돌리지 않아도 된다: 새 화면은 이 칸이 없으면(400) 칸 없이 다시 읽고 덧붙이기만 멈춘다(그 주 기록은 칸 아래 읽기만으로 보임).
-- 지우는 것: 새 칸 auto_lines(덧붙였다는 표시뿐)와 검사·칸 권한, 이번 기록 1행. 칸 글(body)·담당·행은 지우지 않는다 —
--   이미 칸 글로 들어간 자동 줄은 사람 글처럼 그대로 남는다(다음 주로 이어 보일 때도 빠지지 않음). 다시 적용하면 그 주 줄이 한 번 더 덧붙을 수 있다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261209110000' and name = 'business_now_auto_lines') <> 1 then
    raise exception 'BUSINESS_NOW_AUTO_LINES_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

alter table public.app_business_now drop constraint app_business_now_auto_lines_check;
alter table public.app_business_now drop column auto_lines;

delete from supabase_migrations.schema_migrations
  where version = '20261209110000' and name = 'business_now_auto_lines';
commit;
