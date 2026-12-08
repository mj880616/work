begin;
-- 20261208100000_org_record_trash_cols의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 정책·칸 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 조직 기록 세 표의 숨김 정책 3개·deleted_at 칸 3개와 기록 1행. 기존 소유자 정책·트리거·함수·행은 건드리지 않는다.
-- 순서 주의: drive-summary가 deleted_at 거르기를 담은 판으로 배포돼 있으면, 먼저 그 함수를 이전 판(배포 때 남긴 되돌리기 ref)으로 되돌린 뒤 이 파일을 실행한다.
--   (칸이 없어진 뒤 거르기를 보내면 조직 기록 읽기가 실패해 요약 만들기가 멈춘다.)
-- 휴지통에 든 조직 기록이 하나라도 있으면(다음 PR ②가 적용된 뒤) 멈춘다: 칸을 지우면 휴지통 기록이 그대로 다시 보이게 되므로, 그때는 PR ②의 되돌리기를 먼저 한다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_suborganization_updates, public.app_suborganization_status_items, public.app_suborganization_timeline in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261208100000' and name = 'org_record_trash_cols') <> 1
     or exists (select 1 from public.app_suborganization_updates where deleted_at is not null)
     or exists (select 1 from public.app_suborganization_status_items where deleted_at is not null)
     or exists (select 1 from public.app_suborganization_timeline where deleted_at is not null)
     or exists (select 1 from pg_trigger where tgrelid in (to_regclass('public.app_suborganization_updates'),
         to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
         and tgname like '%trash%') then
    raise exception 'ORG_RECORD_TRASH_COLS_ROLLBACK_BLOCKED: migration record differs or trash rows/triggers exist';
  end if;
end
$$;

drop policy if exists app_suborganization_updates_trash_hidden on public.app_suborganization_updates;
drop policy if exists app_suborganization_status_items_trash_hidden on public.app_suborganization_status_items;
drop policy if exists app_suborganization_timeline_trash_hidden on public.app_suborganization_timeline;
alter table public.app_suborganization_updates drop column if exists deleted_at;
alter table public.app_suborganization_status_items drop column if exists deleted_at;
alter table public.app_suborganization_timeline drop column if exists deleted_at;

do $$
begin
  if exists (select 1 from pg_attribute where attrelid in (to_regclass('public.app_suborganization_updates'),
        to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
        and attname = 'deleted_at' and not attisdropped)
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_suborganization_updates'),
        to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
        and polname like '%trash_hidden')
     or (select count(*) from pg_policy where polrelid in (to_regclass('public.app_suborganization_updates'),
        to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
        and polname = 'task12a_owner_all') <> 3 then
    raise exception 'ORG_RECORD_TRASH_COLS_ROLLBACK_POSTCHECK_FAILED; stop';
  end if;
end
$$;

delete from supabase_migrations.schema_migrations where version = '20261208100000' and name = 'org_record_trash_cols';
commit;
