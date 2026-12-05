begin;
-- 20261205140000_note_boards_folders의 짝 되돌리기. 새 표 2개(색인·정책·트리거 포함)·트리거 함수 3개와 이번 기록 1행만 지운다.
-- 노트·보드 안 내용(선·글 상자·노트 자리)과 옛 보드 목록(app_profiles.view_prefs.note_boards)은 건드리지 않는다.
-- 옛 목록은 읽기만 하고 지우지 않았으므로 이전 화면 판으로 되돌리면 옛 12개 목록으로 다시 보인다(새 표에서만 만든 보드·폴더·13번째 이후 보드는 목록에서 사라지고 보드 안 내용만 남는다).
-- 지우기 전에 화면을 이 표를 쓰지 않는 이전 판으로 되돌린다.
-- SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow는 표 삭제를 막는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261205140000' and name = 'note_boards_folders') <> 1 then
    raise exception 'NOTE_BOARDS_FOLDERS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table public.app_note_boards;
drop table public.app_note_board_folders;
drop function private.app_note_board_guard();
drop function private.app_note_board_folder_tree_guard();
drop function private.app_note_board_folder_lift();

delete from supabase_migrations.schema_migrations
  where version = '20261205140000' and name = 'note_boards_folders';
commit;
