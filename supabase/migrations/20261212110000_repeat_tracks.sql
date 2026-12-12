begin;
-- HAB-DB(요청 #4184, 설계 docs/design/repeat-tracks.md 3절·2-2절, 사용자 결정 12/12 09:45 '일단 시안대로' = 8절 추천 1~17).
-- '꾸준히'(반복해서 챙기는 것) 기록의 저장소. 1판(챙길 것·날짜별 했음) + 2판(하루 여러 줄 기록: 세트·거리·식사·음주)을 한 번에.
--  1) public.app_repeat_tracks  : 챙길 것 하나(이름 1~20자, 모양 check/sets/distance/meal/drink, 주기 daily/weekly_n/weekdays/log,
--                                 기록 칸 fields(check 모양만, number_unit·minutes·memo 중 2개까지), 알림 시각, 정리에 넣기, 순서, 보관).
--                                 지우기 권한 없음(그만 챙기기 = archived_at). 모양은 만든 뒤 바꾸지 않음(고치기 권한 없음).
--  2) public.app_repeat_checks  : (챙길 것, 날짜) 한 줄 = 했음. 숫자·분·메모(하루 합계 하나). 풀기 = 지우기.
--  3) public.app_repeat_entries : 하루 여러 줄(kind sets/distance/meal/drink, data 모양은 private.app_repeat_data_ok 하나가 검사).
--                                 지우기 권한 없음(휴지통 = deleted_at). 출처 app/garmin/fit/claude, 같은 출처 같은 source_ref는 한 줄.
--  4) 함수 private.app_repeat_data_ok(text, jsonb) — 표 제약이 쓰는 모양 검사(INVOKER, 읽기 없음).
--     트리거 함수 private.app_repeat_entry_before()(INVOKER) — 넣을 때 그 챙길 것 그날 50줄 상한 + 그날 '했음' 줄을 저절로 만듦,
--     고칠 때 updated_at을 서버 시각으로. private.app_repeat_touch()(INVOKER) — 챙길 것·했음 고칠 때 updated_at.
-- 작업공간 맞춤: checks·entries는 (track_id, workspace_id)를 tracks에 외래 키로 묶는다 → 클라이언트가 보낸 작업공간이 그 챙길 것의
--   작업공간과 다르면 거절(클라이언트 값 안 믿음). entries는 (track_id, workspace_id, kind)를 tracks(id, workspace_id, shape)에 묶어
--   모양과 kind가 다르면 거절.
-- 권한: 세 표 모두 RLS 켬, authenticated 정책 하나(작업공간 주인 private.app_is_workspace_owner), 칸 단위 넣기·고치기.
--   anon·PUBLIC·service_role 없음. 공유(app_collab_*)·운영자 화면·AI 재료로 열리지 않는다.
-- 안 하는 것: 기존 표·정책·자료 변경, SECURITY DEFINER, 확장, rtw_* 객체, 구글 캘린더 쓰기.
-- 짝 파일: docs/20261212110000_repeat_tracks.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212110000')
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_repeat_tracks') is not null
     or to_regclass('public.app_repeat_checks') is not null
     or to_regclass('public.app_repeat_entries') is not null
     or to_regprocedure('private.app_repeat_data_ok(text,jsonb)') is not null
     or to_regprocedure('private.app_repeat_entry_before()') is not null
     or to_regprocedure('private.app_repeat_touch()') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'REPEAT_TRACKS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 기록 줄 data 모양 검사(키 고정, 다른 키 거절). 표 제약에서 부르므로 IMMUTABLE, 표를 읽지 않는다.
create function private.app_repeat_data_ok(p_kind text, p_data jsonb)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  it jsonb;
  n integer;
  num numeric;
