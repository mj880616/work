begin;
-- 20261213120000_repeat_meal_photo_goal의 짝 되돌리기(SQL Editor·폰 경로 C 전용).
-- 지우기 전에 화면을 이전 판으로 되돌린다(새 화면은 사진 가리키기·하루 목표 저장이 거절되면 그 둘만 '남기지 못했어요'로 알린다).
-- 되돌리는 것: 사진 검사와 기록 칸 검사를 앞 판 문구로, 새 함수 둘, 이번 기록 1행.
-- 이미 새 모양(사진 여러 장·폰 사진·하루 목표)이 있으면 지우지 않고 멈춘다(자료를 지워 통과시키지 않음 — 화면에서 지운 뒤 다시 실행).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261213120000' and name = 'repeat_meal_photo_goal') <> 1 then
    raise exception 'REPEAT_MEAL_PHOTO_GOAL_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_repeat_entries where photo is not null and jsonb_typeof(photo) <> 'object') then
    raise exception 'REPEAT_MEAL_PHOTO_GOAL_ROLLBACK_BLOCKED: photo lists in use';
  end if;
  if exists (select 1 from public.app_repeat_tracks where fields ? 'goal') then
    raise exception 'REPEAT_MEAL_PHOTO_GOAL_ROLLBACK_BLOCKED: meal goals in use';
  end if;
end
$$;

alter table public.app_repeat_entries drop constraint app_repeat_entries_photo_check;
alter table public.app_repeat_entries add constraint app_repeat_entries_photo_check check (photo is null or (
  jsonb_typeof(photo) = 'object' and (photo - 'src' - 'id') = '{}'::jsonb
  and photo ->> 'src' in ('gd', 'att') and jsonb_typeof(photo -> 'id') = 'string'
  and char_length(photo ->> 'id') between 1 and 300));

alter table public.app_repeat_tracks drop constraint app_repeat_tracks_fields_check;
alter table public.app_repeat_tracks add constraint app_repeat_tracks_fields_check check (
  jsonb_typeof(fields) = 'object'
  and (fields - 'number_unit' - 'minutes' - 'memo') = '{}'::jsonb
  and (case when fields ? 'number_unit' then 1 else 0 end + case when fields ? 'minutes' then 1 else 0 end
       + case when fields ? 'memo' then 1 else 0 end) <= case when shape = 'check' then 2 else 0 end
  and (not fields ? 'number_unit' or (jsonb_typeof(fields -> 'number_unit') = 'string' and char_length(fields ->> 'number_unit') between 1 and 6))
  and (not fields ? 'minutes' or fields -> 'minutes' = 'true'::jsonb)
  and (not fields ? 'memo' or fields -> 'memo' = 'true'::jsonb));

drop function private.app_repeat_goal_ok(jsonb);
drop function private.app_repeat_photo_ok(jsonb);

delete from supabase_migrations.schema_migrations
  where version = '20261213120000' and name = 'repeat_meal_photo_goal';
commit;
