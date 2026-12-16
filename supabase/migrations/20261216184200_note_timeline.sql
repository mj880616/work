begin;
-- X2-1 식물 성장 기록 = 공용 노트 기록(타임라인) 표(요청 #4187, 설계 docs/design/note-timeline.md 4절·docs/design/plants.md 3-4·9절 ②,
--   사용자 결정 2026-12-13 '식물 하나 = 노트 한 장 + 칸'(plants.md 8절 2번 가) · 2026-12-16 가상 사이트 '전부 추천으로' — C① 날짜 머리 + 사진 크게).
-- 식물 개체는 이미 있는 노트 한 장(+ 폴더 칸 세트 '식물' 틀: 번호(자동)·종류·심은 때·장소·상태), 장소는 그 노트의 고르기 칸이라
--   새 표를 만들지 않는다(같은 목적의 표를 두 번 만들지 않음, AGENTS 4절). 새로 필요한 저장은 '날짜마다 쌓이는 기록' 하나뿐이다.
-- 무엇:
--  1) public.app_note_timeline : 줄 하나 = 기록 한 덩어리(날짜 + 사진 여러 장 + 코멘트 + 아이콘 + 숫자). 끝점은 노트 하나(note_id).
--     - workspace_id는 클라이언트가 보내지 못한다(넣기 칸 권한 없음). 넣기 전 트리거가 그 노트의 작업공간으로 채운다.
--     - 노트가 내 것이 아니거나(RLS로 안 보임) 휴지통에 있으면 거절(NOTE_TIMELINE_NOTE).
--     - 날짜는 서울 오늘 뒤면 거절(NOTE_TIMELINE_DAY). 사진은 그 노트 첨부(attachments)의 drive_file_id만(NOTE_TIMELINE_PHOTO).
--     - 노트 하나에 휴지통 빼고 3,000줄까지(NOTE_TIMELINE_LIMIT).
--     - 고칠 때 updated_at 서버 시각, version 1 올림(화면은 'where version = 본 판'으로 판 확인).
--     - 지우기 권한 없음: 삭제 = deleted_at(휴지통). 노트를 완전히 지우면 외래 키로 함께 사라진다.
--     - source(app/claude)는 서버 기본값 app — 넣기·고치기 칸 권한 없음(Claude 연결 쓰기 도구는 다음 PR에서 따로).
--  2) public.app_note_folders에 칸 1개 timeline_def jsonb null(폴더마다 '기록' 켜기 + 아이콘 묶음). 쓰기는 새 함수 하나만:
--     public.app_note_folder_set_timeline_def(p_id uuid, p_def jsonb) -> jsonb {ok, id, timeline_def}
--     (SECURITY DEFINER·빈 search_path·authenticated만 실행, 그 폴더 작업공간 주인일 때만 그 한 칸을 바꿈 — app_note_folder_set_props_def와 같은 방식.)
--     모양: {on 참거짓, marks [{key ^[a-z][a-z0-9_]{0,23}$, icon 1~8자, label 1~20자, unit? 1~8자(숫자 아이콘), num? 참, warn? 참, hidden? 참}] 20개까지·
--     열쇠 겹침 없음·숨기지 않은 숫자 아이콘 3개까지, summary? {start: 1~20자}}. 설계 4-2는 props_def 안 'timeline' 칸이었으나 props_def는 배열이라
--     옆 칸으로 둔다(앞 판 함수·검사를 건드리지 않음).
--  3) 함수 private.app_note_timeline_shape_ok(text[], jsonb, jsonb)(INVOKER, 표를 읽지 않음) — 표 검사가 부르는 모양 검사.
--     트리거 함수 private.app_note_timeline_before()(INVOKER — 넣는 사람의 권한·RLS 그대로 노트를 읽음).
-- 권한: 새 표 RLS 켬, authenticated 정책 하나(작업공간 주인 private.app_is_workspace_owner), 칸 단위 넣기·고치기. anon·PUBLIC·service_role 없음.
--   공유(app_collab_*)·운영자 화면으로 열리지 않는다.
-- 안 하는 것: 기존 표 줄·정책·표 권한·트리거·함수 변경, rtw_* 객체, 확장.
-- 짝: docs/20261216184200_note_timeline.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261216184200')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261211080000' and name = 'note_properties') <> 1
     or to_regclass('public.app_notes') is null
     or to_regclass('public.app_note_folders') is null
     or to_regclass('public.app_note_timeline') is not null
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_notes') and attname = 'attachments' and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_notes') and attname = 'deleted_at' and not attisdropped)
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_note_folders') and attname = 'timeline_def' and not attisdropped)
     or to_regprocedure('public.app_note_folder_set_timeline_def(uuid,jsonb)') is not null
     or to_regprocedure('private.app_note_timeline_shape_ok(text[],jsonb,jsonb)') is not null
     or to_regprocedure('private.app_note_timeline_before()') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_notes') and relrowsecurity)
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_note_folders') and relrowsecurity) then
    raise exception 'NOTE_TIMELINE_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 기록 줄 모양 검사(표 검사에서 부름, 표를 읽지 않음).
