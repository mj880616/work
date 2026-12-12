begin;
-- HAB-모양바꾸기(요청 #4270, 설계 docs/design/repeat-tracks.md 2-2·3·13절 3판). 20261212110000_repeat_tracks 뒤.
-- 1) 음주 = 기록만: 이미 만들어진 음주 챙길 것의 주기를 '기록만'으로 한 번 맞추고(per_week·weekdays 비움),
--    표 제약 app_repeat_tracks_drink_log_check로 음주 + 기록만 외 주기를 거절한다(화면·Claude 쓰기 도구 어느 길이든).
-- 2) 모양 바꾸기: 기록 줄 외래 키를 (track_id, workspace_id, kind) → (track_id, workspace_id)로 바꾼다.
--    휴지통으로 간 옛 모양 줄이 남아도 모양을 바꿀 수 있게 하기 위해서다. 그 대신 '살아 있는 줄의 kind = 챙길 것의 모양'은
--    새 트리거 private.app_repeat_entry_kind_check()(INVOKER)가 넣을 때·휴지통에서 되살릴 때마다 본다
--    (챙길 것 줄을 FOR SHARE로 읽어, 같은 때 모양을 바꾸는 쪽이 끝난 뒤의 모양으로 판정).
-- 3) public.app_repeat_track_reshape(...) (SECURITY DEFINER, search_path ''): 모양 바꾸기 하나뿐인 길.
--    주인 확인(private.app_is_workspace_owner) → 판 확인(updated_at이 화면이 본 값과 같아야) → 새 모양과 다른 살아 있는 기록 줄 수 n.
--    n > 0인데 화면이 그 수를 확인해 보내지 않았으면 아무것도 바꾸지 않고 {status:'confirm', count:n}.
--    확인했으면 그 n줄을 휴지통(deleted_at = 지금)으로 보내고 모양·이름·주기·기록 칸을 한 번에 바꾼다.
--    되돌리기: 옛 모양으로 다시 부르며 p_restore_at(휴지통에 보낸 시각)을 주면, 그때 보낸 그 모양 줄만 되살린다.
--    모양 칸은 여전히 authenticated에게 고치기 권한이 없다(이 함수만 바꾼다). '했음' 줄은 그대로 둔다.
-- 안 하는 것: 정책·표 권한 변경, anon·PUBLIC·service_role 권한, 기존 함수 교체, 확장, rtw_* 객체.
-- 짝 파일: docs/20261212213000_repeat_track_reshape.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212213000')
     or not exists (select 1 from supabase_migrations.schema_migrations where version = '20261212110000')
     or to_regclass('public.app_repeat_tracks') is null
     or to_regclass('public.app_repeat_entries') is null
     or to_regprocedure('public.app_repeat_track_reshape(uuid,timestamptz,text,text,text,integer,integer[],jsonb,integer,timestamptz)') is not null
     or to_regprocedure('private.app_repeat_entry_kind_check()') is not null
     or exists (select 1 from pg_constraint where conname = 'app_repeat_tracks_drink_log_check')
     or (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = to_regclass('public.app_repeat_entries') and conname = 'app_repeat_entries_track_fkey')
        is distinct from 'FOREIGN KEY (track_id, workspace_id, kind) REFERENCES app_repeat_tracks(id, workspace_id, shape) ON DELETE CASCADE'
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'REPEAT_TRACK_RESHAPE_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 음주 한 번 정리 + 제약.
update public.app_repeat_tracks
   set cadence = 'log', per_week = null, weekdays = null
 where shape = 'drink' and cadence <> 'log';
alter table public.app_repeat_tracks
  add constraint app_repeat_tracks_drink_log_check check (shape <> 'drink' or cadence = 'log');

-- 2) 기록 줄 외래 키: kind 빼고 작업공간 맞춤만(챙길 것과 작업공간이 다르면 여전히 거절).
alter table public.app_repeat_entries drop constraint app_repeat_entries_track_fkey;
alter table public.app_repeat_entries
  add constraint app_repeat_entries_track_fkey foreign key (track_id, workspace_id)
  references public.app_repeat_tracks (id, workspace_id) on delete cascade;

-- 살아 있는 줄의 kind는 챙길 것의 모양과 같아야 한다(넣을 때·되살릴 때·kind가 바뀔 때).
create function private.app_repeat_entry_kind_check()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_shape text;
begin
  if new.deleted_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.deleted_at is null and new.kind = old.kind and new.track_id = old.track_id then
    return new;
  end if;
  select t.shape into v_shape from public.app_repeat_tracks t where t.id = new.track_id for share;
  if v_shape is distinct from new.kind then
    raise exception using errcode = '23514', message = 'REPEAT_ENTRY_KIND_MISMATCH';
  end if;
  return new;
end
$$;
revoke all on function private.app_repeat_entry_kind_check() from public, anon, authenticated, service_role;

create trigger app_repeat_entries_a_kind
before insert or update on public.app_repeat_entries
for each row execute function private.app_repeat_entry_kind_check();

