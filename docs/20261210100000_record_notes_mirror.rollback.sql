begin;
-- 20261210100000_record_notes_mirror의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 표·함수·트리거 지우기를 받지 않는다).
-- 거울 트리거 여덟 개·함수 열일곱 개·표 둘(다시 맞출 일·거울 표시), 노트·노트 폴더의 record 칸·검사·색인, 이번 기록 1행을 지운다.
-- 노트·폴더 행은 지우지 않는다: 거울이 만든 조직 노트·보고 노트·'조직 기록'·'사업 보고'·사업 영역 폴더는 보통 노트·보통 폴더로 남는다
-- (사람이 그 사이 더한 글·사진 보존). 날짜 줄·결과 블록은 편집기가 모르는 블록이 되어 글만 문단으로 보인다. 옛 기록 표는 한 줄도 바뀌지 않았다.
-- 지울 때는 노트 화면에서 휴지통으로(조직·사업 보고 기록은 그대로).
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes, public.app_note_folders, public.app_suborganization_updates, public.app_suborganizations,
  public.app_meetings, public.app_spaces in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261210100000' and name = 'record_notes_mirror') <> 1 then
    raise exception 'RECORD_NOTES_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop trigger if exists app_record_note_updates_ins on public.app_suborganization_updates;
drop trigger if exists app_record_note_updates_upd on public.app_suborganization_updates;
drop trigger if exists app_record_note_updates_del on public.app_suborganization_updates;
drop trigger if exists app_record_note_org on public.app_suborganizations;
drop trigger if exists app_record_note_meeting on public.app_meetings;
drop trigger if exists app_record_note_space on public.app_spaces;
drop trigger if exists app_record_note_guard on public.app_notes;
drop trigger if exists app_record_note_folder_guard on public.app_note_folders;

drop function if exists private.app_record_note_on_updates();
drop function if exists private.app_record_note_on_org();
drop function if exists private.app_record_note_on_meeting();
drop function if exists private.app_record_note_on_space();
drop function if exists private.app_record_note_guard();
drop function if exists private.app_record_note_folder_guard();
drop function if exists private.app_record_note_sync(text, uuid);
drop function if exists private.app_record_note_org_apply(uuid);
drop function if exists private.app_record_note_report_apply(uuid);
drop function if exists private.app_record_note_folder(uuid, text, uuid, text, uuid);
drop function if exists private.app_record_note_text(jsonb);
drop function if exists private.app_record_note_blocks(jsonb, text);
drop function if exists private.app_record_note_paragraphs(text);
drop function if exists private.app_record_note_inline(text);
drop function if exists private.app_record_note_name(text, text, integer);
drop function if exists private.app_record_note_words(uuid, text);
drop function if exists private.app_record_note_syncing();

drop table if exists public.app_record_note_pending;
drop table if exists public.app_record_note_sync_marks;

drop index if exists public.app_notes_record_ref_unique;
drop index if exists public.app_notes_record_series_unique;
drop index if exists public.app_note_folders_record_root_unique;
drop index if exists public.app_note_folders_record_area_unique;
alter table public.app_notes drop constraint if exists app_notes_record_shape_check,
  drop column if exists record_kind, drop column if exists record_ref, drop column if exists record_props;
alter table public.app_note_folders drop constraint if exists app_note_folders_record_shape_check,
  drop column if exists record_role, drop column if exists record_ref;

delete from supabase_migrations.schema_migrations where version = '20261210100000' and name = 'record_notes_mirror';
commit;
