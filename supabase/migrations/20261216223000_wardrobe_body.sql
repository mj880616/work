begin;
-- X1-1 옷장 DB(요청 #4185, 설계 docs/design/wardrobe.md 4판 11-8절·6-4절, 확정 docs/design/approved/wardrobe.md).
-- 옷·코디·입은 날은 새 표를 만들지 않는다(설계 결정 3 ★ (가): 옷 1벌 = '옷장' 폴더 노트 1개 + 폴더 속성 칸, 코디 = '옷장/코디' 노트 metadata,
-- 입은 날 = 코디·옷 노트 metadata — 같은 목적 구조 먼저, AGENTS.md 4절). 이 migration은 그 밖의 저장 자리인 '내 몸' 표 2개와 그림 검사 함수만 만든다.
-- 앱·Edge 변경은 이 migration에 없다(화면은 X1-2, Claude 연결 도구는 X1-3 — 이 DB 적용 뒤).
--
-- 무엇:
--   1) private.app_drawing_svg_ok(text): 옷·체형 그림(SVG) 서버 검사. 48,000자, <svg 시작·viewBox, 허용 요소·허용 속성만,
--      script·foreignObject·image·style·<!·<?·& ·on* 속성·바깥 주소(http·//·data:·javascript:·url( 안 # 아닌 것) 거절. href는 #만.
--      sql·immutable·invoker·빈 search_path. 뒤의 Claude 연결 그림 도구(X1-3)도 이 함수를 같이 쓴다(새로 만들지 않음).
--   2) private.app_body_json_ok(text, jsonb): 몸 표 jsonb 칸(segments·ranges·anchors·measures·photo) 모양 검사(남는 키·범위 밖 숫자·lo > hi 거절).
--   3) public.app_body_measures: 날짜별 체중·체성분(하루 한 줄, 지운 줄 제외), 측정지 표준 범위, 측정 기계, 휴지통 시각.
--   4) public.app_body_shapes: 체형 그림(SVG)·기준점·치수 어림·키·그린 때 체중·전신 사진 가리키기(Drive/OneDrive id만, 바이트 없음).
--   두 표 모두 RLS 켬, 정책 1개(authenticated만, 작업공간 주인 — private.app_is_workspace_owner), anon·PUBLIC·service_role 권한 없음.
--   칸 단위 권한: id·workspace_id는 넣을 때만(고칠 수 없음), created_at은 서버만. 지우기는 휴지통(deleted_at), 휴지통 비우기용 delete는 주인만.
--   5) public.app_note_folder_set_table_view: 노트 폴더 보기 설정에 'wardrobe' 칸(옷장으로 보기·옷장 보기 설정)을 받게 원문 해시 확인 뒤 교체.
--   공유 없음: app_collab_* 함수가 이 표를 읽지 않는다(공유 4종 밖). 운영자 화면·원장 자동 기록도 읽지 않는다.
-- 안 하는 것: 기존 표·칸·정책·권한·행 변경, 위 5) 밖 기존 함수 변경, 트리거·확장 추가, anon·PUBLIC 권한, rtw_* 객체.
-- 짝: docs/20261216223000_wardrobe_body.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261216223000')
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_body_measures') is not null
     or to_regclass('public.app_body_shapes') is not null
     or to_regprocedure('private.app_drawing_svg_ok(text)') is not null
     or to_regprocedure('private.app_body_json_ok(text,jsonb)') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)')
         and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '0f7a4f3b5a64886e7fa0b205b1734f7b') <> 1 then
    raise exception 'WARDROBE_BODY_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 그림 검사(옷·체형 SVG). 고쳐서 받지 않고 거절만 한다.
