begin;
-- 20261212223000_note_props_autonum_age의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 함수 다시 만들기를 받지 않는다).
-- 먼저 이 칸 종류를 쓰는 화면 PR을 되돌린다. 칸 세트 함수를 앞 판(20261211080000, 번호 자동·나이 없음)으로 되돌리고 이번 기록 1행을 지운다.
-- 이미 '번호(자동)' 칸이나 나이 표시 날짜 칸이 있는 폴더가 있으면 바꾸지 않고 멈춘다(자료를 바꿔 통과시키지 않음 — 화면에서 그 칸을 지운 뒤 다시 실행).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261212223000' and name = 'note_props_autonum_age') <> 1 then
    raise exception 'NOTE_PROPS_AUTONUM_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_note_folders f, pg_catalog.jsonb_array_elements(f.props_def) e
             where pg_catalog.jsonb_typeof(f.props_def) = 'array' and (e ->> 'type' = 'autonum' or e ? 'age' or e ? 'prefix' or e ? 'digits')) then
    raise exception 'NOTE_PROPS_AUTONUM_ROLLBACK_BLOCKED: autonum or age in use';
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

revoke all on function public.app_note_folder_set_props_def(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_note_folder_set_props_def(uuid, jsonb) to authenticated;

delete from supabase_migrations.schema_migrations
  where version = '20261212223000' and name = 'note_props_autonum_age';
commit;
