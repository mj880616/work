begin;
-- NTP-DB 노트 속성 칸(요청 #3640 '노트를 노션처럼' 중 속성·표·달력. 설계 docs/design/note-properties.md 6절, 사용자 결정 2026-12-11 '추천안 그대로').
-- 폴더마다 속성 칸 세트(하위 폴더는 화면이 물려받아 보임)를 두고, 노트마다 그 칸의 값을 서버에 남긴다(폰·PC 같음, 기기 저장 없음).
-- 무엇:
--  1) public.app_notes에 칸 1개: props jsonb null. 모양 {"p_xxxxxxxx": 값}. 검사 app_notes_props_check(표 검사, 모양만):
--     객체, 16KB 이하, 칸 id는 'p_' + 영숫자 8자, 값은 글(200자 이하)·숫자·참거짓·null만(배열·객체 거절).
--     칸 세트와 대조하지 않는다(폴더를 옮기면 맞지 않는 값이 '숨은 값'으로 남는 것이 정상, 설계 2-2).
--     쓰기는 지금 노트 표 권한(authenticated 표 단위 고치기, 정책 notes owner만) 그대로 — 새 권한 없음.
--     기록 노트 지킴이(app_record_note_guard)는 이 칸을 막지 않는다(기록 노트에도 사용자 속성을 더할 수 있음, 설계 6절).
--  2) public.app_note_folders에 칸 2개: props_def jsonb null(칸 세트, 배열), table_view jsonb null(표 설정, 객체).
--     검사 app_note_folders_props_def_check(배열·16KB 이하), app_note_folders_table_view_check(객체·8KB 이하).
--  3) 새 함수 2개(SECURITY DEFINER, 빈 search_path, PUBLIC·anon·service_role 실행권 없음, authenticated만):
--     public.app_note_folder_set_props_def(p_id uuid, p_def jsonb) -> jsonb {ok, id, props_def}
--     public.app_note_folder_set_table_view(p_id uuid, p_view jsonb) -> jsonb {ok, id, table_view}
--     - 그 폴더의 작업공간을 서버가 폴더 줄에서 읽고 private.app_is_workspace_owner(그 작업공간)이 참일 때만 그 한 칸을 바꾼다.
--     - 폴더가 없거나 내 것이 아니면 거절(NOTE_FOLDER_PROPS_FORBIDDEN, 둘을 구분해 알려 주지 않음). 모양이 틀리면 거절(NOTE_FOLDER_PROPS_ARGS).
--     - 칸 세트 모양: [{id 'p_'+8, name 1~20자, type date|select|status|check|number|text, options?[{id 'o_'+8, name 1~20자, color? 1~8,
--       group? todo|doing|done(상태만)}] 30개까지, unit? 10자까지(숫자만), removed? 참거짓}] — 지우지 않은 칸 20개까지, 모두 40개까지, id 겹침 없음.
--     - 표 설정 모양: 객체, 키는 cols(배열)·sort(객체|null)·filters(배열)·widths(객체)·cal_key(글|null)만.
--     - 기록 폴더(record_role)도 같다: 기록 폴더 지킴이는 이름·위치·표시·지우기만 서버 몫으로 막고 이 칸들은 막지 않는다.
-- 설계와 다른 점(두 줄): 설계 6절은 폴더 칸에 'authenticated 넣기·고치기 칸 권한 더함'이었으나, 승인형 DB workflow 확장 규칙이 기존 표 권한 추가를
--   거절하므로 색·정렬(app_note_folder_set_color·set_sort)과 같이 주인 판정 함수로 쓴다. 칸 세트 크기는 고르기 항목 여유를 위해 8KB 대신 16KB.
-- 안 하는 것: 기존 정책·표 권한·트리거·함수 변경, 기존 줄 내용 변경(모두 null로 시작), anon·PUBLIC 권한, RLS 약화, rtw_* 객체.
-- 읽기: 두 표 모두 표 단위 select(authenticated)가 이미 있어 새 칸도 owner 정책으로만 읽힌다.
-- 짝: docs/20261211080000_note_properties.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211080000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261028170000' and name = 'note_folders') <> 1
     or to_regclass('public.app_notes') is null
     or to_regclass('public.app_note_folders') is null
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_notes') and attname = 'props' and not attisdropped)
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_note_folders') and attname in ('props_def', 'table_view') and not attisdropped)
     or to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)') is not null
     or to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_notes') and relrowsecurity)
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_note_folders') and relrowsecurity)
     or exists (select 1 from pg_class where oid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'))
                  and relacl::text ~ '(^|[{,])(anon)?=') then
    raise exception 'NOTE_PROPS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 노트 속성 값.