create function private.app_note_timeline_shape_ok(p_marks text[], p_nums jsonb, p_photos jsonb)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  k text;
  seen text[] := '{}';
  num numeric;
begin
  if p_marks is null or pg_catalog.cardinality(p_marks) > 8 then
    return false;
  end if;
  foreach k in array p_marks loop
    if k is null or k !~ '^[a-z][a-z0-9_]{0,23}$' or k = any (seen) then
      return false;
    end if;
    seen := seen || k;
  end loop;
  if p_nums is null or pg_catalog.jsonb_typeof(p_nums) <> 'object' then
    return false;
  end if;
  if (select count(*) from pg_catalog.jsonb_object_keys(p_nums)) > 3 then
    return false;
  end if;
  for k in select x from pg_catalog.jsonb_object_keys(p_nums) as o(x) loop
    if not (k = any (p_marks)) or pg_catalog.jsonb_typeof(p_nums -> k) <> 'number' then
      return false;
    end if;
    num := (p_nums ->> k)::numeric;
    if num < -1000000000 or num > 1000000000 then
      return false;
    end if;
  end loop;
  if p_photos is null or pg_catalog.jsonb_typeof(p_photos) <> 'array' or pg_catalog.jsonb_array_length(p_photos) > 20 then
    return false;
  end if;
  seen := '{}';
  for k in select case when pg_catalog.jsonb_typeof(x) = 'string' then x #>> '{}' end from pg_catalog.jsonb_array_elements(p_photos) as e(x) loop
    if k is null or k !~ '^[A-Za-z0-9_-]{1,255}$' or k = any (seen) then
      return false;
    end if;
    seen := seen || k;
  end loop;
  return true;
end
$$;
revoke all on function private.app_note_timeline_shape_ok(text[], jsonb, jsonb) from public, anon, service_role;
grant execute on function private.app_note_timeline_shape_ok(text[], jsonb, jsonb) to authenticated;

