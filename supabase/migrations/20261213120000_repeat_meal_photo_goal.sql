begin;
-- MEALPHOTO(요청 #4344, 사용자 결정 12/13: 식사 사진을 기록에 남겨 눌러 보기 · 폰 사진은 다시 올리지 않고 그 폰 사진을 가리키기 ·
--   하루 목표 kcal·탄·단·지를 정해 목표 대비 누적 보기). 설계: docs/design/repeat-tracks.md 18절.
-- 바꾸는 것(기존 표 두 개의 검사 두 개만, 칸·권한·정책은 그대로):
--  1) public.app_repeat_entries.photo(기존 칸, 이미 authenticated 넣기·고치기 권한 있음)의 검사를 넓힌다.
--     앞 판: 한 장 object {src:'gd'|'att', id}. 새 판: 앞 판 모양 그대로 받고, 더해서 1~4장 배열 [{src, id}, …].
--     src 'ph' = 폰 사진첩 번호(숫자 1~18자 — 사진은 폰에만 있고 서버에 바이트가 오지 않는다), 'att' = 하루 기록 첨부('<노트 id>:<파일 id>'),
--     'gd' = 내 사진 목록 사진. 검사는 새 함수 private.app_repeat_photo_ok(jsonb)(INVOKER, IMMUTABLE, 표를 읽지 않음) 하나.
--  2) public.app_repeat_tracks.fields 검사에 'goal' 칸 하나를 더한다: 모양이 식사(meal)일 때만,
--     {kcal?, carb_g?, protein_g?, fat_g?} 숫자 1~4개(kcal 1~10000, g 1~2000). 검사 함수 private.app_repeat_goal_ok(jsonb)(INVOKER, IMMUTABLE).
--     나머지(number_unit·minutes·memo 규칙, 체크 모양만 2개까지)는 앞 판 그대로.
-- 기존 행: 한 줄도 바꾸지 않는다(새 검사는 앞 판이 받던 값을 모두 받는다).
-- 권한: 새 함수 둘 = authenticated 실행만(표 검사가 넣는 사람 권한으로 부른다). PUBLIC·anon·service_role 없음. 정책·표 권한 변경 없음.
-- 안 하는 것: 사진 바이트 저장, 새 표·새 칸, SECURITY DEFINER, rtw_* 객체.
-- 적용 경로: 승인형 DB workflow 확장 규칙. 짝: docs/20261213120000_repeat_meal_photo_goal.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213120000')
     or not exists (select 1 from supabase_migrations.schema_migrations where version = '20261212110000' and name = 'repeat_tracks')
     or to_regclass('public.app_repeat_entries') is null
     or to_regclass('public.app_repeat_tracks') is null
     or to_regprocedure('private.app_repeat_photo_ok(jsonb)') is not null
     or to_regprocedure('private.app_repeat_goal_ok(jsonb)') is not null
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_repeat_entries')
         and conname = 'app_repeat_entries_photo_check' and contype = 'c'
         and pg_get_constraintdef(oid) like '%''att''%' and pg_get_constraintdef(oid) not like '%app_repeat_photo_ok%') <> 1
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_repeat_tracks')
         and conname = 'app_repeat_tracks_fields_check' and contype = 'c'
         and pg_get_constraintdef(oid) like '%number_unit%' and pg_get_constraintdef(oid) not like '%goal%') <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_repeat_entries') and polpermissive) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_repeat_tracks') and polpermissive) <> 1 then
    raise exception 'REPEAT_MEAL_PHOTO_GOAL_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 기록 줄 사진 가리키기 검사. null = 사진 없음.
create function private.app_repeat_photo_ok(p_photo jsonb)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  it jsonb;
begin
  if p_photo is null then
    return true;
  end if;
  if pg_catalog.jsonb_typeof(p_photo) = 'object' then
    return (p_photo - 'src' - 'id') = '{}'::jsonb
      and coalesce(p_photo ->> 'src', '') in ('gd', 'att')
      and pg_catalog.jsonb_typeof(p_photo -> 'id') = 'string'
      and pg_catalog.char_length(p_photo ->> 'id') between 1 and 300;
  end if;
  if pg_catalog.jsonb_typeof(p_photo) <> 'array'
     or pg_catalog.jsonb_array_length(p_photo) not between 1 and 4 then
    return false;
  end if;
  for it in select x from pg_catalog.jsonb_array_elements(p_photo) as e(x) loop
    if pg_catalog.jsonb_typeof(it) <> 'object' or (it - 'src' - 'id') <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(it -> 'src') is distinct from 'string'
       or pg_catalog.jsonb_typeof(it -> 'id') is distinct from 'string' then
      return false;
    end if;
    if (it ->> 'src') = 'ph' then
      if (it ->> 'id') !~ '^[0-9]{1,18}$' then
        return false;
      end if;
    elsif (it ->> 'src') in ('gd', 'att') then
      if pg_catalog.char_length(it ->> 'id') not between 1 and 300 or (it ->> 'id') ~ '[[:cntrl:][:space:]]' then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;
  return true;