alter table public.app_notes add column props jsonb;
alter table public.app_notes add constraint app_notes_props_check check (
  props is null or (
    pg_catalog.jsonb_typeof(props) = 'object'
    and pg_catalog.octet_length(props::text) <= 16384
    and not pg_catalog.jsonb_path_exists(props, 'strict $.keyvalue() ? (!(@.key like_regex "^p_[A-Za-z0-9]{8}$"))')
    and not pg_catalog.jsonb_path_exists(props, 'strict $.* ? (@.type() == "array" || @.type() == "object")')
    and not pg_catalog.jsonb_path_exists(props, 'strict $.* ? (@.type() == "string" && @ like_regex "^.{201}" flag "s")')
  )
);

-- 2) 폴더 칸 세트·표 설정.
alter table public.app_note_folders add column props_def jsonb;
alter table public.app_note_folders add column table_view jsonb;
alter table public.app_note_folders add constraint app_note_folders_props_def_check check (
  props_def is null or (pg_catalog.jsonb_typeof(props_def) = 'array' and pg_catalog.octet_length(props_def::text) <= 16384));
alter table public.app_note_folders add constraint app_note_folders_table_view_check check (
  table_view is null or (pg_catalog.jsonb_typeof(table_view) = 'object' and pg_catalog.octet_length(table_view::text) <= 8192));

-- 3) 주인만 쓰는 함수 2개.
create function public.app_note_folder_set_props_def(p_id uuid, p_def jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid;
  item jsonb;
  opt jsonb;
  ids text[] := '{}';
  oids text[];
  live int := 0;
  t text;
begin
  if p_id is null or (p_def is not null and (pg_catalog.jsonb_typeof(p_def) <> 'array'
       or pg_catalog.octet_length(p_def::text) > 16384 or pg_catalog.jsonb_array_length(p_def) > 40)) then
    raise exception using errcode = '22023', message = 'NOTE_FOLDER_PROPS_ARGS';
  end if;
  select f.workspace_id into ws from public.app_note_folders f where f.id = p_id;
  if ws is null or not private.app_is_workspace_owner(ws) then
    raise exception using errcode = '42501', message = 'NOTE_FOLDER_PROPS_FORBIDDEN';
  end if;
  if p_def is not null then
    for item in select e from pg_catalog.jsonb_array_elements(p_def) e loop
      t := item ->> 'type';
      if pg_catalog.jsonb_typeof(item) <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(item) k where k not in ('id', 'name', 'type', 'options', 'unit', 'removed'))
         or pg_catalog.jsonb_typeof(item -> 'id') is distinct from 'string' or (item ->> 'id') !~ '^p_[A-Za-z0-9]{8}$'
         or (item ->> 'id') = any (ids)
         or pg_catalog.jsonb_typeof(item -> 'name') is distinct from 'string'
         or pg_catalog.char_length(pg_catalog.btrim(item ->> 'name')) not between 1 and 20
         or pg_catalog.char_length(item ->> 'name') > 20
         or pg_catalog.jsonb_typeof(item -> 'type') is distinct from 'string'
         or t not in ('date', 'select', 'status', 'check', 'number', 'text')
         or (item ? 'removed' and pg_catalog.jsonb_typeof(item -> 'removed') <> 'boolean')
         or (item ? 'unit' and (t <> 'number' or pg_catalog.jsonb_typeof(item -> 'unit') <> 'string'
               or pg_catalog.char_length(item ->> 'unit') > 10))
         or (item ? 'options' and (t not in ('select', 'status') or pg_catalog.jsonb_typeof(item -> 'options') <> 'array'
               or pg_catalog.jsonb_array_length(item -> 'options') > 30)) then
        raise exception using errcode = '22023', message = 'NOTE_FOLDER_PROPS_ARGS';
      end if;
      ids := ids || (item ->> 'id');
      if not coalesce((item ->> 'removed')::boolean, false) then
        live := live + 1;
      end if;
      oids := '{}';
      for opt in select e from pg_catalog.jsonb_array_elements(coalesce(item -> 'options', '[]'::jsonb)) e loop
        if pg_catalog.jsonb_typeof(opt) <> 'object'
           or exists (select 1 from pg_catalog.jsonb_object_keys(opt) k where k not in ('id', 'name', 'color', 'group'))
           or pg_catalog.jsonb_typeof(opt -> 'id') is distinct from 'string' or (opt ->> 'id') !~ '^o_[A-Za-z0-9]{8}$'
           or (opt ->> 'id') = any (oids)
           or pg_catalog.jsonb_typeof(opt -> 'name') is distinct from 'string'
           or pg_catalog.char_length(pg_catalog.btrim(opt ->> 'name')) not between 1 and 20
           or pg_catalog.char_length(opt ->> 'name') > 20
           or (opt ? 'color' and opt -> 'color' <> 'null'::jsonb and (pg_catalog.jsonb_typeof(opt -> 'color') <> 'number'
                 or (opt ->> 'color') !~ '^[1-8]$'))
           or (opt ? 'group' and opt -> 'group' <> 'null'::jsonb and (t <> 'status' or pg_catalog.jsonb_typeof(opt -> 'group') <> 'string'
                 or (opt ->> 'group') not in ('todo', 'doing', 'done'))) then
          raise exception using errcode = '22023', message = 'NOTE_FOLDER_PROPS_ARGS';
        end if;
        oids := oids || (opt ->> 'id');
      end loop;
    end loop;
    if live > 20 then
      raise exception using errcode = '22023', message = 'NOTE_FOLDER_PROPS_ARGS';
    end if;
  end if;
  update public.app_note_folders f set props_def = p_def where f.id = p_id and f.workspace_id = ws;
  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'props_def', p_def);
