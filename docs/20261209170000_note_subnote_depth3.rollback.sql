begin;
-- 20261209170000_note_subnote_depth3의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 함수 다시 만들기·트리거 삭제를 받지 않는다).
-- 입력 길목 함수를 앞 판(20261203120000, 깊이 10단계·옮길 때 아래 높이 검사 없음)으로 되돌리고, 휴지통 함께 넣기 트리거·함수와 이번 기록 1행을 지운다.
-- 노트 행·상위 노트 칸·휴지통 표시는 건드리지 않는다(이미 함께 휴지통에 든 하위 노트는 휴지통에 그대로 — 휴지통 화면에서 하나씩 되살린다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261209170000' and name = 'note_subnote_depth3') <> 1 then
    raise exception 'NOTE_DEPTH3_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop trigger if exists app_notes_trash_cascade on public.app_notes;
drop function if exists private.app_note_trash_cascade();

create or replace function private.app_note_parent_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
  v_id uuid;
  v_depth integer := 0;
begin
  if new.parent_note_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.parent_note_id is not distinct from old.parent_note_id then
    return new;
  end if;
  if new.kind <> 'note' then
    raise exception 'NOTE_PARENT_KIND: only notes can be sub-notes' using errcode = '23514';
  end if;
  select n.workspace_id, n.kind, n.deleted_at into p from public.app_notes n where n.id = new.parent_note_id;
  if not found or p.workspace_id <> new.workspace_id or p.kind <> 'note' or p.deleted_at is not null then
    raise exception 'NOTE_PARENT_INVALID: parent must be a live note in the same workspace' using errcode = '23514';
  end if;
  v_id := new.parent_note_id;
  while v_id is not null loop
    if v_id = new.id then
      raise exception 'NOTE_PARENT_CYCLE: a note cannot sit under its own sub-note' using errcode = '23514';
    end if;
    v_depth := v_depth + 1;
    if v_depth > 10 then
      raise exception 'NOTE_PARENT_DEPTH: too many levels' using errcode = '23514';
    end if;
    select n.parent_note_id into v_id from public.app_notes n where n.id = v_id;
  end loop;
  return new;
end
$$;
revoke all on function private.app_note_parent_guard() from public, anon, authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20261209170000' and name = 'note_subnote_depth3';
commit;
