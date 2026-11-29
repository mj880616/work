begin;
-- 20261129230000_cloud_jobs_cancelled의 짝 되돌리기. 상태 검사식을 cancelled 없는 앞 단계(20261104162800) 모양으로 되돌리고 이번 기록 1행만 지운다.
-- cancelled 줄이 하나라도 있으면 멈춘다(값을 바꿔서 통과시키지 않는다 — 먼저 Edge cloud-files와 화면을 이전 판으로 되돌리고, 그 줄을 어떻게 할지 정한 뒤 다시 계획한다).
-- 표 권한·정책·함수·트리거·색인에는 손대지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_cloud_jobs in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261129230000' and name = 'cloud_jobs_cancelled') <> 1 then
    raise exception 'CLOUD_JOBS_CANCELLED_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_cloud_jobs where status = 'cancelled') then
    raise exception 'CLOUD_JOBS_CANCELLED_ROLLBACK_BLOCKED: cancelled rows saved; decide them first';
  end if;
end
$$;

alter table public.app_cloud_jobs drop constraint app_cloud_jobs_status_check;
alter table public.app_cloud_jobs add constraint app_cloud_jobs_status_check check (
  status in ('queued', 'running', 'paused', 'done', 'failed', 'skipped'));

delete from supabase_migrations.schema_migrations where version = '20261129230000' and name = 'cloud_jobs_cancelled';
commit;