create function private.app_drawing_svg_ok(p_svg text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with s as (
    select p_svg as raw,
           replace(replace(p_svg, 'xmlns="http://www.w3.org/2000/svg"', ''), 'xmlns:xlink="http://www.w3.org/1999/xlink"', '') as body
  )
  select coalesce(
    char_length(raw) between 20 and 48000
    and raw ~ '^\s*<svg[\s>]'
    and raw ~ '\sviewBox\s*=\s*"[-0-9. ]+"'
    and raw !~* '<\s*/?\s*(script|foreignobject|image|style|iframe)'
    and raw !~ '<[!?]'
    and raw !~ '&'
    and raw !~* '\son[a-z]+\s*='
    and body !~* '(https?:|//|data:|javascript:|vbscript:)'
    and body !~* 'url\(\s*[^#\s]'
    and not exists (
      select 1 from regexp_matches(raw, '<\s*/?\s*([A-Za-z_:][-A-Za-z0-9_:.]*)', 'g') m
      where m[1] not in ('svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
                         'linearGradient', 'radialGradient', 'stop', 'pattern', 'clipPath', 'use'))
    and not exists (
      select 1 from regexp_matches(raw, '\s([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=', 'g') m
      where m[1] not in ('xmlns', 'xmlns:xlink', 'version', 'viewBox', 'preserveAspectRatio', 'id', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
                         'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'points', 'fill', 'fill-opacity', 'fill-rule',
                         'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-opacity', 'stroke-miterlimit',
                         'opacity', 'transform', 'clip-path', 'clip-rule', 'clipPathUnits', 'offset', 'stop-color', 'stop-opacity',
                         'gradientUnits', 'gradientTransform', 'spreadMethod', 'patternUnits', 'patternContentUnits', 'patternTransform',
                         'vector-effect', 'href', 'xlink:href'))
    and not exists (
      select 1 from regexp_matches(raw, '\s(?:xlink:)?href\s*=\s*"([^"]*)"', 'g') m
      where m[1] !~ '^#[A-Za-z0-9_-]{1,64}$'),
    false)
  from s
$$;
revoke all on function private.app_drawing_svg_ok(text) from public, anon, service_role;
grant execute on function private.app_drawing_svg_ok(text) to authenticated;

-- 2) 몸 표 jsonb 칸 모양 검사.
create function private.app_body_json_ok(p_kind text, p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  ys numeric[];
  i int;
begin
  if p is null then
    return true;
  end if;
  if jsonb_typeof(p) <> 'object' then
    return false;
  end if;
  if p_kind = 'segments' then
    -- 부위별 근육·지방 kg: {arm_l, arm_r, trunk, leg_l, leg_r} × {muscle, fat}
    for k, v in select * from jsonb_each(p) loop
      if k not in ('arm_l', 'arm_r', 'trunk', 'leg_l', 'leg_r') or jsonb_typeof(v) <> 'object'
         or exists (select 1 from jsonb_each(v) e where e.key not in ('muscle', 'fat') or jsonb_typeof(e.value) <> 'number'
                    or (e.value)::numeric < 0 or (e.value)::numeric > 200) then
        return false;
      end if;
    end loop;
    return true;
  elsif p_kind = 'ranges' then
    -- 측정지 표준 범위: 칸별 {lo, hi}, lo <= hi
    for k, v in select * from jsonb_each(p) loop
      if k not in ('kg', 'bmi', 'fat_pct', 'muscle_kg', 'fat_kg', 'water_kg', 'visceral', 'bmr') or jsonb_typeof(v) <> 'object'
         or exists (select 1 from jsonb_object_keys(v) x where x not in ('lo', 'hi'))
         or jsonb_typeof(v->'lo') <> 'number' or jsonb_typeof(v->'hi') <> 'number'
         or (v->>'lo')::numeric < 0 or (v->>'hi')::numeric > 10000 or (v->>'lo')::numeric > (v->>'hi')::numeric then
        return false;
      end if;
    end loop;
    return true;
  elsif p_kind = 'anchors' then
    -- 체형 기준점(viewBox 0 0 200 500 안, 위에서 아래 순서)
    for k, v in select * from jsonb_each(p) loop
      if k in ('neck', 'shoulder_l', 'shoulder_r') then
        if jsonb_typeof(v) <> 'object' or exists (select 1 from jsonb_object_keys(v) x where x not in ('x', 'y'))
           or jsonb_typeof(v->'x') <> 'number' or jsonb_typeof(v->'y') <> 'number'
           or (v->>'x')::numeric not between 0 and 200 or (v->>'y')::numeric not between 0 and 500 then
          return false;
        end if;
      elsif k in ('waist', 'hip') then
        if jsonb_typeof(v) <> 'object' or exists (select 1 from jsonb_object_keys(v) x where x not in ('y', 'w'))
           or jsonb_typeof(v->'y') <> 'number' or jsonb_typeof(v->'w') <> 'number'
           or (v->>'y')::numeric not between 0 and 500 or (v->>'w')::numeric not between 1 and 200 then
          return false;
        end if;
      elsif k in ('chest_y', 'crotch_y', 'knee_y', 'ankle_y') then
        if jsonb_typeof(v) <> 'number' or v::numeric not between 0 and 500 then
          return false;
        end if;
      else
        return false;
      end if;
    end loop;
    ys := array[(p->'neck'->>'y')::numeric, (p->>'chest_y')::numeric, (p->'waist'->>'y')::numeric, (p->'hip'->>'y')::numeric,
                (p->>'crotch_y')::numeric, (p->>'knee_y')::numeric, (p->>'ankle_y')::numeric];
    ys := array(select y from unnest(ys) with ordinality u(y, o) where y is not null order by o);
    for i in 2 .. coalesce(array_length(ys, 1), 0) loop
      if ys[i] <= ys[i - 1] then
        return false;
      end if;
    end loop;
    return true;
  elsif p_kind = 'measures' then
    -- 치수 어림(cm, leg_ratio는 비율): 칸마다 {v, measured}
    for k, v in select * from jsonb_each(p) loop
      if k not in ('shoulder', 'chest', 'waist', 'hip', 'inseam', 'leg_ratio') or jsonb_typeof(v) <> 'object'
         or exists (select 1 from jsonb_object_keys(v) x where x not in ('v', 'measured'))
         or jsonb_typeof(v->'v') <> 'number'
         or (v ? 'measured' and jsonb_typeof(v->'measured') <> 'boolean')
         or (k = 'leg_ratio' and (v->>'v')::numeric not between 0.2 and 0.8)
         or (k <> 'leg_ratio' and (v->>'v')::numeric not between 10 and 250) then
        return false;
      end if;
    end loop;
    return true;
  elsif p_kind = 'photo' then
    -- 전신 사진 가리키기만: {src: 'gd'|'od', id}
    return not exists (select 1 from jsonb_object_keys(p) x where x not in ('src', 'id'))
       and p->>'src' in ('gd', 'od')
       and jsonb_typeof(p->'id') = 'string' and (p->>'id') ~ '^[A-Za-z0-9!_.-]{1,200}$';
  end if;
  return false;
end
$$;
revoke all on function private.app_body_json_ok(text, jsonb) from public, anon, service_role;
grant execute on function private.app_body_json_ok(text, jsonb) to authenticated;

-- 3) 체중·체성분(하루 한 줄).
create table public.app_body_measures (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  day date not null,
  kg numeric(4,1),
  fat_pct numeric(4,1),
  muscle_kg numeric(4,1),
  fat_kg numeric(4,1),
  water_kg numeric(4,1),
  visceral smallint,
  bmr smallint,
  segments jsonb,
  ranges jsonb,
  device text,
  source text not null default 'app',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint app_body_measures_pkey primary key (id),
  constraint app_body_measures_kg_check check (kg is null or kg between 20 and 300),
  constraint app_body_measures_comp_check check (
    (fat_pct is null or fat_pct between 0 and 70)
    and (muscle_kg is null or muscle_kg between 5 and 80)
    and (fat_kg is null or fat_kg between 0 and 200)
    and (water_kg is null or water_kg between 5 and 150)
    and (visceral is null or visceral between 1 and 30)
    and (bmr is null or bmr between 500 and 5000)),
  constraint app_body_measures_any_check check (coalesce(kg, fat_pct, muscle_kg, fat_kg, water_kg, visceral, bmr) is not null),
  constraint app_body_measures_segments_check check (private.app_body_json_ok('segments', segments)),
  constraint app_body_measures_ranges_check check (private.app_body_json_ok('ranges', ranges)),
  constraint app_body_measures_device_check check (device is null or (char_length(device) between 1 and 40 and device !~ '[[:cntrl:]]')),
  constraint app_body_measures_source_check check (source in ('app', 'claude'))
);
create unique index app_body_measures_day_key on public.app_body_measures (workspace_id, day) where deleted_at is null;
create index app_body_measures_trash_idx on public.app_body_measures (workspace_id, deleted_at) where deleted_at is not null;

