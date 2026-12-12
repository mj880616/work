begin;
-- 20261213010000_diary_ai_open의 짝 되돌리기. SQL Editor(폰 경로 C) 전용(자료 UPDATE가 있어 승인형 workflow rollback 모드가 받지 않는다).
-- 하는 것: 하루 기록 행의 AI 재료를 다시 끄고 → 'AI에 보내지 않음' 검사 조건을 되살리고 → 기록 1행을 지운다.
-- 먼저 할 것: ①-나(20261213020000_day_merge_work_to_diary)가 적용돼 있으면 그 짝 되돌리기를 먼저 실행한다(이 파일은 ①-나 기록이 있으면 멈춘다).
-- 앱 PR ②가 배포돼 있으면 하루 기록 저장이 ai_export_allowed=true를 보내므로, 이 되돌리기 전에 앱도 되돌린다(아니면 저장이 거절된다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in share row exclusive mode;
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213020000')
     or exists (select 1 from pg_constraint where conrelid = 'public.app_notes'::regclass and conname = 'app_notes_diary_private_check') then
    raise exception 'DIARY_AI_OPEN_ROLLBACK_BLOCKED; stop';
  end if;
end
$$;
update public.app_notes set ai_export_allowed = false where kind = 'diary' and ai_export_allowed = true;
alter table public.app_notes
  add constraint app_notes_diary_private_check check (kind <> 'diary' or ai_export_allowed = false);
delete from supabase_migrations.schema_migrations where version = '20261213010000' and name = 'diary_ai_open';
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213010000')
     or (select count(*) from pg_constraint where conrelid = 'public.app_notes'::regclass and conname = 'app_notes_diary_private_check' and convalidated) <> 1 then
    raise exception 'DIARY_AI_OPEN_ROLLBACK_INCOMPLETE; stop';
  end if;
end
$$;
commit;
