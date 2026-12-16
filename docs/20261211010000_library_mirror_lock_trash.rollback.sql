begin;
-- 20261211010000_library_mirror_lock_trash의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표·함수·트리거 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 휴지통 대상 막기 트리거 2개·트리거 함수, 맞추기 잠금 함수·잠금 표(줄은 잠깐 쓰는 잠금뿐, 잃는 기록 없음), 휴지통 짝 목록 함수, 기록 1행.
-- 기존 정책·표 권한·자료실 폴더·자료 연결 줄은 건드리지 않는다. 되돌린 뒤 Edge workspace-drive는 함수가 없으면 지금까지처럼(잠금 없이·드라이브 휴지통 안 건드림) 돈다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211010000' and name = 'library_mirror_lock_trash') <> 1 then
    raise exception 'LIBRARY_MIRROR_LOCK_TRASH_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop trigger if exists app_library_folder_items_trash_target_guard on public.app_library_folder_items;
drop trigger if exists app_library_folders_trash_target_guard on public.app_library_folders;
drop function if exists private.app_library_trash_target_guard();
drop function if exists public.app_library_mirror_lock(uuid, uuid, boolean);
drop table if exists public.app_library_mirror_leases;
drop function if exists public.app_library_trashed_drive_folders(uuid);
delete from supabase_migrations.schema_migrations where version = '20261211010000' and name = 'library_mirror_lock_trash';
commit;
