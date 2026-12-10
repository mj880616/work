begin;
-- NOTE-관련숨기기(요청 #3639 ③, 사용자 결정 2026-12-11 가안): 노트 읽기 화면 '관련' 칸에서 맞지 않는 추천 줄을 ✕로 그 노트에서만 숨긴다.
-- 바꾸는 것: 새 표 1개(app_note_related_hidden)뿐. 기존 표·정책·권한·자료(app_notes·app_documents·화면 기억 view_prefs)는 한 줄도 바꾸지 않는다.
--  - 한 줄 = 이 노트(note_id)의 관련 칸에서 숨긴 노트 또는 자료 하나(target_kind 'note'|'document', target_id).
--  - 노트·자료 자체는 지우지 않는다(추천에서만 뺌). 다른 노트의 관련 칸은 그대로다.
--  - 노트를 영구 삭제하면 그 노트의 숨긴 줄도 함께 지워진다(on delete cascade). 숨긴 대상이 지워지면 줄은 남지만 화면이 읽을 때 무시한다(대상이 이미 없음).
-- 권한: owner만(private.app_is_workspace_owner). 넣을 때 이 노트와 숨길 노트·자료가 모두 같은 작업공간 것이어야 한다.
--   authenticated: 읽기·지우기, 넣기는 필요한 칸만(id·created_at은 서버가 정함). 고치기 없음. anon·PUBLIC·service_role 권한 없음.
--   공유(COLLAB) 함수는 이 표를 읽지 않는다(넓히지 않음). 함수·트리거 없음.
-- 짝: docs/20261211070000_note_related_hidden.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211070000')
     or to_regclass('public.app_note_related_hidden') is not null
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_notes') is null
     or to_regclass('public.app_documents') is null
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_notes') and attname = 'id'
         and atttypid = 'uuid'::regtype and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_notes') and attname = 'workspace_id'
         and atttypid = 'uuid'::regtype and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_notes') and attname = 'kind'
         and atttypid = 'text'::regtype and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_documents') and attname = 'id'
         and atttypid = 'uuid'::regtype and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_documents') and attname = 'workspace_id'
         and atttypid = 'uuid'::regtype and not attisdropped)
     or not exists (select 1 from pg_proc
         where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'NOTE_RELATED_HIDDEN_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create table public.app_note_related_hidden (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  note_id uuid not null references public.app_notes(id) on delete cascade,
  target_kind text not null,
  target_id uuid not null,
  created_at timestamptz not null default now(),
  constraint app_note_related_hidden_kind_check check (target_kind in ('note', 'document')),
  constraint app_note_related_hidden_self_check check (not (target_kind = 'note' and target_id = note_id)),
  constraint app_note_related_hidden_key unique (note_id, target_kind, target_id)
);
create index app_note_related_hidden_ws_idx on public.app_note_related_hidden(workspace_id);

-- 권한: 호스팅 기본 권한을 모두 걷어 낸다. authenticated: 읽기·지우기, 넣기는 필요한 칸만. 고치기 없음.
alter table public.app_note_related_hidden enable row level security;
revoke all on table public.app_note_related_hidden from public, anon, authenticated, service_role;
grant select, delete on table public.app_note_related_hidden to authenticated;
grant insert (workspace_id, note_id, target_kind, target_id) on table public.app_note_related_hidden to authenticated;

-- 이 노트는 같은 작업공간의 노트(kind=note), 숨길 대상은 같은 작업공간의 노트(kind=note) 또는 자료여야 한다.
-- 노트·자료 읽기는 그 표의 owner 정책을 그대로 따른다.
create policy note_related_hidden_owner_all on public.app_note_related_hidden for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (
    private.app_is_workspace_owner(workspace_id)
    and exists (
      select 1 from public.app_notes n
      where n.id = note_id and n.workspace_id = app_note_related_hidden.workspace_id and n.kind = 'note')
    and (
      (target_kind = 'note' and exists (
        select 1 from public.app_notes n
        where n.id = target_id and n.workspace_id = app_note_related_hidden.workspace_id and n.kind = 'note'))
      or (target_kind = 'document' and exists (
        select 1 from public.app_documents d
        where d.id = target_id and d.workspace_id = app_note_related_hidden.workspace_id))));

-- 사후 확인: RLS 켜짐, 정책 1개(authenticated만), anon·PUBLIC·service_role 권한 없음, 고치기 권한 없음. 다르면 전체 취소.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.app_note_related_hidden'::regclass)
     or exists (select 1 from pg_class where oid = 'public.app_note_related_hidden'::regclass
             and relacl::text ~ '(^|[{,])(anon|service_role)?=')
     or exists (select 1 from pg_attribute where attrelid = 'public.app_note_related_hidden'::regclass
             and attacl::text ~ '(^|[{,])(anon|service_role)?=')
     or has_table_privilege('anon', 'public.app_note_related_hidden', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('authenticated', 'public.app_note_related_hidden', 'update,truncate,references,trigger')
     or has_any_column_privilege('authenticated', 'public.app_note_related_hidden', 'update')
     or has_column_privilege('authenticated', 'public.app_note_related_hidden', 'id', 'insert')
     or has_column_privilege('authenticated', 'public.app_note_related_hidden', 'created_at', 'insert')
     or not has_column_privilege('authenticated', 'public.app_note_related_hidden', 'target_id', 'insert')
     or not has_table_privilege('authenticated', 'public.app_note_related_hidden', 'select,delete')
     or (select count(*) from pg_policy where polrelid = 'public.app_note_related_hidden'::regclass) <> 1
     or (select count(*) from pg_policy where polrelid = 'public.app_note_related_hidden'::regclass
         and polroles = array['authenticated'::regrole]::oid[]) <> 1
     or (select count(*) from public.app_note_related_hidden) <> 0 then
    raise exception 'NOTE_RELATED_HIDDEN_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211070000', 'note_related_hidden', array['NOTE-관련숨기기: app_note_related_hidden (owner RLS, note and target in same workspace, insert named columns/select/delete, no update)']);
commit;