-- 1) 기록 표.
create table public.app_note_timeline (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  note_id uuid not null references public.app_notes(id) on delete cascade,
  day date not null,
  marks text[] not null default '{}'::text[],
  nums jsonb not null default '{}'::jsonb,
  memo text,
  photo_files jsonb not null default '[]'::jsonb,
  source text not null default 'app',
  version integer not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_note_timeline_pkey primary key (id),
  constraint app_note_timeline_shape_check check (private.app_note_timeline_shape_ok(marks, nums, photo_files)),
  constraint app_note_timeline_memo_check check (memo is null or (char_length(memo) between 1 and 1000 and memo !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')),
  constraint app_note_timeline_source_check check (source in ('app', 'claude')),
  constraint app_note_timeline_version_check check (version between 1 and 1000000000),
  constraint app_note_timeline_day_check check (day between date '2000-01-01' and date '2100-12-31')
);
create index app_note_timeline_note_day_idx on public.app_note_timeline (note_id, day desc) where deleted_at is null;
create index app_note_timeline_ws_day_idx on public.app_note_timeline (workspace_id, day);
create index app_note_timeline_trash_idx on public.app_note_timeline (workspace_id, deleted_at) where deleted_at is not null;

-- 넣을 때: 노트에서 작업공간을 채우고(클라이언트 값 안 믿음), 노트가 보이지 않거나 휴지통이면 거절, 날짜·사진·상한 검사.
-- 고칠 때: 날짜·사진 다시 검사, updated_at 서버 시각, version + 1. INVOKER: 넣는 사람의 권한·RLS 그대로 노트를 읽는다.
create function private.app_note_timeline_before()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n_ws uuid;
  n_att jsonb;
  n_del timestamptz;
  f text;
begin
  select n.workspace_id, n.attachments, n.deleted_at into n_ws, n_att, n_del
    from public.app_notes n where n.id = new.note_id;
  if n_ws is null or n_del is not null then
    raise exception using errcode = '42501', message = 'NOTE_TIMELINE_NOTE';
  end if;
  if tg_op = 'INSERT' then
    new.workspace_id := n_ws;
    if (select count(*) from public.app_note_timeline t where t.note_id = new.note_id and t.deleted_at is null) >= 3000 then
      raise exception using errcode = '23514', message = 'NOTE_TIMELINE_LIMIT';
    end if;
  else
    new.updated_at := pg_catalog.now();
    new.version := old.version + 1;
  end if;
  if new.day > (pg_catalog.now() at time zone 'Asia/Seoul')::date then
    raise exception using errcode = '23514', message = 'NOTE_TIMELINE_DAY';
  end if;
  -- 모양이 틀린 사진 칸은 여기서 넘기고 표 검사(app_note_timeline_shape_check)가 거절한다.
  if pg_catalog.jsonb_typeof(new.photo_files) = 'array' and (tg_op = 'INSERT' or new.photo_files is distinct from old.photo_files) then
    for f in select x #>> '{}' from pg_catalog.jsonb_array_elements(new.photo_files) as e(x) loop
      if not exists (select 1 from pg_catalog.jsonb_array_elements(coalesce(n_att, '[]'::jsonb)) as a(v)
                      where pg_catalog.jsonb_typeof(a.v) = 'object' and (a.v ->> 'drive_file_id') = f) then
        raise exception using errcode = '23514', message = 'NOTE_TIMELINE_PHOTO';
      end if;
    end loop;
  end if;
  return new;
end
$$;
revoke all on function private.app_note_timeline_before() from public, anon, authenticated, service_role;

create trigger app_note_timeline_before
before insert or update on public.app_note_timeline
for each row execute function private.app_note_timeline_before();

alter table public.app_note_timeline enable row level security;
revoke all on table public.app_note_timeline from public, anon, authenticated, service_role;
grant select on table public.app_note_timeline to authenticated;
grant insert (note_id, day, marks, nums, memo, photo_files) on table public.app_note_timeline to authenticated;
grant update (day, marks, nums, memo, photo_files, deleted_at) on table public.app_note_timeline to authenticated;

create policy note_timeline_owner_all on public.app_note_timeline for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

-- 2) 폴더 기록 켜기·아이콘 묶음.
alter table public.app_note_folders add column timeline_def jsonb;
alter table public.app_note_folders add constraint app_note_folders_timeline_def_check check (
  timeline_def is null or (pg_catalog.jsonb_typeof(timeline_def) = 'object' and pg_catalog.octet_length(timeline_def::text) <= 8192));

create function public.app_note_folder_set_timeline_def(p_id uuid, p_def jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid;
  item jsonb;
  keys text[] := '{}';
  nums int := 0;
begin
  if p_id is null or (p_def is not null and (pg_catalog.jsonb_typeof(p_def) <> 'object'
       or pg_catalog.octet_length(p_def::text) > 8192
       or exists (select 1 from pg_catalog.jsonb_object_keys(p_def) k where k not in ('on', 'marks', 'summary'))
       or pg_catalog.jsonb_typeof(p_def -> 'on') is distinct from 'boolean'
       or pg_catalog.jsonb_typeof(p_def -> 'marks') is distinct from 'array'
       or pg_catalog.jsonb_array_length(p_def -> 'marks') > 20
       or (p_def ? 'summary' and (pg_catalog.jsonb_typeof(p_def -> 'summary') <> 'object'
            or exists (select 1 from pg_catalog.jsonb_object_keys(p_def -> 'summary') k where k <> 'start')
            or pg_catalog.jsonb_typeof(p_def -> 'summary' -> 'start') is distinct from 'string'
            or pg_catalog.char_length(pg_catalog.btrim(p_def -> 'summary' ->> 'start')) not between 1 and 20)))) then
    raise exception using errcode = '22023', message = 'NOTE_FOLDER_TIMELINE_ARGS';
  end if;
  select f.workspace_id into ws from public.app_note_folders f where f.id = p_id;
  if ws is null or not private.app_is_workspace_owner(ws) then
    raise exception using errcode = '42501', message = 'NOTE_FOLDER_TIMELINE_FORBIDDEN';
  end if;
  if p_def is not null then
    for item in select e from pg_catalog.jsonb_array_elements(p_def -> 'marks') e loop
      if pg_catalog.jsonb_typeof(item) <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(item) k where k not in ('key', 'icon', 'label', 'unit', 'num', 'warn', 'hidden'))
         or pg_catalog.jsonb_typeof(item -> 'key') is distinct from 'string' or (item ->> 'key') !~ '^[a-z][a-z0-9_]{0,23}$'
         or (item ->> 'key') = any (keys)
         or pg_catalog.jsonb_typeof(item -> 'icon') is distinct from 'string'
         or pg_catalog.char_length(pg_catalog.btrim(item ->> 'icon')) not between 1 and 8
         or pg_catalog.jsonb_typeof(item -> 'label') is distinct from 'string'
         or pg_catalog.char_length(pg_catalog.btrim(item ->> 'label')) not between 1 and 20
         or (item ? 'unit' and (pg_catalog.jsonb_typeof(item -> 'unit') <> 'string'
              or pg_catalog.char_length(pg_catalog.btrim(item ->> 'unit')) not between 1 and 8 or not (item ? 'num')))
         or (item ? 'num' and item -> 'num' <> 'true'::jsonb)
         or (item ? 'warn' and item -> 'warn' <> 'true'::jsonb)
         or (item ? 'hidden' and item -> 'hidden' <> 'true'::jsonb)
         or ((item ->> 'icon') || (item ->> 'label') || coalesce(item ->> 'unit', '')) ~ '[\x01-\x1f\x7f]' then
        raise exception using errcode = '22023', message = 'NOTE_FOLDER_TIMELINE_ARGS';
      end if;
      keys := keys || (item ->> 'key');
      if item ? 'num' and not (item ? 'hidden') then
        nums := nums + 1;
      end if;
    end loop;
    if nums > 3 then
      raise exception using errcode = '22023', message = 'NOTE_FOLDER_TIMELINE_ARGS';
    end if;
  end if;
  update public.app_note_folders f set timeline_def = p_def where f.id = p_id and f.workspace_id = ws;
  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'timeline_def', p_def);
