begin;
-- ORGNOW-수정(요청 #4608, 설계 docs/design/org-now-summary.md 3절, 사용자 결정 12/17 A안):
-- 조직 상세 맨 위 '지금' 문단을 사용자가 직접 더하기·수정·삭제할 수 있게 하는 자리 — DB 부분.
-- 사용자가 쓴 글은 AI 칸(now_text·now_parts·now_evidence)과 따로 두어, AI가 다시 정리해도 사용자 글을 덮지 않는다.
-- AI 새 정리는 지금처럼 now_* 칸에 저장되고, 화면은 now_at이 now_edited_seen보다 뒤이면 '새 정리 있음'을 작게 보인다.
-- 무엇:
--  ① 빈 칸 3개: now_edited(사용자 글 1~600자, 줄바꿈 말고 제어문자 없음), now_edited_at(쓴 시각),
--     now_edited_seen(사용자가 쓰거나 [그대로]를 누를 때 본 AI 정리 시각 — 이보다 새 AI 정리면 '새 정리 있음').
--     now_edited가 있으면 now_edited_at도 있어야 한다.
--  ② 'brief·now_text 중 하나는 있어야 함' 검사를 'brief·now_text·now_edited 중 하나'로 바꾼다(AI 문단 없이 사용자 글만 있는 조직).
--  ③ 로그인 사용자(authenticated)에게 새 칸 3개에만 넣기·고치기 칸 권한. 행 범위는 기존 owner 정책이 그대로 묶는다.
-- 안 하는 것: 새 표·새 함수·새 정책·트리거 변경, anon·PUBLIC·service_role 권한, RLS 끄기, 기존 자료 변경, rtw_*.
-- 짝: docs/20261217100000_org_now_edited.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217100000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261215230000' and name = 'org_now_columns') <> 1
     or to_regclass('public.app_org_key_people_briefs') is null
     or not (select relrowsecurity from pg_class where oid = to_regclass('public.app_org_key_people_briefs'))
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_org_key_people_briefs') and not attisdropped
         and attname in ('now_edited', 'now_edited_at', 'now_edited_seen'))
     or exists (select 1 from pg_constraint where conrelid = to_regclass('public.app_org_key_people_briefs')
         and conname like 'app_org_key_people_briefs_now_edited%')
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_org_key_people_briefs')
         and conname = 'app_org_key_people_briefs_now_content_check'
         and pg_get_constraintdef(oid) = 'CHECK (((brief IS NOT NULL) OR (now_text IS NOT NULL)))') <> 1 then
    raise exception 'ORG_NOW_EDITED_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- ① 사용자 글 칸 ----------------------------------------------------------------------------------------------
alter table public.app_org_key_people_briefs
  add column now_edited text,
  add column now_edited_at timestamptz,
  add column now_edited_seen timestamptz;

alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_edited_check
  check (now_edited is null or (char_length(now_edited) between 1 and 600
         and replace(now_edited, E'\n', '') !~ '[[:cntrl:]]'));
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_edited_made_check
  check (now_edited is null or now_edited_at is not null);

-- ② 사용자 글만 있는 행 허용(셋 다 없으면 거절) ----------------------------------------------------------------
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_content_check;
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_content_check
  check (brief is not null or now_text is not null or now_edited is not null);

-- ③ 새 칸에만 로그인 사용자 넣기·고치기 ------------------------------------------------------------------------
grant insert (now_edited, now_edited_at, now_edited_seen)
  on table public.app_org_key_people_briefs to authenticated;
grant update (now_edited, now_edited_at, now_edited_seen)
  on table public.app_org_key_people_briefs to authenticated;

-- 사후 확인: RLS 켜짐, 정책 1개(authenticated만), anon·PUBLIC·service_role 권한 없음, 작업공간·조직 칸 고칠 수 없음,
-- 표 전체 넣기·고치기 권한 없음, 트리거 1개 그대로, 새 칸 3개·새 검사 2개·바뀐 검사 1개. 다르면 전체 취소.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.app_org_key_people_briefs'::regclass)
     or exists (select 1 from pg_class where oid = 'public.app_org_key_people_briefs'::regclass
             and relacl::text ~ '(^|[{,])(anon|service_role)?=')
     or exists (select 1 from pg_attribute where attrelid = 'public.app_org_key_people_briefs'::regclass
             and attacl::text ~ '(^|[{,])(anon|service_role)?=')
     or has_table_privilege('anon', 'public.app_org_key_people_briefs', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('authenticated', 'public.app_org_key_people_briefs', 'insert,update,truncate,references,trigger')
     or has_column_privilege('authenticated', 'public.app_org_key_people_briefs', 'workspace_id', 'update')
     or has_column_privilege('authenticated', 'public.app_org_key_people_briefs', 'organization_id', 'update')
     or not has_column_privilege('authenticated', 'public.app_org_key_people_briefs', 'now_edited', 'insert')
     or not has_column_privilege('authenticated', 'public.app_org_key_people_briefs', 'now_edited_seen', 'update')
     or (select count(*) from pg_policy where polrelid = 'public.app_org_key_people_briefs'::regclass) <> 1
     or (select count(*) from pg_policy where polrelid = 'public.app_org_key_people_briefs'::regclass
         and polroles = array['authenticated'::regrole]::oid[]) <> 1
     or (select count(*) from pg_trigger where tgrelid = 'public.app_org_key_people_briefs'::regclass and not tgisinternal) <> 1
     or (select count(*) from pg_attribute where attrelid = 'public.app_org_key_people_briefs'::regclass and not attisdropped
         and attname in ('now_edited', 'now_edited_at', 'now_edited_seen')) <> 3
     or (select count(*) from pg_constraint where conrelid = 'public.app_org_key_people_briefs'::regclass and contype = 'c'
         and conname like 'app_org_key_people_briefs_now%') <> 9 then
    raise exception 'ORG_NOW_EDITED_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261217100000', 'org_now_edited', array['ORGNOW edit: nullable columns now_edited (1-600 chars), now_edited_at and now_edited_seen on app_org_key_people_briefs with checks; the brief-or-now content check also accepts now_edited; authenticated gets column insert/update on the three new columns only; no policy, RLS, trigger, function or existing grant change, no anon, PUBLIC or service_role grant, no data change']);
commit;
