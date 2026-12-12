begin;
-- 20261212213000_repeat_track_reshape의 짝 되돌리기(SQL Editor·폰 경로 C 전용). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 모양 바꾸기 함수·kind 확인 트리거·음주=기록만 제약, 기록 줄 외래 키를 (track_id, workspace_id, kind)로, 기록 1행.
-- 되돌리지 않는 것: 음주 챙길 것의 주기를 '기록만'으로 맞춘 한 번 정리(설계대로의 값이라 그대로 둔다).
-- 막힘: 모양을 바꾼 뒤 휴지통에 남은 옛 모양 기록 줄이 있으면 옛 외래 키를 다시 걸 수 없어 멈춘다(개수만 알림, 지우지 않음).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261212213000' and name = 'repeat_track_reshape') <> 1 then
    raise exception 'REPEAT_TRACK_RESHAPE_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_repeat_entries e join public.app_repeat_tracks t on t.id = e.track_id where e.kind <> t.shape) then
    raise exception 'REPEAT_TRACK_RESHAPE_ROLLBACK_BLOCKED: % entries of an old shape remain',
      (select count(*) from public.app_repeat_entries e join public.app_repeat_tracks t on t.id = e.track_id where e.kind <> t.shape);
  end if;
end
$$;

drop function if exists public.app_repeat_track_reshape(uuid, timestamptz, text, text, text, integer, integer[], jsonb, integer, timestamptz);
drop trigger if exists app_repeat_entries_a_kind on public.app_repeat_entries;
drop function if exists private.app_repeat_entry_kind_check();
alter table public.app_repeat_tracks drop constraint if exists app_repeat_tracks_drink_log_check;
alter table public.app_repeat_entries drop constraint if exists app_repeat_entries_track_fkey;
alter table public.app_repeat_entries
  add constraint app_repeat_entries_track_fkey foreign key (track_id, workspace_id, kind)
  references public.app_repeat_tracks (id, workspace_id, shape) on delete cascade;
delete from supabase_migrations.schema_migrations where version = '20261212213000' and name = 'repeat_track_reshape';
commit;
