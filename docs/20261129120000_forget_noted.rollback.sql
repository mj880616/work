begin;
-- 20261129120000_forget_noted의 짝 되돌리기. 세 검사식을 noted 없는 앞 단계 모양으로 되돌리고 이번 기록 1행만 지운다.
-- noted 줄이 하나라도 있으면 멈춘다(값을 지워서 통과시키지 않는다 — 먼저 화면 PR을 이전 판으로 되돌리고, 그 줄을 어떻게 할지 정한 뒤 다시 계획한다).
-- 표 권한·정책·함수·트리거에는 손대지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_todo_feedback, public.app_journal_memorable, public.app_family_notes in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261129120000' and name = 'forget_noted') <> 1 then
    raise exception 'FORGET_NOTED_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_todo_feedback where outcome = 'noted')
     or exists (select 1 from public.app_journal_memorable where status = 'noted')
     or exists (select 1 from public.app_family_notes where status = 'noted') then
    raise exception 'FORGET_NOTED_ROLLBACK_BLOCKED: noted rows saved; decide them first';
  end if;
end
$$;

alter table public.app_todo_feedback drop constraint app_todo_feedback_outcome_check;
alter table public.app_todo_feedback add constraint app_todo_feedback_outcome_check check (
  outcome in ('tasked', 'already_tasked', 'done', 'dismissed', 'not_mine'));

alter table public.app_journal_memorable drop constraint app_journal_memorable_status_check;
alter table public.app_journal_memorable add constraint app_journal_memorable_status_check check (
  status in ('suggested', 'kept', 'dropped'));

alter table public.app_family_notes drop constraint app_family_notes_status_check;
alter table public.app_family_notes add constraint app_family_notes_status_check check (
  status in ('new', 'kept', 'tasked', 'scheduled', 'dismissed'));

delete from supabase_migrations.schema_migrations where version = '20261129120000' and name = 'forget_noted';
commit;