-- 4) 체형 그림(새로 그리면 새 줄, 옛 줄은 '지난 체형').
create table public.app_body_shapes (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  svg text,
  anchors jsonb,
  measures jsonb,
  height_cm numeric(4,1),
  base_weight numeric(4,1),
  photo jsonb,
  source text not null default 'app',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint app_body_shapes_pkey primary key (id),
  constraint app_body_shapes_svg_check check (svg is null or private.app_drawing_svg_ok(svg)),
  constraint app_body_shapes_anchors_check check (private.app_body_json_ok('anchors', anchors)),
  constraint app_body_shapes_measures_check check (private.app_body_json_ok('measures', measures)),
  constraint app_body_shapes_photo_check check (private.app_body_json_ok('photo', photo)),
  constraint app_body_shapes_height_check check (height_cm is null or height_cm between 80 and 250),
  constraint app_body_shapes_weight_check check (base_weight is null or base_weight between 20 and 300),
  constraint app_body_shapes_any_check check (svg is not null or photo is not null),
  constraint app_body_shapes_source_check check (source in ('app', 'claude'))
);
create index app_body_shapes_ws_idx on public.app_body_shapes (workspace_id, created_at desc) where deleted_at is null;
create index app_body_shapes_trash_idx on public.app_body_shapes (workspace_id, deleted_at) where deleted_at is not null;