begin
  if p_data is null or pg_catalog.jsonb_typeof(p_data) <> 'object' then
    return false;
  end if;
  if p_kind = 'sets' then
    if (p_data - 'exercise' - 'sets') <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(p_data -> 'exercise') is distinct from 'string'
       or pg_catalog.char_length(p_data ->> 'exercise') not between 1 and 30
       or (p_data ->> 'exercise') <> pg_catalog.btrim(p_data ->> 'exercise')
       or (p_data ->> 'exercise') ~ '[[:cntrl:]]'
       or pg_catalog.jsonb_typeof(p_data -> 'sets') is distinct from 'array'
       or pg_catalog.jsonb_array_length(p_data -> 'sets') > 30 then
      return false;
    end if;
    for it in select x from pg_catalog.jsonb_array_elements(p_data -> 'sets') as e(x) loop
      if pg_catalog.jsonb_typeof(it) <> 'object' or (it - 'kg' - 'reps') <> '{}'::jsonb
         or pg_catalog.jsonb_typeof(it -> 'kg') is distinct from 'number'
         or pg_catalog.jsonb_typeof(it -> 'reps') is distinct from 'number' then
        return false;
      end if;
      num := (it ->> 'kg')::numeric;
      if num < 0 or num > 500 or (num * 2) <> pg_catalog.trunc(num * 2) then
        return false;
      end if;
      num := (it ->> 'reps')::numeric;
      if num < 1 or num > 100 or num <> pg_catalog.trunc(num) then
        return false;
      end if;
    end loop;
    return true;
  elsif p_kind = 'distance' then
    if (p_data - 'sport' - 'meters' - 'seconds' - 'avg_hr' - 'start') <> '{}'::jsonb
       or (p_data ->> 'sport') is null or (p_data ->> 'sport') not in ('run', 'swim')
       or pg_catalog.jsonb_typeof(p_data -> 'sport') <> 'string'
       or pg_catalog.jsonb_typeof(p_data -> 'meters') is distinct from 'number'
       or pg_catalog.jsonb_typeof(p_data -> 'seconds') is distinct from 'number' then
      return false;
    end if;
    num := (p_data ->> 'meters')::numeric;
    if num < 1 or num > 200000 or num <> pg_catalog.trunc(num) then
      return false;
    end if;
    num := (p_data ->> 'seconds')::numeric;
    if num < 1 or num > 86400 or num <> pg_catalog.trunc(num) then
      return false;
    end if;
    if p_data ? 'avg_hr' then
      if pg_catalog.jsonb_typeof(p_data -> 'avg_hr') <> 'number' then
        return false;
      end if;
      num := (p_data ->> 'avg_hr')::numeric;
      if num < 30 or num > 230 or num <> pg_catalog.trunc(num) then
        return false;
      end if;
    end if;
    if p_data ? 'start' and (pg_catalog.jsonb_typeof(p_data -> 'start') <> 'string'
       or (p_data ->> 'start') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
      return false;
    end if;
    return true;
  elsif p_kind = 'meal' then
    if (p_data - 'slot' - 'items') <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(p_data -> 'slot') is distinct from 'string'
       or (p_data ->> 'slot') not in ('breakfast', 'lunch', 'dinner', 'snack')
       or pg_catalog.jsonb_typeof(p_data -> 'items') is distinct from 'array'
       or pg_catalog.jsonb_array_length(p_data -> 'items') > 15 then
      return false;
    end if;
    for it in select x from pg_catalog.jsonb_array_elements(p_data -> 'items') as e(x) loop
      if pg_catalog.jsonb_typeof(it) <> 'object'
         or (it - 'name' - 'amount' - 'kcal' - 'carb_g' - 'protein_g' - 'fat_g' - 'ref') <> '{}'::jsonb
         or pg_catalog.jsonb_typeof(it -> 'name') is distinct from 'string'
         or pg_catalog.char_length(it ->> 'name') not between 1 and 40
         or (it ->> 'name') ~ '[[:cntrl:]]'
         or (it ? 'amount' and (pg_catalog.jsonb_typeof(it -> 'amount') <> 'string' or pg_catalog.char_length(it ->> 'amount') > 20))
         or (it ? 'ref' and (pg_catalog.jsonb_typeof(it -> 'ref') <> 'string' or pg_catalog.char_length(it ->> 'ref') not between 1 and 30)) then
        return false;
      end if;
      if it ? 'kcal' then
        if pg_catalog.jsonb_typeof(it -> 'kcal') <> 'number' then
          return false;
        end if;
        num := (it ->> 'kcal')::numeric;
        if num < 0 or num > 5000 then
          return false;
        end if;
      end if;
      foreach n in array array[1, 2, 3] loop
        if it ? (array['carb_g', 'protein_g', 'fat_g'])[n] then
          if pg_catalog.jsonb_typeof(it -> (array['carb_g', 'protein_g', 'fat_g'])[n]) <> 'number' then
            return false;
          end if;
          num := (it ->> (array['carb_g', 'protein_g', 'fat_g'])[n])::numeric;
          if num < 0 or num > 1000 then
            return false;
          end if;
        end if;
      end loop;
    end loop;
    return true;
  elsif p_kind = 'drink' then
    if (p_data - 'items') <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(p_data -> 'items') is distinct from 'array'
       or pg_catalog.jsonb_array_length(p_data -> 'items') not between 1 and 6 then
      return false;
    end if;
    for it in select x from pg_catalog.jsonb_array_elements(p_data -> 'items') as e(x) loop
      if pg_catalog.jsonb_typeof(it) <> 'object' or (it - 'type' - 'unit' - 'n') <> '{}'::jsonb
         or pg_catalog.jsonb_typeof(it -> 'type') is distinct from 'string'
         or (it ->> 'type') not in ('beer', 'soju', 'wine', 'makgeolli', 'other')
         or pg_catalog.jsonb_typeof(it -> 'unit') is distinct from 'string'
         or (it ->> 'unit') not in ('glass', 'bottle', 'can')
         or pg_catalog.jsonb_typeof(it -> 'n') is distinct from 'number' then
        return false;
      end if;
      num := (it ->> 'n')::numeric;
      if num < 0.5 or num > 50 or (num * 2) <> pg_catalog.trunc(num * 2) then
        return false;
      end if;
    end loop;
    return true;
  end if;
  return false;
end
$$;
revoke all on function private.app_repeat_data_ok(text, jsonb) from public, anon, service_role;
grant execute on function private.app_repeat_data_ok(text, jsonb) to authenticated;

-- 1) 챙길 것.
create table public.app_repeat_tracks (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  name text not null,
  shape text not null default 'check',
  cadence text not null default 'daily',
  per_week smallint,
  weekdays smallint[],
  fields jsonb not null default '{}'::jsonb,
  remind_at time,
  in_review boolean not null default false,
  sort integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_repeat_tracks_pkey primary key (id),
  constraint app_repeat_tracks_ws_key unique (id, workspace_id),
  constraint app_repeat_tracks_shape_key unique (id, workspace_id, shape),
  constraint app_repeat_tracks_name_check check (char_length(name) between 1 and 20 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  constraint app_repeat_tracks_shape_check check (shape in ('check', 'sets', 'distance', 'meal', 'drink')),
  constraint app_repeat_tracks_cadence_check check (
    (cadence = 'daily' and per_week is null and weekdays is null)
    or (cadence = 'weekly_n' and per_week is not null and per_week between 1 and 7 and weekdays is null)
    or (cadence = 'weekdays' and per_week is null and weekdays is not null and cardinality(weekdays) between 1 and 7
        and weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[] and array_position(weekdays, null) is null)
    or (cadence = 'log' and per_week is null and weekdays is null)),
  constraint app_repeat_tracks_fields_check check (
    jsonb_typeof(fields) = 'object'
    and (fields - 'number_unit' - 'minutes' - 'memo') = '{}'::jsonb
    and (case when fields ? 'number_unit' then 1 else 0 end + case when fields ? 'minutes' then 1 else 0 end
         + case when fields ? 'memo' then 1 else 0 end) <= case when shape = 'check' then 2 else 0 end
    and (not fields ? 'number_unit' or (jsonb_typeof(fields -> 'number_unit') = 'string' and char_length(fields ->> 'number_unit') between 1 and 6))
    and (not fields ? 'minutes' or fields -> 'minutes' = 'true'::jsonb)
    and (not fields ? 'memo' or fields -> 'memo' = 'true'::jsonb)),
  constraint app_repeat_tracks_sort_check check (sort between -1000000 and 1000000)
);
create index app_repeat_tracks_ws_idx on public.app_repeat_tracks (workspace_id, sort);

-- 2) 했음(날짜별 한 줄).
create table public.app_repeat_checks (
  track_id uuid not null,
  workspace_id uuid not null,
  day date not null,
  num numeric,
  minutes integer,
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_repeat_checks_pkey primary key (track_id, day),
  constraint app_repeat_checks_track_fkey foreign key (track_id, workspace_id)
    references public.app_repeat_tracks (id, workspace_id) on delete cascade,
  constraint app_repeat_checks_num_check check (num is null or (num >= 0 and num <= 1000000)),
  constraint app_repeat_checks_minutes_check check (minutes is null or minutes between 0 and 1440),
  constraint app_repeat_checks_memo_check check (memo is null or (char_length(memo) between 1 and 100 and memo !~ '[[:cntrl:]]')),
  constraint app_repeat_checks_day_check check (day between date '2000-01-01' and date '2100-12-31')
);
create index app_repeat_checks_ws_day_idx on public.app_repeat_checks (workspace_id, day);

