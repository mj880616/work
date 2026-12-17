begin;
-- SAVEDWRITE ① DB(요청 #4607, 설계 docs/design/saved-write.md 3절 E1, 사용자 결정 12/17 "전부 추천대로"): 저장한 글 목록에 내가 직접 쓴 글을 넣는다.
-- 제목·본문은 노트(app_notes)가 원본이고, 저장한 글 줄(app_reading_items)은 그 노트 한 장을 가리키는 목록 자리(읽음·사업영역·폴더·메모)만 맡는다.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"(확장 규칙)으로만 한다. 이 브랜치는 적용 직전 정지. 순서: 이 DB 적용 → 화면 PR(SAVEDWRITE ②).
--
-- 무엇:
--  1) 칸 note_id(→ app_notes, 노트를 영구 삭제하면 이 줄도 함께 지움) 추가. 노트 한 장에 줄 하나(부분 고유 색인).
--  2) url 칸의 NOT NULL을 푼다. 대신 새 검사 app_reading_items_note_shape_check가 모양을 묶는다:
--     노트 줄(origin 'note') = note_id 있음 · url 없음 · 원래 글 연결 없음 · 원문 사본 없음. 그 밖의 줄 = note_id 없음 · url 있음(지금과 같음).
--     주소 모양 검사(app_reading_items_url_check)·같은 주소 한 줄 제약은 그대로(빈 주소는 둘 다 통과·겹치지 않음).
--  3) origin 검사(app_reading_items_origin_check)를 지우고 같은 이름으로 'note'를 더해 다시 만든다.
--  4) public.app_reading_add_note(uuid) — authenticated만(DEFINER, search_path 빈칸): 내 노트 한 장을 저장한 글 줄로 넣는다.
--     서버 검사: 그 노트가 있고 · 종류 note · 휴지통 아님 · 그 노트 작업공간의 주인(private.app_is_workspace_owner). 하나라도 아니면 같은 오류(42501)로 거절
--     (남의 작업공간 노트가 있는지조차 알려 주지 않음). 줄은 노트와 같은 작업공간에만 생긴다(작업공간을 화면이 넘기지 않음).
--     이미 그 노트의 줄이 있으면 새 줄 없이 그 줄(휴지통이면 되살림). 새 줄은 읽음 상태. 돌려주는 값은 줄 id·저장 시각·새로 만듦 여부뿐(내용 없음).
-- 권한: 새 칸(note_id)·origin에 화면 넣기·고치기 권한을 주지 않는다 — 노트 줄은 4)로만 생긴다(같은 작업공간 검사가 서버 한 곳).
--   기존 표 권한·정책·트리거·RLS 그대로. 새 함수 실행권은 authenticated만, anon·PUBLIC·service_role 없음. 공유(app_collab_*)·운영자 허용 표 대상 아님.
-- 휴지통: 노트 줄도 원래 글 연결이 없으므로 기존 가로채기(20261213100000)가 [삭제]를 휴지통으로 보낸다. 같은 주소 다시 넣기 트리거는 url이 비면 아무것도 안 함.
-- 안 하는 것: 기존 줄 변경, 노트 표 변경, 찾기 함수 변경(직접 쓴 글은 노트 찾기로 찾힌다), rtw_* 객체.
-- 되돌리기: docs/20261217130000_reading_note.rollback.sql(SQL Editor 전용 — 노트 줄이 하나도 없을 때만).
-- 짝: docs/20261217130000_reading_note.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
-- 확인과 바꾸기 사이에 다른 저장이 끼어들지 않게 쓰기만 잠근다(읽기는 그대로).
lock table public.app_reading_items in share row exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217130000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261213100000' and name = 'reading_trash') <> 1
     or to_regclass('public.app_reading_items') is null
     or to_regclass('public.app_notes') is null
     -- 새 칸·검사·색인·함수가 아직 없어야 한다.
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_reading_items') and attname = 'note_id' and not attisdropped)
     or exists (select 1 from pg_constraint where conrelid = to_regclass('public.app_reading_items')
         and conname in ('app_reading_items_note_shape_check', 'app_reading_items_note_fkey'))
     or to_regclass('public.app_reading_items_note_unique') is not null
     or to_regprocedure('public.app_reading_add_note(uuid)') is not null
     -- 지금 모양: url NOT NULL, origin 검사는 세 값, 주소 모양 검사 있음.
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_reading_items') and attname = 'url'
         and atttypid = 'text'::regtype and attnotnull and not attisdropped)
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_reading_items') and conname = 'app_reading_items_origin_check'
         and contype = 'c' and pg_get_constraintdef(oid) = 'CHECK ((origin = ANY (ARRAY[''direct''::text, ''news''::text, ''outside''::text])))') <> 1
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_reading_items') and conname = 'app_reading_items_url_check' and contype = 'c') <> 1
     -- 쓰는 칸이 있어야 한다.
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_reading_items') and not attisdropped
         and attname in ('id', 'workspace_id', 'url', 'origin', 'saved_at', 'read_at', 'body', 'news_article_id', 'outside_article_id', 'deleted_at')) <> 10
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname in ('id', 'workspace_id') and atttypid = 'uuid'::regtype) or (attname = 'kind' and atttypid = 'text'::regtype)
           or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 4
     -- RLS 켜짐·force 꺼짐, 정책은 주인 허용 하나 + 휴지통 숨김(restrictive) 하나. anon·service_role 표 권한 없음.
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_reading_items') and relrowsecurity and not relforcerowsecurity)
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_reading_items')) <> 2
     or not exists (select 1 from pg_policy where polrelid = to_regclass('public.app_reading_items') and polname = 'reading_items_owner_all'
         and polpermissive and polroles = array['authenticated'::regrole::oid])
     or not exists (select 1 from pg_policy where polrelid = to_regclass('public.app_reading_items') and polname = 'app_reading_items_trash_hidden'
         and not polpermissive)
     or exists (select 1 from pg_class where oid = to_regclass('public.app_reading_items') and coalesce(relacl::text ~ '(^|[{,])(anon|service_role)?=', false))
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     -- 적용하는 역할이 이 표의 소유자이거나 RLS를 건너뛴다(새 함수의 소유자가 된다).
     or not exists (select 1 from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_reading_items')) then
    raise exception 'READING_NOTE_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- 1)·2)·3) 칸·검사.
alter table public.app_reading_items add column note_id uuid;
alter table public.app_reading_items
  add constraint app_reading_items_note_fkey foreign key (note_id) references public.app_notes(id) on delete cascade;
alter table public.app_reading_items alter column url drop not null;
alter table public.app_reading_items drop constraint app_reading_items_origin_check;
alter table public.app_reading_items
  add constraint app_reading_items_origin_check check (origin in ('direct', 'news', 'outside', 'note'));
alter table public.app_reading_items
  add constraint app_reading_items_note_shape_check check (
    ((origin = 'note') = (note_id is not null))
    and ((note_id is null) = (url is not null))
    and (note_id is null or (news_article_id is null and outside_article_id is null and body is null)));
create unique index app_reading_items_note_unique on public.app_reading_items(note_id) where note_id is not null;

-- 4) 내 노트 한 장을 저장한 글 줄로.
create function public.app_reading_add_note(p_note_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note record;
  v_row record;
  v_created boolean := false;
begin
  select n.workspace_id, n.kind, n.deleted_at into v_note from public.app_notes n where n.id = p_note_id;
  if p_note_id is null or not found or v_note.kind is distinct from 'note' or v_note.deleted_at is not null
     or not private.app_is_workspace_owner(v_note.workspace_id) then
    raise exception 'READING_NOTE_NOT_ALLOWED' using errcode = '42501';
  end if;
  select r.id, r.saved_at, r.deleted_at into v_row from public.app_reading_items r where r.note_id = p_note_id;
  if found then
    if v_row.deleted_at is not null then
      update public.app_reading_items set deleted_at = null, updated_at = pg_catalog.now() where id = v_row.id;
    end if;
  else
    insert into public.app_reading_items (workspace_id, origin, note_id, url, read_at)
    values (v_note.workspace_id, 'note', p_note_id, null, pg_catalog.now())
    returning id, saved_at into v_row;
    v_created := true;
  end if;
  return pg_catalog.jsonb_build_object('id', v_row.id, 'saved_at', v_row.saved_at, 'created', v_created);
end
$$;
revoke all on function public.app_reading_add_note(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_reading_add_note(uuid) to authenticated;

-- 사후 확인은 짝 postcheck(읽기 전용)로 한다.
insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261217130000', 'reading_note', array['SAVEDWRITE 1 saved posts written by me: app_reading_items adds note_id (FK to app_notes on delete cascade, one row per note), url may be empty only for note rows (shape check), origin check adds note; new definer public.app_reading_add_note(uuid) for authenticated only checks the note is a live note in a workspace the caller owns; no column grant, no policy, trigger or existing row change']);
commit;
