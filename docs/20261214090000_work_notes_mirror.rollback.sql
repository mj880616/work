begin;
-- 20261214090000_work_notes_mirror의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 표·함수·트리거 지우기를 받지 않는다).
-- 트리거 여섯·private 함수 일곱·public 함수 넷·표 둘(다시 맞출 일·노트 처리 고름)·색인 둘·이번 기록 1행을 지우고,
-- 노트 폴더 모양 검사와 기록 폴더 지킴이(private.app_record_note_folder_guard)를 20261210100000 원문 글자 그대로 되돌린다.
-- 폴더·노트 행은 지우지 않는다: 거울 폴더와 '업무 메모' 폴더는 표시만 풀려 보통 폴더로 남고, 노트의 되돌아갈 표시(work_from·work_trashed)만 지운다.
-- 업무 자료 폴더를 지울 때 함께 노트 휴지통에 들어간 노트는 노트 휴지통에 그대로 있다(휴지통에서 되살림). 업무 자료 폴더 표는 한 줄도 바뀌지 않았다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_library_folders, public.app_note_folders, public.app_notes in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261214090000' and name = 'work_notes_mirror') <> 1 then
    raise exception 'WORK_NOTES_MIRROR_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop trigger if exists app_work_note_library_ins on public.app_library_folders;
drop trigger if exists app_work_note_library_upd on public.app_library_folders;
drop trigger if exists app_work_note_library_del on public.app_library_folders;
drop trigger if exists app_work_note_root on public.app_note_folders;
drop trigger if exists app_work_note_folder_insert_guard on public.app_note_folders;
drop trigger if exists app_work_note_mark_clear on public.app_notes;

-- 표시 풀기(서버 쓰기 표시를 걸어 기록 폴더 지킴이가 받게 한다 — 같은 거래 안에서만 있고 끝에 지운다).
insert into public.app_record_note_sync_marks (tx) values (txid_current()) on conflict (tx) do nothing;
update public.app_note_folders set record_role = null, record_ref = null where record_role in ('work_root', 'work');
update public.app_notes set metadata = metadata - 'work_from' - 'work_trashed' where metadata ? 'work_from' or metadata ? 'work_trashed';
delete from public.app_record_note_sync_marks where tx = txid_current();

create or replace function private.app_record_note_folder_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.app_record_note_syncing() or old.record_role is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' or new.name is distinct from old.name or new.parent_id is distinct from old.parent_id
     or new.record_role is distinct from old.record_role or new.record_ref is distinct from old.record_ref
     or new.workspace_id is distinct from old.workspace_id then
    raise exception 'RECORD_FOLDER_SERVER_PART: record folders follow their records' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke all on function private.app_record_note_folder_guard() from public, anon, authenticated, service_role;

drop function if exists public.app_note_work_folder_edit(uuid, text, text, uuid, integer, smallint, text, jsonb);
drop function if exists public.app_library_folder_note_count(uuid);
drop function if exists public.app_library_folder_trash(uuid, text);
drop function if exists public.app_note_work_root_set(uuid, boolean);
drop function if exists private.app_work_note_trash(uuid, text);
drop function if exists private.app_work_note_mark_clear();
drop function if exists private.app_work_note_folder_insert_guard();
drop function if exists private.app_work_note_on_root();
drop function if exists private.app_work_note_on_library();
drop function if exists private.app_work_note_sync(uuid);
drop function if exists private.app_work_note_apply(uuid);

drop table if exists public.app_work_note_pending;
drop table if exists public.app_work_note_trash_marks;

drop index if exists public.app_note_folders_work_root_unique;
drop index if exists public.app_note_folders_work_ref_unique;
alter table public.app_note_folders
  drop constraint app_note_folders_record_shape_check,
  add constraint app_note_folders_record_shape_check check (
    (record_role is null and record_ref is null)
    or (record_role in ('org_root', 'report_root') and record_ref is null)
    or (record_role = 'area' and record_ref is not null));

delete from supabase_migrations.schema_migrations where version = '20261214090000' and name = 'work_notes_mirror';
commit;