-- 3) 모양 바꾸기(이름·주기·기록 칸도 같은 번에).
create function public.app_repeat_track_reshape(
  p_track_id uuid,
  p_updated_at timestamptz,
  p_shape text,
  p_name text,
  p_cadence text,
  p_per_week integer,
  p_weekdays integer[],
  p_fields jsonb,
  p_trash integer,
  p_restore_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_row public.app_repeat_tracks%rowtype;
  v_live integer;
  v_restored integer := 0;
  v_at timestamptz := pg_catalog.now();
begin
  select t.workspace_id into v_ws from public.app_repeat_tracks t where t.id = p_track_id;
  if v_ws is null or not private.app_is_workspace_owner(v_ws) then
    raise exception using errcode = '42501', message = 'REPEAT_TRACK_NOT_FOUND';
  end if;
  select * into v_row from public.app_repeat_tracks t where t.id = p_track_id for update;
  if p_updated_at is null or v_row.updated_at <> p_updated_at then
    return pg_catalog.jsonb_build_object('status', 'stale');
  end if;
  if p_shape is null or p_shape not in ('check', 'sets', 'distance', 'meal', 'drink') then
    raise exception using errcode = '22023', message = 'REPEAT_TRACK_SHAPE_INVALID';
  end if;

  select pg_catalog.count(*)::integer into v_live from public.app_repeat_entries e
   where e.track_id = v_row.id and e.deleted_at is null and e.kind <> p_shape;
  if v_live > 0 and p_trash is distinct from v_live then
    return pg_catalog.jsonb_build_object('status', 'confirm', 'count', v_live);
  end if;
  if v_live > 0 then
    update public.app_repeat_entries e
       set deleted_at = v_at
     where e.track_id = v_row.id and e.deleted_at is null and e.kind <> p_shape;
  end if;

  update public.app_repeat_tracks t
     set shape = p_shape,
         name = p_name,
         cadence = p_cadence,
         per_week = p_per_week::smallint,
         weekdays = p_weekdays::smallint[],
         fields = coalesce(p_fields, '{}'::jsonb)
   where t.id = v_row.id
  returning * into v_row;

  if p_restore_at is not null then
    update public.app_repeat_entries e
       set deleted_at = null
     where e.track_id = v_row.id and e.deleted_at = p_restore_at and e.kind = p_shape;
    get diagnostics v_restored = row_count;
  end if;

  return pg_catalog.jsonb_build_object(
    'status', 'ok',
    'track', pg_catalog.jsonb_build_object(
      'id', v_row.id, 'name', v_row.name, 'shape', v_row.shape, 'cadence', v_row.cadence,
      'per_week', v_row.per_week, 'weekdays', pg_catalog.to_jsonb(v_row.weekdays), 'fields', v_row.fields,
      'remind_at', v_row.remind_at, 'in_review', v_row.in_review, 'sort', v_row.sort,
      'archived_at', v_row.archived_at, 'created_at', v_row.created_at, 'updated_at', v_row.updated_at),
    'trashed', v_live,
    'trashed_at', case when v_live > 0 then v_at end,
    'restored', v_restored);
end
$$;
revoke all on function public.app_repeat_track_reshape(uuid, timestamptz, text, text, text, integer, integer[], jsonb, integer, timestamptz) from public, anon, service_role;
grant execute on function public.app_repeat_track_reshape(uuid, timestamptz, text, text, text, integer, integer[], jsonb, integer, timestamptz) to authenticated;

do $$
begin
  if exists (select 1 from public.app_repeat_tracks where shape = 'drink' and cadence <> 'log')
     or (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = to_regclass('public.app_repeat_entries') and conname = 'app_repeat_entries_track_fkey')
        is distinct from 'FOREIGN KEY (track_id, workspace_id) REFERENCES app_repeat_tracks(id, workspace_id) ON DELETE CASCADE'
     or not exists (select 1 from pg_constraint where conrelid = to_regclass('public.app_repeat_tracks') and conname = 'app_repeat_tracks_drink_log_check' and convalidated)
     or (select count(*) from pg_proc
          where oid = to_regprocedure('public.app_repeat_track_reshape(uuid,timestamptz,text,text,text,integer,integer[],jsonb,integer,timestamptz)')
            and prosecdef and proconfig = array['search_path=""']
            and has_function_privilege('authenticated', oid, 'execute')
            and not has_function_privilege('anon', oid, 'execute')
            and not has_function_privilege('service_role', oid, 'execute')) <> 1
     or (select count(*) from pg_proc
          where oid = to_regprocedure('private.app_repeat_entry_kind_check()')
            and not prosecdef and proconfig = array['search_path=""']
            and not has_function_privilege('anon', oid, 'execute')
            and not has_function_privilege('authenticated', oid, 'execute')) <> 1
     or not exists (select 1 from pg_trigger where tgname = 'app_repeat_entries_a_kind' and tgenabled = 'O'
                     and tgrelid = to_regclass('public.app_repeat_entries'))
     or has_column_privilege('authenticated', 'public.app_repeat_tracks', 'shape', 'update')
     or has_table_privilege('anon', 'public.app_repeat_tracks', 'select,insert,update,delete') then
    raise exception 'REPEAT_TRACK_RESHAPE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212213000', 'repeat_track_reshape', array['HAB-모양바꾸기: drink tracks -> cadence log (one-time) + check drink=log; entries fkey (track_id, workspace_id) + invoker trigger app_repeat_entries_a_kind (live kind = track shape, FOR SHARE); public.app_repeat_track_reshape definer (owner, version check, confirm count, trash other-kind live entries, restore by trashed_at). No policy/grant widening, no anon/PUBLIC/service_role.']);
commit;
