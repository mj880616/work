begin;
-- 20261212110000_repeat_tracks의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: '꾸준히' 표 세 개(챙길 것·했음·기록 줄 — 그 안의 기록도 함께 사라짐), 검사·트리거 함수 세 개, 기록 1행.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261212110000' and name = 'repeat_tracks') <> 1 then
    raise exception 'REPEAT_TRACKS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table if exists public.app_repeat_entries;
drop table if exists public.app_repeat_checks;
drop table if exists public.app_repeat_tracks;
drop function if exists private.app_repeat_entry_before();
drop function if exists private.app_repeat_touch();
drop function if exists private.app_repeat_data_ok(text, jsonb);
delete from supabase_migrations.schema_migrations where version = '20261212110000' and name = 'repeat_tracks';
commit;