end
$$;

create function public.app_note_folder_set_table_view(p_id uuid, p_view jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid;
begin
  if p_id is null or (p_view is not null and (pg_catalog.jsonb_typeof(p_view) <> 'object'
       or pg_catalog.octet_length(p_view::text) > 8192
       or exists (select 1 from pg_catalog.jsonb_object_keys(p_view) k where k not in ('cols', 'sort', 'filters', 'widths', 'cal_key'))
       or (p_view ? 'cols' and pg_catalog.jsonb_typeof(p_view -> 'cols') <> 'array')
       or (p_view ? 'sort' and pg_catalog.jsonb_typeof(p_view -> 'sort') not in ('object', 'null'))
       or (p_view ? 'filters' and pg_catalog.jsonb_typeof(p_view -> 'filters') <> 'array')
       or (p_view ? 'widths' and pg_catalog.jsonb_typeof(p_view -> 'widths') <> 'object')
       or (p_view ? 'cal_key' and pg_catalog.jsonb_typeof(p_view -> 'cal_key') not in ('string', 'null')))) then
    raise exception using errcode = '22023', message = 'NOTE_FOLDER_PROPS_ARGS';
  end if;
  select f.workspace_id into ws from public.app_note_folders f where f.id = p_id;
  if ws is null or not private.app_is_workspace_owner(ws) then
    raise exception using errcode = '42501', message = 'NOTE_FOLDER_PROPS_FORBIDDEN';
  end if;
  update public.app_note_folders f set table_view = p_view where f.id = p_id and f.workspace_id = ws;
  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'table_view', p_view);
end
$$;

revoke all on function public.app_note_folder_set_props_def(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.app_note_folder_set_table_view(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_note_folder_set_props_def(uuid, jsonb) to authenticated;
grant execute on function public.app_note_folder_set_table_view(uuid, jsonb) to authenticated;

do $$
begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.app_notes'::regclass and attname = 'props' and not attisdropped
                   and atttypid = 'jsonb'::regtype and not attnotnull)
     or (select count(*) from pg_attribute where attrelid = 'public.app_note_folders'::regclass and attname in ('props_def', 'table_view')
           and not attisdropped and atttypid = 'jsonb'::regtype and not attnotnull) <> 2
     or (select count(*) from pg_constraint where conrelid = 'public.app_notes'::regclass and conname = 'app_notes_props_check' and contype = 'c' and convalidated) <> 1
     or (select count(*) from pg_constraint where conrelid = 'public.app_note_folders'::regclass
           and conname in ('app_note_folders_props_def_check', 'app_note_folders_table_view_check') and contype = 'c' and convalidated) <> 2
     or (select count(*) from pg_proc where oid in (to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)'),
           to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)'))
           and prosecdef and proconfig = array['search_path=""'] and coalesce(proacl::text, '') !~ '(^|[{,])=') <> 2
     or not has_function_privilege('authenticated', 'public.app_note_folder_set_props_def(uuid,jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.app_note_folder_set_table_view(uuid,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.app_note_folder_set_props_def(uuid,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.app_note_folder_set_table_view(uuid,jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_note_folder_set_props_def(uuid,jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_note_folder_set_table_view(uuid,jsonb)', 'execute')
     or has_any_column_privilege('anon', 'public.app_notes'::regclass, 'select,insert,update,references')
     or has_any_column_privilege('anon', 'public.app_note_folders'::regclass, 'select,insert,update,references')
     or has_column_privilege('authenticated', 'public.app_note_folders'::regclass, 'props_def', 'insert,update')
     or has_column_privilege('authenticated', 'public.app_note_folders'::regclass, 'table_view', 'insert,update') then
    raise exception 'NOTE_PROPS_POSTCONDITION_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211080000', 'note_properties', array['NTP-DB note properties: app_notes adds nullable jsonb props (object of p_ ids to text up to 200, number, boolean or null; 16KB; check app_notes_props_check; written through the existing owner-only notes table grant); app_note_folders adds nullable jsonb props_def (array, 16KB) and table_view (object, 8KB) with checks; SECURITY DEFINER functions app_note_folder_set_props_def(uuid,jsonb) and app_note_folder_set_table_view(uuid,jsonb) (empty search_path, authenticated execute only, owner of the folder workspace only, change that one column only); no policy, table grant, trigger or RLS change']);
commit;
