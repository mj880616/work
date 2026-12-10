begin;
-- 20261210110000_record_notes_writeback의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 함수 지우기를 받지 않을 수 있음).
-- 저장 함수 하나와 도움 함수 둘, 이번 기록 1행을 지운다. 표·칸·정책·트리거·DB-1 거울은 처음부터 바뀌지 않았다.
-- 되돌린 뒤 노트 편집기는 기록 노트를 이 함수로 저장할 수 없다(화면 PR이 배포돼 있으면 날짜 줄 고치기 저장이 거절 — 기록 화면은 그대로).
-- 이미 저장된 고침(조직 기록·사업 보고 행)은 그대로 남는다(되돌리기는 기록 내용을 바꾸지 않음).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261210110000' and name = 'record_notes_writeback') <> 1 then
    raise exception 'RECORD_NOTES_WRITEBACK_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop function if exists public.app_record_note_save(uuid, jsonb, timestamptz, jsonb);
drop function if exists private.app_record_writeback_plain(jsonb);
drop function if exists private.app_record_writeback_day(text);

delete from supabase_migrations.schema_migrations where version = '20261210110000' and name = 'record_notes_writeback';
commit;
