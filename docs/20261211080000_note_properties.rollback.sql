begin;
-- 20261211080000_note_properties의 짝 되돌리기. 함수 2개와 검사 3개·칸 3개(노트 props, 폴더 props_def·table_view)를 지우고 기록 1행을 지운다.
-- SQL Editor 경로 전용(이 migration은 확장 규칙이라 workflow rollback 모드 밖). 먼저 이 칸을 쓰는 화면 PR을 되돌린다.
-- 속성 칸 세트·표 설정·노트 속성 값이 버려진다(노트·폴더 자체·내용은 그대로). 버려질 개수는 아래 확인 SQL로 먼저 본다.
--   select (select count(*) from public.app_notes where props is not null) notes_with_props,
--          (select count(*) from public.app_note_folders where props_def is not null or table_view is not null) folders_with_props;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211080000' and name = 'note_properties') <> 1 then
    raise exception 'NOTE_PROPS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop function public.app_note_folder_set_props_def(uuid, jsonb);
drop function public.app_note_folder_set_table_view(uuid, jsonb);

alter table public.app_note_folders drop constraint app_note_folders_props_def_check;
alter table public.app_note_folders drop constraint app_note_folders_table_view_check;
alter table public.app_note_folders drop column props_def;
alter table public.app_note_folders drop column table_view;
alter table public.app_notes drop constraint app_notes_props_check;
alter table public.app_notes drop column props;

delete from supabase_migrations.schema_migrations
  where version = '20261211080000' and name = 'note_properties';
commit;
