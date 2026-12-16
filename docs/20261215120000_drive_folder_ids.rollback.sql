begin;
-- 20261215120000_drive_folder_ids의 짝 되돌리기(SQL Editor 새 쿼리 창 전용 — 승인형 workflow rollback 모드는 이 모양을 받지 않는다).
-- 이번 기록 1행만 지운다. 새 칸·잠금 표·잠금 함수는 남긴다(이전 코드는 읽지 않으므로 남아 있어도 동작은 지금과 같다. 지울지는 따로 결정).
-- 되돌리기 전에 Edge 함수(record-backup·drive-summary·document-actions)를 이전 운영 소스로 먼저 되돌린다.
--   저장한 폴더 id 값은 지우지 않는다(다시 적용하면 그대로 쓴다). 개수 확인: select count(backup_folder_id) from public.app_drive_settings;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261215120000' and name = 'drive_folder_ids') <> 1 then
    raise exception 'DRIVE_FOLDER_IDS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

delete from supabase_migrations.schema_migrations where version = '20261215120000' and name = 'drive_folder_ids';
commit;
