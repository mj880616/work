begin;
-- DAY-합치기 ①-가(요청 #4273, 사용자 결정 2026-12-12 22:11 "하루 기록도 AI 재료로 써도 된다, 가를 필요 없음", 규칙 PR #4280).
-- 설계 docs/design/day-merge.md(가안). 하루 기록(app_notes kind='diary')을 '오늘 한 일'의 원본으로 쓰기 전에, 하루 기록에만 걸린
-- 'AI에 보내지 않음' DB 제약(app_notes_diary_private_check)을 걷어 내고, 그 제약 때문에 꺼져 있던 하루 기록 행의 ai_export_allowed를 켠다.
-- 바꾸지 않는 것: 주인만 RLS(notes_owner_all)·표 권한·다른 검사 조건(하루 1행 색인, 글 길이, 업무일지 줄 규칙)·트리거·함수.
-- 하루 기록 행의 글·사진·updated_at은 건드리지 않는다(켜기만 함 — 열려 있는 편집기의 판 확인이 흔들리지 않게).
-- 짝: docs/20261213010000_diary_ai_open.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in share row exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다(권한을 고쳐서 통과시키지 않는다).
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213010000')
     or (select count(*) from pg_constraint
         where conrelid = 'public.app_notes'::regclass and conname = 'app_notes_diary_private_check' and contype = 'c' and convalidated) <> 1
     or exists (select 1 from pg_class where oid = 'public.app_notes'::regclass and not relrowsecurity)
     or exists (select 1 from pg_class where oid = 'public.app_notes'::regclass and relacl::text ~ '(^|[{,])(anon)?=')
     or not exists (select 1 from pg_policy where polrelid = 'public.app_notes'::regclass and polname = 'notes_owner_all')
     or not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relname = 'app_notes_journal_day_unique') then
    raise exception 'DIARY_AI_OPEN_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_notes drop constraint app_notes_diary_private_check;

update public.app_notes set ai_export_allowed = true
  where kind = 'diary' and ai_export_allowed = false;

-- 사후 확인: 제약이 빠지고, 꺼진 하루 기록이 없고, 권한 경계가 그대로인지. 다르면 트랜잭션 전체 취소.
do $$
begin
  if exists (select 1 from pg_constraint where conrelid = 'public.app_notes'::regclass and conname = 'app_notes_diary_private_check')
     or exists (select 1 from public.app_notes where kind = 'diary' and ai_export_allowed = false)
     or exists (select 1 from pg_class where oid = 'public.app_notes'::regclass and not relrowsecurity)
     or exists (select 1 from pg_class where oid = 'public.app_notes'::regclass and relacl::text ~ '(^|[{,])(anon)?=')
     or not exists (select 1 from pg_policy where polrelid = 'public.app_notes'::regclass and polname = 'notes_owner_all') then
    raise exception 'DIARY_AI_OPEN_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261213010000', 'diary_ai_open', array['DAY-합치기 ①-가: drop app_notes_diary_private_check and turn ai_export_allowed on for diary rows; no grant, policy, trigger or function change']);
commit;
