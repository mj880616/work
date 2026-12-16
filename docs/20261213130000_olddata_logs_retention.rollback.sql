begin;
-- 20261213130000_olddata_logs_retention의 짝 되돌리기. SQL Editor(폰 경로 C) 전용.
-- 하는 것: 예약 'web2_old_logs_prune' 끄고 지움 → 함수 private.app_old_logs_prune() 지움 → 기록 1행 지움. 두 번 실행해도 된다(없으면 건너뜀).
-- 안 하는 것: 이미 지워진 줄 되살리기(이 파일은 적용 때 지우지 않고, 예약이 지운 줄은 되살릴 수 없다 — 지울 줄은 180일(AI 사용량 13개월) 넘은 것뿐), 다른 예약, 표·권한 변경.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
begin
  if to_regclass('cron.job') is not null and exists (select 1 from cron.job where jobname = 'web2_old_logs_prune') then
    perform cron.unschedule('web2_old_logs_prune');
  end if;
  drop function if exists private.app_old_logs_prune();
  delete from supabase_migrations.schema_migrations where version = '20261213130000' and name = 'olddata_logs_retention';
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213130000')
     or to_regprocedure('private.app_old_logs_prune()') is not null
     or (to_regclass('cron.job') is not null and exists (select 1 from cron.job where jobname = 'web2_old_logs_prune')) then
    raise exception 'OLDDATA_RETENTION_ROLLBACK_INCOMPLETE; stop';
  end if;
end
$$;
commit;
