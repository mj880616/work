begin;
-- 20261210210000_record_notes_backfill의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 표·함수·트리거 지우기를 받지 않는다).
-- 소급 장치(실행 표 트리거·함수·실행 표)와 기록 1행을 지운다.
-- 소급이 만든 조직 노트·보고 노트·폴더는 거울(DB-1)이 새 기록에 만드는 것과 같은 기록 노트라 그대로 남고, 다음 기록 저장 때도 계속 맞춰진다
-- (사람이 그 사이 넣은 글·사진 보존). 옛 기록·업데이트·연결 행은 처음부터 바뀌지 않았다. 노트를 치우는 일은 따로 정한다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261210210000' and name = 'record_notes_backfill') <> 1 then
    raise exception 'RECORD_NOTES_BACKFILL_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop trigger if exists app_record_note_backfill_run on public.app_record_note_backfill_runs;
drop function if exists private.app_record_note_backfill();
drop table if exists public.app_record_note_backfill_runs;

delete from supabase_migrations.schema_migrations where version = '20261210210000' and name = 'record_notes_backfill';
commit;
