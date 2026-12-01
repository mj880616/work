begin;
-- FORGET-참고함(2026-11-29 사용자 결정 "참고함은 무시와 구분하기 위한 개념. 도움은 됐다는 소리. 무시는 도움도 안 됐다는 소리."):
-- 잊지 말기 줄 [참고함] = 할 일·일정·노트로 옮기지는 않지만 알려 준 것이 도움이 됨. [무시](도움 안 됨)와 다른 값으로 남긴다.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"으로만 한다(이 브랜치는 적용 직전 정지).
--
-- 무엇: 세 표의 값 검사식 하나씩에 'noted' 한 값만 더한다(지우고 같은 이름으로 다시 만듦). 다른 검사식·칸·권한·정책·RLS·함수·트리거·기존 줄은 그대로다.
--   1) public.app_todo_feedback.app_todo_feedback_outcome_check: 누른 결과 기록(AI 환류 예시). 후보 표(app_todo_candidates)는 바꾸지 않는다 —
--      참고한 후보는 기존 'dismissed' 상태로 빠지고, 무시와 다른 점은 이 결과 기록 'noted'가 맡는다([내 일 아님]·[이미 할 일에 있음]과 같은 방식).
--   2) public.app_journal_memorable.app_journal_memorable_status_check: 소식 줄 상태 suggested·kept·dropped + noted.
--   3) public.app_family_notes.app_family_notes_status_check: 가족 줄 상태 new·kept·tasked·scheduled·dismissed + noted(결정 시각 검사식은 그대로라 noted도 decided_at 필요).
-- 앞 단계: 세 표를 만든·바꾼 migration 기록이 있어야 한다(없거나 검사식이 이미 달라졌으면 멈춘다).
-- 짝: docs/20261129120000_forget_noted.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_todo_feedback, public.app_journal_memorable, public.app_family_notes in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261129120000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261103210000' and name = 'todo_feedback_already_tasked') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261103230000' and name = 'journal_memorable') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261105100000' and name = 'family_notes') <> 1
     or to_regclass('public.app_todo_feedback') is null
     or to_regclass('public.app_journal_memorable') is null
     or to_regclass('public.app_family_notes') is null
     -- 지금 검사식이 앞 단계 그대로(noted 없음, 기존 값 모두 있음, 검증됨).
     or (select count(*) from pg_constraint where conrelid = 'public.app_todo_feedback'::regclass and conname = 'app_todo_feedback_outcome_check'
         and contype = 'c' and convalidated and pg_get_constraintdef(oid) ~ 'already_tasked' and pg_get_constraintdef(oid) ~ 'not_mine'
         and pg_get_constraintdef(oid) ~ 'dismissed' and pg_get_constraintdef(oid) !~ 'noted') <> 1
     or (select count(*) from pg_constraint where conrelid = 'public.app_journal_memorable'::regclass and conname = 'app_journal_memorable_status_check'
         and contype = 'c' and convalidated and pg_get_constraintdef(oid) ~ 'suggested' and pg_get_constraintdef(oid) ~ 'kept'
         and pg_get_constraintdef(oid) ~ 'dropped' and pg_get_constraintdef(oid) !~ 'noted') <> 1
     or (select count(*) from pg_constraint where conrelid = 'public.app_family_notes'::regclass and conname = 'app_family_notes_status_check'
         and contype = 'c' and convalidated and pg_get_constraintdef(oid) ~ 'scheduled' and pg_get_constraintdef(oid) ~ 'tasked'
         and pg_get_constraintdef(oid) ~ 'dismissed' and pg_get_constraintdef(oid) !~ 'noted') <> 1
     or (select count(*) from pg_class where oid in ('public.app_todo_feedback'::regclass, 'public.app_journal_memorable'::regclass, 'public.app_family_notes'::regclass) and relrowsecurity) <> 3 then
    raise exception 'FORGET_NOTED_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_todo_feedback drop constraint app_todo_feedback_outcome_check;
alter table public.app_todo_feedback add constraint app_todo_feedback_outcome_check check (
  outcome in ('tasked', 'already_tasked', 'done', 'dismissed', 'not_mine', 'noted'));

alter table public.app_journal_memorable drop constraint app_journal_memorable_status_check;
alter table public.app_journal_memorable add constraint app_journal_memorable_status_check check (
  status in ('suggested', 'kept', 'dropped', 'noted'));

alter table public.app_family_notes drop constraint app_family_notes_status_check;
alter table public.app_family_notes add constraint app_family_notes_status_check check (
  status in ('new', 'kept', 'tasked', 'scheduled', 'dismissed', 'noted'));

-- 사후 확인: 세 검사식이 noted를 알고 검증됨, RLS 켜짐, anon 권한 없음. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_constraint where conrelid = 'public.app_todo_feedback'::regclass and conname = 'app_todo_feedback_outcome_check' and convalidated
        and pg_get_constraintdef(oid) ~ 'noted' and pg_get_constraintdef(oid) ~ 'already_tasked' and pg_get_constraintdef(oid) ~ 'not_mine') <> 1
     or (select count(*) from pg_constraint where conrelid = 'public.app_journal_memorable'::regclass and conname = 'app_journal_memorable_status_check' and convalidated
        and pg_get_constraintdef(oid) ~ 'noted' and pg_get_constraintdef(oid) ~ 'dropped') <> 1
     or (select count(*) from pg_constraint where conrelid = 'public.app_family_notes'::regclass and conname = 'app_family_notes_status_check' and convalidated
        and pg_get_constraintdef(oid) ~ 'noted' and pg_get_constraintdef(oid) ~ 'scheduled') <> 1
     or (select count(*) from pg_class where oid in ('public.app_todo_feedback'::regclass, 'public.app_journal_memorable'::regclass, 'public.app_family_notes'::regclass) and relrowsecurity) <> 3
     or has_table_privilege('anon', 'public.app_todo_feedback', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_journal_memorable', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_family_notes', 'select,insert,update,delete') then
    raise exception 'FORGET_NOTED_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261129120000', 'forget_noted', array['FORGET-참고함: value checks app_todo_feedback_outcome_check, app_journal_memorable_status_check and app_family_notes_status_check each also accept noted; no new column, grants, policies, functions, triggers or rows']);
commit;
