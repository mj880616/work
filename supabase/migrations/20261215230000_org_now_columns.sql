begin;
-- ORGNOW ②(요청 #4511, 설계 docs/design/org-now-summary.md 2-2절 A안·2-8절 ②, 사용자 결정 docs/design/approved/org-now.md):
-- 조직 상세 맨 위 '지금' 한 문단(지금 상태 한 문장 + 다음 일정 + 안 끝난 약속)을 담을 자리 — DB 부분.
-- 새 표를 만들지 않고, 이미 서버 AI(ai-assist)가 내 로그인으로 조직당 1행을 쓰는 app_org_key_people_briefs에 빈 칸을 더한다.
-- (표 이름에 'key_people'이 남지만 '조직당 AI 글 1행' 자리로 함께 쓴다 — 설계 2-2절.)
-- 무엇:
--  ① 빈 칸 7개: now_text(문단 글 1~600자, 줄바꿈 말고 제어문자 없음), now_parts(jsonb 객체, 8000바이트까지),
--     now_evidence(jsonb 배열, 근거 최대 10개), now_key(재료 지문 1~200자), now_at(만든 시각), now_day(하루 횟수 날),
--     now_count(그날 만든 횟수, 기본 0, 0 이상). now_text가 있으면 now_at·now_day도 있어야 한다.
--  ② brief(주요 인물 '요즘' 한 문장)의 NOT NULL을 풀고, 'brief 또는 now_text 중 하나는 있어야 함' 검사를 더한다
--     ('지금' 문단만 있는 조직 행을 위해. 기존 brief 1~300자·제어문자 검사는 그대로 — 값이 있을 때만 본다).
--  ③ 로그인 사용자(authenticated)에게 새 칸에만 넣기·고치기 칸 권한(서버 AI가 내 로그인으로 쓰기 위함).
--     읽기는 기존 표 읽기 권한(표 전체)으로 이미 된다. 기존 칸 권한·정책·RLS·트리거는 그대로.
-- 안 하는 것: 새 표·새 함수·새 정책·트리거 변경, anon·PUBLIC·service_role 권한, RLS 끄기, 기존 자료 변경, rtw_*.
-- 짝: docs/20261215230000_org_now_columns.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261215230000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261029014700' and name = 'org_key_people') <> 1
     or to_regclass('public.app_org_key_people_briefs') is null
     or not (select relrowsecurity from pg_class where oid = to_regclass('public.app_org_key_people_briefs'))
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_org_key_people_briefs')
         and attname = 'brief' and atttypid = 'text'::regtype and attnotnull and not attisdropped)
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_org_key_people_briefs') and not attisdropped
         and attname in ('now_text', 'now_parts', 'now_evidence', 'now_key', 'now_at', 'now_day', 'now_count'))
     or exists (select 1 from pg_constraint where conrelid = to_regclass('public.app_org_key_people_briefs')
         and conname like 'app_org_key_people_briefs_now%') then
    raise exception 'ORG_NOW_COLUMNS_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- ① '지금' 문단 칸 --------------------------------------------------------------------------------------------
alter table public.app_org_key_people_briefs
  add column now_text text,
  add column now_parts jsonb,
  add column now_evidence jsonb,
  add column now_key text,
  add column now_at timestamptz,
  add column now_day date,
  add column now_count integer not null default 0;

alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_text_check
  check (now_text is null or (char_length(now_text) between 1 and 600
         and replace(now_text, E'\n', '') !~ '[[:cntrl:]]'));
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_parts_check
  check (now_parts is null or (jsonb_typeof(now_parts) = 'object' and octet_length(now_parts::text) <= 8000));
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_evidence_check
  check (now_evidence is null or (jsonb_typeof(now_evidence) = 'array' and jsonb_array_length(now_evidence) <= 10
         and octet_length(now_evidence::text) <= 4000));
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_key_check
  check (now_key is null or (char_length(now_key) between 1 and 200 and now_key !~ '[[:cntrl:]]'));
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_count_check
  check (now_count >= 0);
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_made_check
  check (now_text is null or (now_at is not null and now_day is not null));

-- ② brief 없이 '지금' 문단만 있는 행 허용(둘 다 없으면 거절) ------------------------------------------------------
alter table public.app_org_key_people_briefs alter column brief drop not null;
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_content_check
  check (brief is not null or now_text is not null);

-- ③ 새 칸에만 로그인 사용자 넣기·고치기(행 범위는 기존 owner 정책이 그대로 묶는다) -----------------------------------
grant insert (now_text, now_parts, now_evidence, now_key, now_at, now_day, now_count)
  on table public.app_org_key_people_briefs to authenticated;
grant update (now_text, now_parts, now_evidence, now_key, now_at, now_day, now_count)
  on table public.app_org_key_people_briefs to authenticated;

-- 사후 확인: RLS 켜짐, 정책 1개(authenticated만), anon·PUBLIC·service_role 권한 없음, 작업공간·조직 칸 고칠 수 없음,
-- 트리거 1개 그대로, 새 칸 7개·새 검사 7개. 다르면 전체 취소.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.app_org_key_people_briefs'::regclass)
     or exists (select 1 from pg_class where oid = 'public.app_org_key_people_briefs'::regclass
             and relacl::text ~ '(^|[{,])(anon|service_role)?=')
     or exists (select 1 from pg_attribute where attrelid = 'public.app_org_key_people_briefs'::regclass
             and attacl::text ~ '(^|[{,])(anon|service_role)?=')
     or has_table_privilege('anon', 'public.app_org_key_people_briefs', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('authenticated', 'public.app_org_key_people_briefs', 'truncate,references,trigger')
     or has_column_privilege('authenticated', 'public.app_org_key_people_briefs', 'workspace_id', 'update')
     or has_column_privilege('authenticated', 'public.app_org_key_people_briefs', 'organization_id', 'update')
     or not has_column_privilege('authenticated', 'public.app_org_key_people_briefs', 'now_text', 'insert')
     or not has_column_privilege('authenticated', 'public.app_org_key_people_briefs', 'now_count', 'update')
     or (select count(*) from pg_policy where polrelid = 'public.app_org_key_people_briefs'::regclass) <> 1
     or (select count(*) from pg_policy where polrelid = 'public.app_org_key_people_briefs'::regclass
         and polroles = array['authenticated'::regrole]::oid[]) <> 1
     or (select count(*) from pg_trigger where tgrelid = 'public.app_org_key_people_briefs'::regclass and not tgisinternal) <> 1
     or (select count(*) from pg_attribute where attrelid = 'public.app_org_key_people_briefs'::regclass and not attisdropped
         and attname in ('now_text', 'now_parts', 'now_evidence', 'now_key', 'now_at', 'now_day', 'now_count')) <> 7
     or (select count(*) from pg_constraint where conrelid = 'public.app_org_key_people_briefs'::regclass and contype = 'c'
         and conname like 'app_org_key_people_briefs_now%') <> 7 then
    raise exception 'ORG_NOW_COLUMNS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261215230000', 'org_now_columns', array['ORGNOW: nullable columns now_text (1-600 chars), now_parts (jsonb object), now_evidence (jsonb array, at most 10), now_key, now_at, now_day and now_count (not null default 0, >= 0) on app_org_key_people_briefs with checks; brief becomes nullable with a check that brief or now_text is present; authenticated gets column insert/update on the new columns only; no policy, RLS, trigger, function or existing grant change, no anon, PUBLIC or service_role grant, no data change']);
commit;