alter table public.app_body_measures enable row level security;
alter table public.app_body_shapes enable row level security;
revoke all on table public.app_body_measures from public, anon, authenticated, service_role;
revoke all on table public.app_body_shapes from public, anon, authenticated, service_role;

grant select, delete on table public.app_body_measures to authenticated;
grant insert (id, workspace_id, day, kg, fat_pct, muscle_kg, fat_kg, water_kg, visceral, bmr, segments, ranges, device, source)
  on table public.app_body_measures to authenticated;
grant update (day, kg, fat_pct, muscle_kg, fat_kg, water_kg, visceral, bmr, segments, ranges, device, source, updated_at, deleted_at)
  on table public.app_body_measures to authenticated;
grant select, delete on table public.app_body_shapes to authenticated;
grant insert (id, workspace_id, svg, anchors, measures, height_cm, base_weight, photo, source)
  on table public.app_body_shapes to authenticated;
grant update (svg, anchors, measures, height_cm, base_weight, photo, source, updated_at, deleted_at)
  on table public.app_body_shapes to authenticated;

create policy app_body_measures_owner_all on public.app_body_measures for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
create policy app_body_shapes_owner_all on public.app_body_shapes for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

-- 5) 노트 폴더 보기 설정 함수에 'wardrobe' 칸 하나를 더한다(같은 이름·서명·DEFINER·빈 search_path·실행 authenticated만 그대로, 원문 해시 확인 뒤 교체).
--    폴더 ⋯ [옷장으로 보기] = table_view.wardrobe.on, 옷장 보기 설정(날씨 지역·[핏] 켬·몸 목표·키·기준표·[다른 것 보기] 쪽수)도 이 폴더 설정에 둔다
--    (한 사람 = 작업공간 하나라 사람별 설정과 같음, view_prefs 큰 검사를 건드리지 않음). 다른 칸의 검사·주인 확인·쓰는 칸은 그대로.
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
       or exists (select 1 from pg_catalog.jsonb_object_keys(p_view) k where k not in ('cols', 'sort', 'filters', 'widths', 'cal_key', 'wardrobe'))
       or (p_view ? 'cols' and pg_catalog.jsonb_typeof(p_view -> 'cols') <> 'array')
       or (p_view ? 'sort' and pg_catalog.jsonb_typeof(p_view -> 'sort') not in ('object', 'null'))
       or (p_view ? 'filters' and pg_catalog.jsonb_typeof(p_view -> 'filters') <> 'array')
       or (p_view ? 'widths' and pg_catalog.jsonb_typeof(p_view -> 'widths') <> 'object')
       or (p_view ? 'cal_key' and pg_catalog.jsonb_typeof(p_view -> 'cal_key') not in ('string', 'null'))
       -- X1 옷장: 폴더 보기 '옷장'과 그 보기 설정(지역·핏 켬·목표·키·기준표·다른 것 보기 쪽수). 사람 정보·기록 내용 없음.
       or (p_view ? 'wardrobe' and (pg_catalog.jsonb_typeof(p_view -> 'wardrobe') <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(p_view -> 'wardrobe') k
                     where k not in ('on', 'region', 'fit', 'goal_kg', 'goal_fat', 'height', 'ref', 'more'))
         or pg_catalog.jsonb_typeof(p_view -> 'wardrobe' -> 'on') is distinct from 'boolean'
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
               or (p_view -> 'wardrobe' -> 'more' ->> 'n') !~ '^\d{1,2}$')))))) then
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

