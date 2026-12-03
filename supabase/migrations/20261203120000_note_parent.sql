begin;
-- NOTE-하위노트 ①(DB): 노트 안에 노트 넣기(사용자 요청 2026-12-03 "노트 안에 노트 넣기"). 설계: docs/design/note-as-record.md 2절 원칙 4번·5절 '상위 노트'.
-- 바꾸는 것: 기존 표 app_notes에
--  · 새 칸 parent_note_id: 이 노트가 어느 노트 안의 하위 노트인지(상위 노트 id). 비어 있으면 지금 모양 그대로(최상위).
--    상위 노트가 영구 삭제되면 비움(on delete set null — 하위 노트는 지워지지 않고 최상위로 남는다). 휴지통은 표시만이라 칸을 그대로 둔다(되살리면 제자리).
--  · 자기 자신을 상위로 못 둔다(검사 app_notes_parent_not_self).
--  · 색인 app_notes_parent_idx(상위 노트별 하위 노트 목록).
--  · 입력 길목 트리거 app_notes_parent_guard(함수 private.app_note_parent_guard): 상위 노트는 같은 작업공간의 휴지통 밖 노트(종류 note)여야 하고,
--    하위 노트도 종류 note여야 하며, 순환(내 아래 노트를 내 상위로)과 깊이 10단계 초과를 거절한다. 다른 작업공간 노트 id를 적으면 거절한다.
--    서버 키(service_role)로 쓸 때도 같은 검사가 돈다(함수가 작업공간 id를 직접 비교).
-- 기존 행: 한 줄도 바꾸지 않는다. 기존 정책(notes_owner_all·app_notes_trash_hidden)·권한·휴지통 트리거는 그대로(권한은 표 단위 authenticated 그대로라 새 칸에도 같은 owner 정책이 걸림).
-- 앞 단계: 20261026100000_trash_notes_db 기록이 있어야 한다. 적용은 승인형 DB workflow 확장 규칙(새 칸·새 함수·이번 함수 트리거)으로만 한다(이 브랜치는 적용 직전 정지).
-- 짝: docs/20261203120000_note_parent.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261203120000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261026100000' and name = 'trash_notes_db') <> 1
     or to_regclass('public.app_notes') is null
     or to_regprocedure('private.app_note_parent_guard()') is not null
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_notes') and attname = 'parent_note_id' and not attisdropped)
     or exists (select 1 from pg_trigger where tgrelid = to_regclass('public.app_notes') and tgname = 'app_notes_parent_guard')
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname in ('id', 'workspace_id') and atttypid = 'uuid'::regtype) or (attname = 'kind' and atttypid = 'text'::regtype)
              or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 4
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_notes') and polname = 'notes_owner_all' and polpermissive) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_notes') and polname = 'app_notes_trash_hidden' and not polpermissive) <> 1
     or (select count(*) from pg_class where oid = to_regclass('public.app_notes') and relrowsecurity and not relforcerowsecurity) <> 1
     or not has_table_privilege('authenticated', 'public.app_notes', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_notes')) <> 1 then
    raise exception 'NOTE_PARENT_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_notes add column parent_note_id uuid references public.app_notes(id) on delete set null;
alter table public.app_notes add constraint app_notes_parent_not_self check (parent_note_id is null or parent_note_id <> id);
create index app_notes_parent_idx on public.app_notes (parent_note_id) where parent_note_id is not null;

create function private.app_note_parent_guard()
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

create trigger app_notes_parent_guard
before insert or update of parent_note_id on public.app_notes
for each row execute function private.app_note_parent_guard();

-- 사후 확인: 칸·검사·색인·트리거가 정확히 하나씩, 함수는 DEFINER·search_path 고정·실행권 없음, 기존 정책 2개 그대로, anon 권한 없음. 다르면 전체 취소.
do $$
declare t regclass := 'public.app_notes'::regclass;
begin
  if (select count(*) from pg_attribute where attrelid = t and attname = 'parent_note_id' and atttypid = 'uuid'::regtype and not attnotnull and not attisdropped) <> 1
     or (select count(*) from pg_constraint where conrelid = t and conname = 'app_notes_parent_not_self' and contype = 'c') <> 1
     or (select count(*) from pg_constraint where conrelid = t and contype = 'f' and confrelid = t and confdeltype = 'n') <> 1
     or to_regclass('public.app_notes_parent_idx') is null
     or (select count(*) from pg_trigger where tgrelid = t and tgname = 'app_notes_parent_guard' and tgenabled = 'O') <> 1
     or (select count(*) from pg_proc p where p.oid = to_regprocedure('private.app_note_parent_guard()') and p.prosecdef
         and p.proconfig = array['search_path=""']
         and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) <> 1
     or (select count(*) from pg_policy where polrelid = t) <> 2
     or has_table_privilege('anon', t, 'select,insert,update,delete')
     or not (select relrowsecurity from pg_class where oid = t) then
    raise exception 'NOTE_PARENT_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261203120000', 'note_parent', array['NOTE-하위노트: app_notes parent_note_id (sub-note), same-workspace live-note guard trigger, no cycles, depth 10']);
commit;
