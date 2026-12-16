begin;
-- 20261216184200_note_timeline의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 기록 표(그 안의 기록도 함께 사라짐), 함수 세 개, 폴더 칸 timeline_def(아이콘 묶음도 사라짐)와 그 검사, 기록 1행.
-- 쓰기 시작한 뒤라면 먼저 개수만 확인: select count(*) from public.app_note_timeline;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261216184200' and name = 'note_timeline') <> 1 then
    raise exception 'NOTE_TIMELINE_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table if exists public.app_note_timeline;
drop function if exists private.app_note_timeline_before();
drop function if exists private.app_note_timeline_shape_ok(text[], jsonb, jsonb);
drop function if exists public.app_note_folder_set_timeline_def(uuid, jsonb);
alter table public.app_note_folders drop constraint if exists app_note_folders_timeline_def_check;
alter table public.app_note_folders drop column if exists timeline_def;
delete from supabase_migrations.schema_migrations where version = '20261216184200' and name = 'note_timeline';
commit;
