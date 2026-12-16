begin;
-- 20261210300000_project_record_trash_cols의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 정책·칸 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 사업 기록 세 표의 숨김 정책 3개·deleted_at 칸 3개와 기록 1행. 기존 허용 정책·트리거·함수·행은 건드리지 않는다.
-- 순서 주의: drive-summary가 deleted_at 거르기를 담은 판으로 배포돼 있으면, 먼저 그 함수를 이전 판(배포 때 남긴 되돌리기 ref)으로 되돌린 뒤 이 파일을 실행한다.
--   (칸이 없어진 뒤 거르기를 보내면 진행 기록 읽기가 실패해 요약 만들기가 멈춘다.)
-- 휴지통에 든 사업 기록이 하나라도 있거나 휴지통 트리거가 있으면(다음 PR ②가 적용된 뒤) 멈춘다: 그때는 PR ②의 되돌리기를 먼저 한다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_business_records, public.app_project_progress_updates, public.app_project_workstreams in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261210300000' and name = 'project_record_trash_cols') <> 1
     or exists (select 1 from public.app_business_records where deleted_at is not null)
     or exists (select 1 from public.app_project_progress_updates where deleted_at is not null)
     or exists (select 1 from public.app_project_workstreams where deleted_at is not null)
     or exists (select 1 from pg_trigger where tgrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
         and tgname like '%trash%') then
    raise exception 'PROJECT_RECORD_TRASH_COLS_ROLLBACK_BLOCKED: migration record differs or trash rows/triggers exist';
  end if;
end
$$;

drop policy app_business_records_trash_hidden on public.app_business_records;
drop policy app_project_progress_updates_trash_hidden on public.app_project_progress_updates;
drop policy app_project_workstreams_trash_hidden on public.app_project_workstreams;
alter table public.app_business_records drop column deleted_at;
alter table public.app_project_progress_updates drop column deleted_at;
alter table public.app_project_workstreams drop column deleted_at;
delete from supabase_migrations.schema_migrations where version = '20261210300000' and name = 'project_record_trash_cols';

do $$
begin
  if exists (select 1 from pg_attribute where attrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')) and attname = 'deleted_at' and not attisdropped)
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')) and polname in ('app_business_records_trash_hidden','app_project_progress_updates_trash_hidden','app_project_workstreams_trash_hidden')) then
    raise exception 'PROJECT_RECORD_TRASH_COLS_ROLLBACK_POSTCHECK_FAILED';
  end if;
end
$$;
commit;
