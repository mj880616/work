begin;
-- 20261211000000_note_folder_note_sort의 짝 되돌리기. 함수 1개와 검사·note_sort 칸을 지우고 기록 1행을 지운다.
-- SQL Editor 경로 전용(이 migration은 확장 규칙이라 workflow rollback 모드 밖). 폴더마다 기억한 정렬만 사라진다(모든 폴더가 작업공간 설정 정렬로 보인다).
-- 폴더·노트·노트 순서 값(metadata.order)은 그대로다. 먼저 이 변경을 쓰는 화면 PR을 되돌리거나, 되돌린 뒤 끌어서 순서 바꾸기가 저장 실패 알림만 내는 것을 알고 진행한다.
-- 정렬을 고른 폴더가 있으면 그 값이 버려진다. 멈추지 않는다(다시 끌면 다시 생긴다). 개수는 아래 확인 SQL로 먼저 볼 수 있다.
--   select count(*) from public.app_note_folders where note_sort is not null;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211000000' and name = 'note_folder_note_sort') <> 1 then
    raise exception 'NOTE_FOLDER_SORT_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop function public.app_note_folder_set_sort(uuid, text);

alter table public.app_note_folders drop constraint app_note_folders_note_sort_check;
alter table public.app_note_folders drop column note_sort;

delete from supabase_migrations.schema_migrations
  where version = '20261211000000' and name = 'note_folder_note_sort';
commit;