end
$$;
revoke all on function public.app_note_folder_set_timeline_def(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_note_folder_set_timeline_def(uuid, jsonb) to authenticated;

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.app_note_timeline'::regclass)
     or has_table_privilege('anon', 'public.app_note_timeline', 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('anon', 'public.app_note_timeline', 'select,insert,update,references')
     or has_table_privilege('service_role', 'public.app_note_timeline', 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('service_role', 'public.app_note_timeline', 'select,insert,update,references')
     or not has_table_privilege('authenticated', 'public.app_note_timeline', 'select')
     or has_table_privilege('authenticated', 'public.app_note_timeline', 'insert,update,delete,truncate,references,trigger')
     or has_column_privilege('authenticated', 'public.app_note_timeline', 'workspace_id', 'insert')
     or has_column_privilege('authenticated', 'public.app_note_timeline', 'source', 'insert')
     or has_column_privilege('authenticated', 'public.app_note_timeline', 'note_id', 'update')
     or has_column_privilege('authenticated', 'public.app_note_timeline', 'version', 'update')
     or has_column_privilege('authenticated', 'public.app_note_timeline', 'updated_at', 'update')
     or (select count(*) from pg_policy where polrelid = 'public.app_note_timeline'::regclass) <> 1
     or exists (select 1 from pg_policy where polrelid = 'public.app_note_timeline'::regclass and not (polroles = array[to_regrole('authenticated')::oid]))
     or (select count(*) from pg_proc where oid in (to_regprocedure('private.app_note_timeline_shape_ok(text[],jsonb,jsonb)'),
           to_regprocedure('private.app_note_timeline_before()'))
         and not prosecdef and proconfig = array['search_path=""'] and not has_function_privilege('anon', oid, 'execute')
         and not has_function_privilege('service_role', oid, 'execute')) <> 2
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_note_folder_set_timeline_def(uuid,jsonb)')
           and prosecdef and proconfig = array['search_path=""'])
     or not has_function_privilege('authenticated', 'public.app_note_folder_set_timeline_def(uuid,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.app_note_folder_set_timeline_def(uuid,jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_note_folder_set_timeline_def(uuid,jsonb)', 'execute')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'timeline_def', 'insert,update')
     or (select count(*) from pg_trigger where tgenabled = 'O' and tgname = 'app_note_timeline_before'
           and tgrelid = 'public.app_note_timeline'::regclass) <> 1 then
    raise exception 'NOTE_TIMELINE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261216184200', 'note_timeline', array['X2-1 note timeline (plants growth records, request 4187): new table app_note_timeline (owner RLS, column grants, workspace filled from the note by an invoker before trigger, note must be visible and not in trash, day not after Seoul today, photos must be attachments of that note, 3000 rows per note, version bump on update, no delete = trash via deleted_at, source server default) + private.app_note_timeline_shape_ok (invoker shape check) + app_note_folders.timeline_def jsonb (object, 8KB) written only by SECURITY DEFINER app_note_folder_set_timeline_def(uuid,jsonb) (empty search_path, authenticated only, folder owner only). No anon/PUBLIC/service_role.']);
commit;