-- 3) 하루 여러 줄 기록.
create table public.app_repeat_entries (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  track_id uuid not null,
  day date not null,
  kind text not null,
  data jsonb not null,
  photo jsonb,
  estimated boolean not null default false,
  source text not null default 'app',
  source_ref text,
  memo text,
  sort integer not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_repeat_entries_pkey primary key (id),
  constraint app_repeat_entries_track_fkey foreign key (track_id, workspace_id, kind)
    references public.app_repeat_tracks (id, workspace_id, shape) on delete cascade,
  constraint app_repeat_entries_kind_check check (kind in ('sets', 'distance', 'meal', 'drink')),
  constraint app_repeat_entries_data_check check (private.app_repeat_data_ok(kind, data)),
  constraint app_repeat_entries_photo_check check (photo is null or (
    jsonb_typeof(photo) = 'object' and (photo - 'src' - 'id') = '{}'::jsonb
    and photo ->> 'src' in ('gd', 'att') and jsonb_typeof(photo -> 'id') = 'string'
    and char_length(photo ->> 'id') between 1 and 300)),
  constraint app_repeat_entries_source_check check (source in ('app', 'garmin', 'fit', 'claude')),
  constraint app_repeat_entries_ref_check check (source_ref is null or (char_length(source_ref) between 1 and 100 and source_ref !~ '[[:cntrl:]]')),
  constraint app_repeat_entries_memo_check check (memo is null or (char_length(memo) between 1 and 100 and memo !~ '[[:cntrl:]]')),
  constraint app_repeat_entries_sort_check check (sort between -1000000 and 1000000),
  constraint app_repeat_entries_day_check check (day between date '2000-01-01' and date '2100-12-31')
);
create index app_repeat_entries_ws_day_idx on public.app_repeat_entries (workspace_id, day);
create index app_repeat_entries_track_day_idx on public.app_repeat_entries (track_id, day);
create unique index app_repeat_entries_source_ref_key on public.app_repeat_entries (workspace_id, source, source_ref) where source_ref is not null;

