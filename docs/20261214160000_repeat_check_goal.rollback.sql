begin;
-- 20261214160000_repeat_check_goal의 짝 되돌리기(SQL Editor·폰 경로 C 전용).
-- 지우기 전에 화면을 이전 판으로 되돌린다(새 화면은 걸음 목표 저장이 거절되면 저장 실패 알림을 띄운다).
-- 되돌리는 것: 기록 칸 검사를 앞 판(식사 목표만) 문구로, 새 함수 하나, 이번 기록 1행.
-- 이미 걸음 목표(했다·안 했다 습관의 goal)가 있으면 지우지 않고 멈춘다(자료를 지워 통과시키지 않음 — 화면에서 목표를 비운 뒤 다시 실행).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261214160000' and name = 'repeat_check_goal') <> 1 then
    raise exception 'REPEAT_CHECK_GOAL_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_repeat_tracks where shape = 'check' and fields ? 'goal') then
    raise exception 'REPEAT_CHECK_GOAL_ROLLBACK_BLOCKED: check goals in use';
  end if;
end
$$;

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

drop function private.app_repeat_check_goal_ok(jsonb);

delete from supabase_migrations.schema_migrations
  where version = '20261214160000' and name = 'repeat_check_goal';
commit;
