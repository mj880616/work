begin;
-- FILES-전송취소(2026-11-29 사용자 요청 "멈춘거 그냥 취소하는 방법이 필요"): [파일] 전송 목록의 멈춘·실패한 줄을 [취소]로 끝내고 목록에서 뺀다.
-- 줄은 지우지 않고(서버 키에 작업표 지우기 권한 없음, 그대로 둠) 상태만 '취소'(cancelled)로 남긴다. job_list는 기다림·보내는 중·일시 정지·끝·실패·건너뜀만 읽으므로
-- 취소한 줄은 목록에 나오지 않는다. 이미 클라우드에 올라간 파일·원본은 이 값과 상관없다.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"으로만 한다(이 브랜치는 적용 직전 정지).
--
-- 무엇: public.app_cloud_jobs.app_cloud_jobs_status_check 하나에 'cancelled' 한 값만 더한다(지우고 같은 이름으로 다시 만듦).
-- 다른 검사식·칸·권한·정책·RLS·함수·트리거·색인·기존 줄은 그대로다(보내는 중 색인 app_cloud_jobs_active_idx는 queued·running만이라 그대로).
-- 앞 단계: 20261104162800_cloud_jobs·20261115120000_cloud_files_all_owners 기록이 있어야 한다(없거나 검사식이 이미 달라졌으면 멈춘다).
-- 짝: docs/20261129230000_cloud_jobs_cancelled.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_cloud_jobs in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261129230000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261104162800' and name = 'cloud_jobs') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261115120000' and name = 'cloud_files_all_owners') <> 1
     or to_regclass('public.app_cloud_jobs') is null
     -- 지금 검사식이 앞 단계 그대로(cancelled 없음, 기존 값 모두 있음, 검증됨).
     or (select count(*) from pg_constraint where conrelid = 'public.app_cloud_jobs'::regclass and conname = 'app_cloud_jobs_status_check'
         and contype = 'c' and convalidated and pg_get_constraintdef(oid) ~ 'queued' and pg_get_constraintdef(oid) ~ 'running'
         and pg_get_constraintdef(oid) ~ 'paused' and pg_get_constraintdef(oid) ~ 'done' and pg_get_constraintdef(oid) ~ 'failed'
         and pg_get_constraintdef(oid) ~ 'skipped' and pg_get_constraintdef(oid) !~ 'cancelled') <> 1
     or not (select relrowsecurity from pg_class where oid = 'public.app_cloud_jobs'::regclass)
     or (select count(*) from pg_policy where polrelid = 'public.app_cloud_jobs'::regclass) <> 1 then
    raise exception 'CLOUD_JOBS_CANCELLED_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_cloud_jobs drop constraint app_cloud_jobs_status_check;
alter table public.app_cloud_jobs add constraint app_cloud_jobs_status_check check (
  status in ('queued', 'running', 'paused', 'done', 'failed', 'skipped', 'cancelled'));

-- 사후 확인: 검사식이 cancelled를 알고 검증됨, RLS 켜짐, 정책 1개, anon 권한 없음. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_constraint where conrelid = 'public.app_cloud_jobs'::regclass and conname = 'app_cloud_jobs_status_check' and convalidated
        and pg_get_constraintdef(oid) ~ 'cancelled' and pg_get_constraintdef(oid) ~ 'skipped' and pg_get_constraintdef(oid) ~ 'paused') <> 1
     or not (select relrowsecurity from pg_class where oid = 'public.app_cloud_jobs'::regclass)
     or (select count(*) from pg_policy where polrelid = 'public.app_cloud_jobs'::regclass) <> 1
     or has_table_privilege('anon', 'public.app_cloud_jobs', 'select,insert,update,delete') then
    raise exception 'CLOUD_JOBS_CANCELLED_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261129230000', 'cloud_jobs_cancelled', array['FILES-transfer-cancel: value check app_cloud_jobs_status_check also accepts cancelled; no new column, grants, policies, functions, triggers, indexes or rows']);
commit;