-- 사후 확인: 어긋나면 전체 취소.
do $$
declare
  t regclass;
begin
  foreach t in array array['public.app_body_measures'::regclass, 'public.app_body_shapes'::regclass] loop
    if not (select relrowsecurity and not relforcerowsecurity from pg_class where oid = t)
       or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('anon', t, 'select,insert,update,references')
       or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('service_role', t, 'select,insert,update,references')
       or exists (select 1 from pg_class where oid = t and coalesce(relacl::text, '') ~ '(^|[{,])=')
       or not has_table_privilege('authenticated', t, 'select,delete')
       or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
       or not has_column_privilege('authenticated', t, 'workspace_id', 'insert')
       or has_column_privilege('authenticated', t, 'workspace_id', 'update')
       or has_column_privilege('authenticated', t, 'id', 'update')
       or has_column_privilege('authenticated', t, 'created_at', 'insert')
       or has_column_privilege('authenticated', t, 'created_at', 'update')
       or not has_column_privilege('authenticated', t, 'deleted_at', 'update')
       or (select count(*) from pg_policy where polrelid = t) <> 1
       or (select count(*) from pg_policy where polrelid = t and polpermissive and polcmd = '*'
             and polroles = array[to_regrole('authenticated')::oid]
             and pg_get_expr(polqual, polrelid) = 'private.app_is_workspace_owner(workspace_id)'
             and pg_get_expr(polwithcheck, polrelid) = 'private.app_is_workspace_owner(workspace_id)') <> 1
       or exists (select 1 from pg_trigger where tgrelid = t and not tgisinternal) then
      raise exception 'WARDROBE_BODY_POSTCHECK_FAILED; stop';
    end if;
  end loop;
  if (select count(*) from pg_proc where oid in (to_regprocedure('private.app_drawing_svg_ok(text)'), to_regprocedure('private.app_body_json_ok(text,jsonb)'))
        and not prosecdef and provolatile = 'i' and proconfig = array['search_path=""']) <> 2
     or has_function_privilege('anon', to_regprocedure('private.app_drawing_svg_ok(text)'), 'execute')
     or has_function_privilege('anon', to_regprocedure('private.app_body_json_ok(text,jsonb)'), 'execute')
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)')
         and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '2682a526b97e87b2a78a275d062605bd') <> 1
     or not has_function_privilege('authenticated', to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)'), 'execute')
     or has_function_privilege('anon', to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)'), 'execute')
     or has_function_privilege('service_role', to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)'), 'execute') then
    raise exception 'WARDROBE_BODY_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261216223000', 'wardrobe_body', array['X1-1 wardrobe: new owner-only tables app_body_measures (daily weight and body composition, one live row per day, trash by deleted_at) and app_body_shapes (body outline SVG, anchors, rough measures, photo pointer only); one permissive owner policy each (authenticated, private.app_is_workspace_owner); authenticated select/delete + column insert/update (no update of id/workspace_id/created_at); new immutable invoker helpers private.app_drawing_svg_ok(text) (allow-list SVG check, rejects script/image/foreignObject/style/on*/outside addresses) and private.app_body_json_ok(text,jsonb) (jsonb shape check), execute for authenticated only; public.app_note_folder_set_table_view replaced in place (same signature, definer, empty search_path, authenticated only) to accept one more key wardrobe (folder wardrobe view settings, shape-checked); clothes, outfits and worn days stay in notes (no table); no anon/PUBLIC/service_role, no trigger, no change to existing tables, policies, grants, functions or rows']);
commit;
