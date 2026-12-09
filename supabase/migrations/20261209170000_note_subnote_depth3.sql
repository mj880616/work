begin;
-- NT3 하위 노트 세 단계(사용자 결정 2026-12-09 "3단계까지 바로", 요청 #3640): 노트 › 하위 › 하위의 하위까지. 앞 단계 20261203120000_note_parent.
-- 바꾸는 것:
--  · 입력 길목 함수 private.app_note_parent_guard를 같은 이름·같은 모양(SECURITY DEFINER·search_path 고정·실행권 없음)으로 다시 만든다.
--    깊이 한도 10 → 3단계(맨 위 노트 = 1단계). 상위를 바꿀 때(옮기기) 이 노트 아래 하위 노트들의 높이까지 더해 3단계를 넘으면 거절한다.
--    같은 작업공간의 휴지통 밖 노트·종류 note·순환 금지 검사는 그대로(오류 이름도 그대로).
--  · 새 함수 private.app_note_trash_cascade + 새 트리거 app_notes_trash_cascade(deleted_at이 바뀔 때만):
--    노트를 휴지통에 넣으면 그 아래 하위 노트(휴지통 밖)도 같은 시각으로 휴지통에 넣고,
--    되살리면 같은 시각에 함께 들어간 하위 노트만 함께 되살린다(따로 먼저 지운 하위 노트는 휴지통에 그대로).
--    같은 작업공간·종류 note 행만 건드린다. 하위의 하위는 하위 노트 행에서 같은 트리거가 이어서 한다(서버가 세 단계로 막음).
-- 기존 행: 한 줄도 바꾸지 않는다(이미 세 단계보다 깊은 노트가 있어도 그대로 — 그 노트의 상위를 바꿀 때만 새 한도가 걸린다).
-- 기존 정책(notes_owner_all·app_notes_trash_hidden)·표 권한·휴지통 삭제 트리거·app_trash_* 함수는 그대로.
-- 짝: docs/20261209170000_note_subnote_depth3.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261209170000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261203120000' and name = 'note_parent') <> 1
     or to_regclass('public.app_notes') is null
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_note_parent_guard()') and prosecdef
         and length(prosrc) = 1185 and md5(prosrc) = '34ef379d314c57b4f96f26d75adbb2f9') <> 1
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_notes') and tgname = 'app_notes_parent_guard' and tgenabled = 'O') <> 1
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_notes') and tgname = 'app_notes_a_trash_before_delete' and tgenabled = 'O') <> 1
     or to_regprocedure('private.app_note_trash_cascade()') is not null
     or exists (select 1 from pg_trigger where tgrelid = to_regclass('public.app_notes') and tgname = 'app_notes_trash_cascade')
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_note_id') and atttypid = 'uuid'::regtype) or (attname = 'kind' and atttypid = 'text'::regtype)
              or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 5
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_notes')) <> 2
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_notes')) <> 1 then
    raise exception 'NOTE_DEPTH3_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create or replace function private.app_note_parent_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
  v_id uuid;
  v_above integer := 0;
  v_height integer := 0;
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
    v_above := v_above + 1;
    if v_above >= 3 then
      raise exception 'NOTE_PARENT_DEPTH: sub-notes go 3 levels deep at most' using errcode = '23514';
    end if;
    select n.parent_note_id into v_id from public.app_notes n where n.id = v_id;
  end loop;
  if tg_op = 'UPDATE' then
    with recursive below(id, h) as (
      select c.id, 1 from public.app_notes c where c.parent_note_id = new.id and c.id <> new.id
      union all
      select c.id, b.h + 1 from public.app_notes c join below b on c.parent_note_id = b.id where b.h < 3 and c.id <> new.id
    )
    select coalesce(max(h), 0) into v_height from below;
  end if;
  if v_above + 1 + v_height > 3 then
    raise exception 'NOTE_PARENT_DEPTH: sub-notes go 3 levels deep at most' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.app_note_parent_guard() from public, anon, authenticated, service_role;

create function private.app_note_trash_cascade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'note' or pg_catalog.pg_trigger_depth() > 8 then
    return null;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    update public.app_notes c set deleted_at = new.deleted_at
     where c.parent_note_id = new.id and c.workspace_id = new.workspace_id and c.kind = 'note' and c.deleted_at is null and c.id <> new.id;
  elsif old.deleted_at is not null and new.deleted_at is null then
    update public.app_notes c set deleted_at = null
     where c.parent_note_id = new.id and c.workspace_id = new.workspace_id and c.kind = 'note' and c.deleted_at = old.deleted_at and c.id <> new.id;
  end if;
  return null;
end
$$;
revoke all on function private.app_note_trash_cascade() from public, anon, authenticated, service_role;

create trigger app_notes_trash_cascade
after update of deleted_at on public.app_notes
for each row when (old.deleted_at is distinct from new.deleted_at)
execute function private.app_note_trash_cascade();

-- 사후 확인: 두 함수 DEFINER·search_path 고정·실행권 없음, 새 본문(3단계), 트리거 셋 켜짐, 정책 2개 그대로, anon 권한 없음. 다르면 전체 취소.
do $$
declare t regclass := 'public.app_notes'::regclass;
begin
  if (select count(*) from pg_proc p where p.oid in (to_regprocedure('private.app_note_parent_guard()'), to_regprocedure('private.app_note_trash_cascade()'))
        and p.prosecdef and p.proconfig = array['search_path=""']
        and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
        and not has_function_privilege('service_role', p.oid, 'execute')) <> 2
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_note_parent_guard()') and prosrc like '%v_above >= 3%' and prosrc like '%v_above + 1 + v_height > 3%') <> 1
     or (select count(*) from pg_trigger where tgrelid = t and tgname in ('app_notes_parent_guard', 'app_notes_trash_cascade', 'app_notes_a_trash_before_delete') and tgenabled = 'O') <> 3
     or (select count(*) from pg_policy where polrelid = t) <> 2
     or has_table_privilege('anon', t, 'select,insert,update,delete')
     or not (select relrowsecurity from pg_class where oid = t) then
    raise exception 'NOTE_DEPTH3_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261209170000', 'note_subnote_depth3', array['NT3: sub-notes 3 levels (guard incl. subtree height on move), trashing a note trashes its sub-notes and restore brings back those trashed with it']);
commit;
