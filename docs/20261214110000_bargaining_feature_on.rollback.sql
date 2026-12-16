begin;
-- 20261214110000_bargaining_feature_on의 짝 되돌리기. bargaining 허용 행·이번 기록 1행만 되돌린다. 키 검사·교섭 건 표·다른 허용 행은 그대로.
-- 되돌리면 교섭 건 화면·읽기·쓰기가 서버에서 다시 막힌다. 이미 적은 교섭 건 기록은 지우지 않는다(다시 켜면 그대로 보인다).
-- SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow rollback 모드는 자료 행 delete를 받지 않는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_operator_features in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261214110000' and name = 'bargaining_feature_on') <> 1 then
    raise exception 'BARGAINING_ON_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

delete from public.app_operator_features where feature = 'bargaining';

delete from supabase_migrations.schema_migrations
  where version = '20261214110000' and name = 'bargaining_feature_on';
commit;
