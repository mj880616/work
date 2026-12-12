begin;
-- PLT-틀 ①(요청 #4187, 설계 docs/design/plants.md 3-2·9절 ①, 사용자 결정 2026-12-12 "식물 시안 ㄱ" = 8절 추천대로). 앞 단계 20261211080000_note_properties.
-- 바꾸는 것: 폴더 칸 세트를 쓰는 함수 public.app_note_folder_set_props_def 하나를 같은 이름·같은 모양(SECURITY DEFINER·빈 search_path·
--   authenticated 실행만)으로 다시 만든다. 칸 세트 모양 검사에 세 가지만 더한다:
--  · 새 칸 종류 'autonum'(번호 자동, 예 P-012): 키 prefix(앞글자, 글 0~5자, 띄어쓰기·제어 문자 없음)·digits(자릿수 1~6)는 이 종류에만.
--  · 날짜 칸 키 age(참거짓): 그 날짜부터 오늘까지 나이('1년 3개월')를 화면이 계산해 보인다(저장하지 않음).
-- 그 밖의 검사(주인만·칸 20개·항목 30개·이름 20자·id 모양)는 한 글자도 바꾸지 않는다. 노트 값(app_notes.props)은 지금 검사 그대로
--   (번호 값은 200자 이하 글이라 새 검사 없음).
-- 기존 행: 한 줄도 바꾸지 않는다. 표·칸·정책·표 권한·트리거·RLS·다른 함수는 그대로. anon·PUBLIC 권한 없음.
-- 적용 경로: 승인형 DB workflow 확장 규칙(함수 교체). 되돌리기는 SQL Editor(폰 경로 C) 전용 — 앞 판 함수로 다시 만든다.
-- 짝: docs/20261212120000_note_props_autonum_age.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다(앞 판 함수 본문 해시까지 같아야 함).
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212120000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261211080000' and name = 'note_properties') <> 1
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)')
                      and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = 'f9772efb89df0fcd66d4324ac73e71c3') then
    raise exception 'NOTE_PROPS_AUTONUM_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create or replace function public.app_note_folder_set_props_def(p_id uuid, p_def jsonb)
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
         or exists (select 1 from pg_catalog.jsonb_object_keys(item) k where k not in ('id', 'name', 'type', 'options', 'unit', 'removed', 'prefix', 'digits', 'age'))
         or pg_catalog.jsonb_typeof(item -> 'id') is distinct from 'string' or (item ->> 'id') !~ '^p_[A-Za-z0-9]{8}$'
         or (item ->> 'id') = any (ids)
         or pg_catalog.jsonb_typeof(item -> 'name') is distinct from 'string'
         or pg_catalog.char_length(pg_catalog.btrim(item ->> 'name')) not between 1 and 20
         or pg_catalog.char_length(item ->> 'name') > 20
         or pg_catalog.jsonb_typeof(item -> 'type') is distinct from 'string'
         or t not in ('date', 'select', 'status', 'check', 'number', 'text', 'autonum')
         or (item ? 'removed' and pg_catalog.jsonb_typeof(item -> 'removed') <> 'boolean')
         or (item ? 'prefix' and (t <> 'autonum' or pg_catalog.jsonb_typeof(item -> 'prefix') <> 'string'
               or pg_catalog.char_length(item ->> 'prefix') > 5 or (item ->> 'prefix') ~ '[[:cntrl:][:space:]]'))
         or (item ? 'digits' and (t <> 'autonum' or pg_catalog.jsonb_typeof(item -> 'digits') <> 'number'
               or (item ->> 'digits') !~ '^[1-6]$'))
         or (item ? 'age' and (t <> 'date' or pg_catalog.jsonb_typeof(item -> 'age') <> 'boolean'))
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

revoke all on function public.app_note_folder_set_props_def(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_note_folder_set_props_def(uuid, jsonb) to authenticated;

do $$
begin
  if not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)')
                   and prosecdef and proconfig = array['search_path=""'] and coalesce(proacl::text, '') !~ '(^|[{,])='
                   and prosrc like '%autonum%')
     or not has_function_privilege('authenticated', 'public.app_note_folder_set_props_def(uuid,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.app_note_folder_set_props_def(uuid,jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_note_folder_set_props_def(uuid,jsonb)', 'execute') then
    raise exception 'NOTE_PROPS_AUTONUM_POSTCONDITION_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212120000', 'note_props_autonum_age', array['PLT-template note property kinds: replace public.app_note_folder_set_props_def(uuid,jsonb) with the same signature, SECURITY DEFINER, empty search_path and authenticated-only execute; the folder property set check also accepts kind autonum (keys prefix up to 5 chars without spaces, digits 1-6) and key age (boolean, date kind only); all other checks unchanged; no table, column, policy, grant, trigger or RLS change']);
commit;