end
$$;
revoke all on function private.app_repeat_photo_ok(jsonb) from public, anon, service_role;
grant execute on function private.app_repeat_photo_ok(jsonb) to authenticated;

-- 식사 하루 목표 검사: 숫자 칸 1~4개, 다른 키 거절.
create function private.app_repeat_goal_ok(p_goal jsonb)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  k text;
  num numeric;
begin
  if p_goal is null or pg_catalog.jsonb_typeof(p_goal) <> 'object'
     or p_goal = '{}'::jsonb
     or (p_goal - 'kcal' - 'carb_g' - 'protein_g' - 'fat_g') <> '{}'::jsonb then
    return false;
  end if;
  for k in select key from pg_catalog.jsonb_object_keys(p_goal) as e(key) loop
    if pg_catalog.jsonb_typeof(p_goal -> k) <> 'number' then
      return false;
    end if;
    num := (p_goal ->> k)::numeric;
    if k = 'kcal' then
      if num < 1 or num > 10000 then
        return false;
      end if;
    elsif num < 1 or num > 2000 then
      return false;
    end if;
  end loop;
  return true;
end
$$;
revoke all on function private.app_repeat_goal_ok(jsonb) from public, anon, service_role;
grant execute on function private.app_repeat_goal_ok(jsonb) to authenticated;

alter table public.app_repeat_entries drop constraint app_repeat_entries_photo_check;
alter table public.app_repeat_entries add constraint app_repeat_entries_photo_check check (private.app_repeat_photo_ok(photo));

alter table public.app_repeat_tracks drop constraint app_repeat_tracks_fields_check;
alter table public.app_repeat_tracks add constraint app_repeat_tracks_fields_check check (
  jsonb_typeof(fields) = 'object'
  and (fields - 'number_unit' - 'minutes' - 'memo' - 'goal') = '{}'::jsonb
  and (case when fields ? 'number_unit' then 1 else 0 end + case when fields ? 'minutes' then 1 else 0 end
       + case when fields ? 'memo' then 1 else 0 end) <= case when shape = 'check' then 2 else 0 end
  and (not fields ? 'number_unit' or (jsonb_typeof(fields -> 'number_unit') = 'string' and char_length(fields ->> 'number_unit') between 1 and 6))
  and (not fields ? 'minutes' or fields -> 'minutes' = 'true'::jsonb)
  and (not fields ? 'memo' or fields -> 'memo' = 'true'::jsonb)
  and (not fields ? 'goal' or (shape = 'meal' and private.app_repeat_goal_ok(fields -> 'goal'))));

-- 사후 확인: 정책·권한 그대로, 새 함수 INVOKER·search_path 고정·authenticated만, 검사 둘이 새 함수를 쓴다. 다르면 전체 취소.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = to_regclass('public.app_repeat_entries'))
     or not (select relrowsecurity from pg_class where oid = to_regclass('public.app_repeat_tracks'))
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_repeat_entries') and polpermissive) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_repeat_tracks') and polpermissive) <> 1
     or has_table_privilege('anon', 'public.app_repeat_entries', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_repeat_tracks', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_repeat_entries', 'delete')
     or not has_column_privilege('authenticated', 'public.app_repeat_entries', 'photo', 'update')
     or has_column_privilege('authenticated', 'public.app_repeat_tracks', 'shape', 'update')
     or (select count(*) from pg_proc where oid in (to_regprocedure('private.app_repeat_photo_ok(jsonb)'), to_regprocedure('private.app_repeat_goal_ok(jsonb)'))
         and not prosecdef and proconfig = array['search_path=""'] and provolatile = 'i'
         and not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('service_role', oid, 'execute')
         and has_function_privilege('authenticated', oid, 'execute')) <> 2
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_repeat_entries')
         and conname = 'app_repeat_entries_photo_check' and pg_get_constraintdef(oid) like '%app_repeat_photo_ok%') <> 1
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_repeat_tracks')
         and conname = 'app_repeat_tracks_fields_check' and pg_get_constraintdef(oid) like '%app_repeat_goal_ok%') <> 1 then
    raise exception 'REPEAT_MEAL_PHOTO_GOAL_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261213120000', 'repeat_meal_photo_goal', array['MEALPHOTO: app_repeat_entries.photo accepts 1-4 refs (ph phone id / att diary attachment / gd) via private.app_repeat_photo_ok; app_repeat_tracks.fields accepts meal goal (kcal/carb_g/protein_g/fat_g) via private.app_repeat_goal_ok. Invoker functions, authenticated execute only, no policy or table grant change.']);
commit;