-- 넣을 때: 그 챙길 것 그날 50줄 상한(휴지통 줄 빼고) + 그날 '했음' 줄을 저절로. 고칠 때: updated_at 서버 시각.
-- INVOKER: 넣는 사람의 권한·RLS 그대로(남의 작업공간이면 '했음' 넣기도 RLS가 거절).
create function private.app_repeat_entry_before()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.app_repeat_entries e
         where e.track_id = new.track_id and e.day = new.day and e.deleted_at is null) >= 50 then
      raise exception using errcode = '23514', message = 'REPEAT_ENTRY_DAY_LIMIT';
    end if;
    insert into public.app_repeat_checks (track_id, workspace_id, day)
    values (new.track_id, new.workspace_id, new.day)
    on conflict (track_id, day) do nothing;
    return new;
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end
$$;
revoke all on function private.app_repeat_entry_before() from public, anon, authenticated, service_role;

create function private.app_repeat_touch()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$$;
revoke all on function private.app_repeat_touch() from public, anon, authenticated, service_role;

create trigger app_repeat_entries_before
before insert or update on public.app_repeat_entries
for each row execute function private.app_repeat_entry_before();
create trigger app_repeat_tracks_touch
before update on public.app_repeat_tracks
for each row execute function private.app_repeat_touch();
create trigger app_repeat_checks_touch
before update on public.app_repeat_checks
for each row execute function private.app_repeat_touch();

