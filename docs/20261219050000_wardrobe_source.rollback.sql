begin;
-- 20261219050000_wardrobe_source의 짝 되돌리기(SQL Editor 새 쿼리 창, 폰 경로 C — 승인형 workflow rollback 모드는 함수 교체를 받지 않는다). 노트 폴더 보기 설정 함수를 앞 판(20261219010000_wardrobe_look) 원문으로 되돌리고 이번 기록 1행만 지운다. 표·권한·정책·자료는 그대로.
-- 폴더에 이미 적힌 'source' 값은 지우지 않는다. 되돌리기 전에 옷장 시트 가져오기 화면 PR을 먼저 되돌린다(앞 판 함수는 'source'이 든 보기 설정을 거절한다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261219050000' and name = 'wardrobe_source') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)') and md5(prosrc) = 'ee3b68f5714636f545241e8559920409') <> 1 then
    raise exception 'WARDROBE_SOURCE_ROLLBACK_BLOCKED: migration record or function differs';
  end if;
end
$$;

create or replace function public.app_note_folder_set_table_view(p_id uuid, p_view jsonb)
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
       or exists (select 1 from pg_catalog.jsonb_object_keys(p_view) k where k not in ('cols', 'sort', 'filters', 'widths', 'cal_key', 'wardrobe', 'life'))
       or (p_view ? 'cols' and pg_catalog.jsonb_typeof(p_view -> 'cols') <> 'array')
       or (p_view ? 'sort' and pg_catalog.jsonb_typeof(p_view -> 'sort') not in ('object', 'null'))
       or (p_view ? 'filters' and pg_catalog.jsonb_typeof(p_view -> 'filters') <> 'array')
       or (p_view ? 'widths' and pg_catalog.jsonb_typeof(p_view -> 'widths') <> 'object')
       or (p_view ? 'cal_key' and pg_catalog.jsonb_typeof(p_view -> 'cal_key') not in ('string', 'null'))
       -- X1 옷장: 폴더 보기 '옷장'과 그 보기 설정(지역·핏 켬·목표·키·기준표·다른 것 보기 쪽수). 사람 정보·기록 내용 없음.
       or (p_view ? 'wardrobe' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe') <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(p_view -> 'wardrobe') k
                     where k not in ('on', 'region', 'fit', 'goal_kg', 'goal_fat', 'height', 'ref', 'more', 'look'))
         or pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'on') is distinct from 'boolean'
         or (p_view -> 'wardrobe' ? 'look' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'look') <> 'string'
               or (p_view -> 'wardrobe' ->> 'look') not in ('grid', 'detail')))
         or (p_view -> 'wardrobe' ? 'fit' and pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'fit') <> 'boolean')
         or (p_view -> 'wardrobe' ? 'region' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'region') <> 'string'
               or pg_catalog.char_length(p_view -> 'wardrobe' ->> 'region') > 40 or (p_view -> 'wardrobe' ->> 'region') ~ '[[:cntrl:]]'))
         or (p_view -> 'wardrobe' ? 'ref' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'ref') <> 'string'
               or (p_view -> 'wardrobe' ->> 'ref') !~ '^[a-z0-9_]{1,20}$'))
         or (p_view -> 'wardrobe' ? 'goal_kg' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'goal_kg') <> 'number'
               or (p_view -> 'wardrobe' ->> 'goal_kg')::numeric not between 20 and 300))
         or (p_view -> 'wardrobe' ? 'goal_fat' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'goal_fat') <> 'number'
               or (p_view -> 'wardrobe' ->> 'goal_fat')::numeric not between 3 and 60))
         or (p_view -> 'wardrobe' ? 'height' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'height') <> 'number'
               or (p_view -> 'wardrobe' ->> 'height')::numeric not between 80 and 250))
         or (p_view -> 'wardrobe' ? 'more' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'more') <> 'object'
               or exists (select 1 from pg_catalog.jsonb_object_keys(p_view -> 'wardrobe' -> 'more') k where k not in ('day', 'n'))
               or (p_view -> 'wardrobe' -> 'more' ->> 'day') !~ '^\d{4}-\d{2}-\d{2}$'
               or pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'more' -> 'n') <> 'number'
               or (p_view -> 'wardrobe' -> 'more' ->> 'n') !~ '^\d{1,2}$')))
       -- LIFE-L2 생활: 이 폴더를 생활 › 옷장(wardrobe)·식물(plants)에서 관리한다는 표시. 값 두 개만.
       or (p_view ? 'life' and (pg_catalog.jsonb_typeof(p_view -> 'life') <> 'string'
         or (p_view ->> 'life') not in ('wardrobe', 'plants')))))) then
    raise exception using errcode = '22023', message = 'NOTE_FOLDER_PROPS_ARGS';
  end if;
  select f.workspace_id into ws from public.app_note_folders f where f.id = p_id;
  if ws is null or not private.app_is_workspace_owner(ws) then
    raise exception using errcode = '42501', message = 'NOTE_FOLDER_PROPS_FORBIDDEN';
  end if;
  -- 한 작업공간에 생활 옷장 하나·식물 하나: 같은 표시가 다른 폴더에 있으면 거절(두 기기가 같이 눌러도 하나만 남게 작업공간마다 차례로).
  if p_view ? 'life' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_note_folder_life:' || ws::text, 0));
    if exists (select 1 from public.app_note_folders o
                where o.workspace_id = ws and o.id <> p_id and o.table_view ->> 'life' = p_view ->> 'life') then
      raise exception using errcode = '23505', message = 'NOTE_FOLDER_LIFE_TAKEN';
    end if;
  end if;
  update public.app_note_folders f set table_view = p_view where f.id = p_id and f.workspace_id = ws;
  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'table_view', p_view);
end
$$;
revoke all on function public.app_note_folder_set_table_view(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_note_folder_set_table_view(uuid, jsonb) to authenticated;


delete from supabase_migrations.schema_migrations where version = '20261219050000' and name = 'wardrobe_source';
commit;
