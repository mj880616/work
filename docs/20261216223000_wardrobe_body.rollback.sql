begin;
-- 20261216223000_wardrobe_body의 짝 되돌리기. 새 표 2개·새 함수 2개·폴더 보기 설정 함수(앞 판 원문)·이번 기록 1행만 되돌린다. 다른 표·권한·정책은 그대로.
-- 새 표에 줄이 하나라도 있으면 멈춘다(사용자가 넣은 체중·체성분·체형이 사라지므로). 줄이 있는데 꼭 되돌려야 하면 그 판단은 사용자가 한다.
-- 되돌리면 옷장 [내 몸] 화면은 '불러오지 못함'으로 빈 자리만 그리고, 옷·코디(노트)에는 영향이 없다.
-- SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow rollback 모드는 표 삭제를 받지 않는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261216223000' and name = 'wardrobe_body') <> 1
     or to_regclass('public.app_body_measures') is null
     or to_regclass('public.app_body_shapes') is null then
    raise exception 'WARDROBE_BODY_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_body_measures) or exists (select 1 from public.app_body_shapes) then
    raise exception 'WARDROBE_BODY_ROLLBACK_BLOCKED: rows exist';
  end if;
end
$$;

drop table public.app_body_shapes;
drop table public.app_body_measures;
drop function private.app_body_json_ok(text, jsonb);
drop function private.app_drawing_svg_ok(text);

-- 노트 폴더 보기 설정 함수를 앞 판(20261211080000_note_properties) 원문으로 되돌린다(같은 서명·DEFINER·권한). 'wardrobe' 칸이 남은 폴더는 화면이 무시한다.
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
revoke all on function public.app_note_folder_set_table_view(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_note_folder_set_table_view(uuid, jsonb) to authenticated;

delete from supabase_migrations.schema_migrations
  where version = '20261216223000' and name = 'wardrobe_body';
commit;