alter table public.app_repeat_tracks enable row level security;
alter table public.app_repeat_checks enable row level security;
alter table public.app_repeat_entries enable row level security;
revoke all on table public.app_repeat_tracks from public, anon, authenticated, service_role;
revoke all on table public.app_repeat_checks from public, anon, authenticated, service_role;
revoke all on table public.app_repeat_entries from public, anon, authenticated, service_role;

grant select on table public.app_repeat_tracks to authenticated;
grant insert (workspace_id, name, shape, cadence, per_week, weekdays, fields, remind_at, in_review, sort) on table public.app_repeat_tracks to authenticated;
grant update (name, cadence, per_week, weekdays, fields, remind_at, in_review, sort, archived_at) on table public.app_repeat_tracks to authenticated;
grant select, delete on table public.app_repeat_checks to authenticated;
grant insert (track_id, workspace_id, day, num, minutes, memo) on table public.app_repeat_checks to authenticated;
grant update (num, minutes, memo) on table public.app_repeat_checks to authenticated;
grant select on table public.app_repeat_entries to authenticated;
grant insert (workspace_id, track_id, day, kind, data, photo, estimated, memo, sort) on table public.app_repeat_entries to authenticated;
grant update (data, photo, estimated, memo, sort, deleted_at) on table public.app_repeat_entries to authenticated;

create policy repeat_tracks_owner_all on public.app_repeat_tracks for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
create policy repeat_checks_owner_all on public.app_repeat_checks for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
create policy repeat_entries_owner_all on public.app_repeat_entries for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

do $$
declare
  t regclass;
begin
  foreach t in array array['public.app_repeat_tracks'::regclass, 'public.app_repeat_checks'::regclass, 'public.app_repeat_entries'::regclass] loop
    if not (select relrowsecurity from pg_class where oid = t)
       or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('anon', t, 'select,insert,update,references')
       or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('service_role', t, 'select,insert,update,references')
       or not has_table_privilege('authenticated', t, 'select')
       or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
       or has_column_privilege('authenticated', t, 'created_at', 'insert')
       or has_column_privilege('authenticated', t, 'updated_at', 'update')
       or (select count(*) from pg_policy where polrelid = t) <> 1
       or exists (select 1 from pg_policy where polrelid = t and not (polroles = array[to_regrole('authenticated')::oid])) then
      raise exception 'REPEAT_TRACKS_POSTCHECK_FAILED; stop';
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.app_repeat_tracks', 'delete')
     or has_table_privilege('authenticated', 'public.app_repeat_entries', 'delete')
     or not has_table_privilege('authenticated', 'public.app_repeat_checks', 'delete')
     or has_column_privilege('authenticated', 'public.app_repeat_tracks', 'shape', 'update')
     or has_column_privilege('authenticated', 'public.app_repeat_entries', 'source', 'insert')
     or has_column_privilege('authenticated', 'public.app_repeat_entries', 'track_id', 'update')
     or (select count(*) from pg_proc where oid in (to_regprocedure('private.app_repeat_data_ok(text,jsonb)'),
           to_regprocedure('private.app_repeat_entry_before()'), to_regprocedure('private.app_repeat_touch()'))
         and not prosecdef and proconfig = array['search_path=""'] and not has_function_privilege('anon', oid, 'execute')
         and not has_function_privilege('service_role', oid, 'execute')) <> 3
     or (select count(*) from pg_trigger where tgenabled = 'O' and tgname in ('app_repeat_entries_before', 'app_repeat_tracks_touch', 'app_repeat_checks_touch')) <> 3 then
    raise exception 'REPEAT_TRACKS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212110000', 'repeat_tracks', array['HAB-DB: app_repeat_tracks/app_repeat_checks/app_repeat_entries (owner RLS, column grants, no delete on tracks/entries) + private.app_repeat_data_ok (invoker, shape check) + entry before trigger (day limit 50, auto check row) + touch triggers. No definer, no anon/PUBLIC/service_role.']);
commit;
