begin;
-- S73-147 READ-추천 ① DB(설계 docs/design/reading-recommend.md 5·11절, 2026-11-29 사용자 결정: 읽기 › 추천 하위 메뉴 · 규칙 점수 + 하루 한 번 AI 갱신 ·
--   하루 기본 15개 · 공용 '의견 칸' 하나를 다섯 곳에 붙임 — 승인 기록 docs/design/approved/feedback-panel.md).
-- 뒤 PR(⑤~⑧ 주간보고·브리핑·잊지 말기·노트 관련)에서 DB를 다시 바꾸지 않도록 곳 이름 다섯 개와 칩 칸 두 개를 처음부터 함께 넣는다.
--
--  1) public.app_ai_feedback(새): 공용 의견 칸. 작업공간·곳(place) 한 줄 — 의견 글(kind note, 답글은 parent_id 한 단계) 또는
--     곳 안 항목 평가(kind rate, target_key·rating −1/1). 읽기 글 평가는 기존 app_read_ratings 그대로(이 표에 넣지 않음).
--     답글은 같은 작업공간·같은 곳의 의견에만 달린다(묶음 외래 키). applied('반영:' 한 줄)는 화면이 고칠 수 없다 — 다음 단계(④) 서버 학습이 쓴다.
--  2) public.app_now_interests(기존, '지금 반영 중' 칩): 칸 둘 더함 — place(기본 'read'), side(기본 'like', 'avoid' 제외 키워드, 'rule' 규칙 문장).
--     같은 낱말 막기를 (작업공간, 낱말) → (작업공간, 곳, 낱말)로 바꾸고, 글자 수는 read면 지금처럼 30자, 그 밖의 곳은 60자.
--     기존 줄은 모두 place 'read'·side 'like'가 된다(기본값, 줄 내용은 바꾸지 않음). 읽는 곳(News 관심 주제·홈 고르기·글 상세·언론 거르기)은
--     같은 PR에서 place 'read'·side 'like'만 읽게 고쳤다(제외 키워드가 관심 주제로 보이지 않게).
--  3) public.app_home_day_picks(기존, 홈 하루 고르기 표): 칸 둘 더함 — recs(그날 추천 묶음 jsonb 0~20개), recs_at(만든 시각). 같은 키(작업공간·날짜).
-- 권한:
--   app_ai_feedback: RLS 켬, 작업공간 소유자(private.app_is_workspace_owner) 정책 하나(authenticated만).
--     authenticated: 읽기·지우기, 넣기(workspace_id·place·kind·parent_id·body·target_key·rating), 고치기(body·active·updated_at)만.
--     anon·PUBLIC·service_role: 없음. 함수·트리거 없음. 공유(COLLAB) 함수가 읽지 않는다.
--   app_now_interests: 새 칸에 authenticated 넣기(place·side)·고치기(side)만. 기존 칸 권한·정책·service_role 표 권한(지금 그대로)은 바꾸지 않는다.
--   app_home_day_picks: 새 칸에 authenticated 고치기(recs·recs_at)만(읽기는 지금 표 읽기 권한 그대로). service_role·anon·PUBLIC 없음 그대로.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"으로만 한다. 이 브랜치는 적용 직전 정지.
-- 안 하는 것: 기존 줄 고치기·지우기, 정책·함수·트리거 변경, 읽생기 표, 하루 묶음 정리 예약(설계 5절 — 예약 명령 안 UPDATE 금지라 PR 본문 발견사항으로 넘김).
-- 짝: docs/20261201170000_read_recs.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261201170000')
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_ai_feedback') is not null
     or to_regclass('public.app_now_interests') is null
     or to_regclass('public.app_home_day_picks') is null
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261102140000' and name = 'now_detail') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261109180000' and name = 'home_day_picks') <> 1
     or exists (select 1 from pg_attribute where attrelid = 'public.app_now_interests'::regclass and attname in ('place', 'side') and not attisdropped)
     or exists (select 1 from pg_attribute where attrelid = 'public.app_home_day_picks'::regclass and attname in ('recs', 'recs_at') and not attisdropped)
     or (select count(*) from pg_constraint where conrelid = 'public.app_now_interests'::regclass
         and conname in ('app_now_interests_topic_unique', 'app_now_interests_topic_check')) <> 2
     or exists (select 1 from pg_constraint where conrelid = 'public.app_now_interests'::regclass
         and conname in ('app_now_interests_place_topic_unique', 'app_now_interests_place_check', 'app_now_interests_side_check'))
     or not (select relrowsecurity from pg_class where oid = 'public.app_now_interests'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.app_home_day_picks'::regclass)
     or not exists (select 1 from pg_proc
         where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'READ_RECS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 공용 의견 칸
create table public.app_ai_feedback (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  place text not null,
  kind text not null,
  parent_id uuid,
  body text,
  target_key text,
  rating smallint,
  active boolean not null default true,
  applied text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 답글이 같은 작업공간·같은 곳의 줄만 가리키게 하는 묶음 열쇠(아래 외래 키가 쓴다).
  constraint app_ai_feedback_scope_unique unique (id, workspace_id, place),
  constraint app_ai_feedback_parent_fkey foreign key (parent_id, workspace_id, place)
    references public.app_ai_feedback (id, workspace_id, place) on delete cascade,
  constraint app_ai_feedback_place_check check (place in ('read', 'weekly', 'brief', 'basket', 'note_related')),
  constraint app_ai_feedback_kind_check check (kind in ('note', 'rate')),
  constraint app_ai_feedback_parent_check check (parent_id is null or (parent_id <> id and kind = 'note')),
  -- 의견 글: 1~300자, 여러 줄(줄바꿈)만 받고 그 밖의 제어 문자는 받지 않는다. 빈칸뿐인 글은 받지 않는다.
  constraint app_ai_feedback_body_check check (
    body is null or (char_length(body) between 1 and 300 and btrim(body) <> '' and body !~ '[\x01-\x09\x0b-\x1f\x7f]')),
  -- 평가 대상: 곳 안 항목 열쇠 1~80자, 영문·숫자·':'·'_'·'-'만(예 brief:<자료 id>:<항목 번호>).
  constraint app_ai_feedback_target_check check (target_key is null or target_key ~ '^[A-Za-z0-9:_-]{1,80}$'),
  constraint app_ai_feedback_rating_check check (rating is null or rating in (-1, 1)),
  constraint app_ai_feedback_shape_check check (
    (kind = 'note' and body is not null and rating is null and target_key is null)
    or (kind = 'rate' and body is null and rating is not null and target_key is not null and parent_id is null)),
  constraint app_ai_feedback_applied_check check (
    applied is null or (char_length(applied) between 1 and 120 and applied !~ '[[:cntrl:]]'))
);
create unique index app_ai_feedback_rate_unique on public.app_ai_feedback (workspace_id, place, target_key) where kind = 'rate';
create index app_ai_feedback_ws_place_idx on public.app_ai_feedback (workspace_id, place, created_at desc);
create index app_ai_feedback_parent_idx on public.app_ai_feedback (parent_id) where parent_id is not null;

alter table public.app_ai_feedback enable row level security;
revoke all on table public.app_ai_feedback from public, anon, authenticated, service_role;
grant select, delete on table public.app_ai_feedback to authenticated;
grant insert (workspace_id, place, kind, parent_id, body, target_key, rating) on table public.app_ai_feedback to authenticated;
grant update (body, active, updated_at) on table public.app_ai_feedback to authenticated;

create policy ai_feedback_owner_all on public.app_ai_feedback for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

-- 2) '지금 반영 중' 칩: 곳·쪽 칸
alter table public.app_now_interests add column place text not null default 'read';
alter table public.app_now_interests add column side text not null default 'like';
alter table public.app_now_interests add constraint app_now_interests_place_check
  check (place in ('read', 'weekly', 'brief', 'basket', 'note_related'));
alter table public.app_now_interests add constraint app_now_interests_side_check
  check (side in ('like', 'avoid', 'rule'));
alter table public.app_now_interests drop constraint app_now_interests_topic_unique;
alter table public.app_now_interests add constraint app_now_interests_place_topic_unique unique (workspace_id, place, topic);
alter table public.app_now_interests drop constraint app_now_interests_topic_check;
alter table public.app_now_interests add constraint app_now_interests_topic_check check (
  char_length(topic) between 1 and (case when place = 'read' then 30 else 60 end)
  and topic = btrim(topic) and topic !~ '[[:cntrl:]]');
grant insert (place, side), update (side) on table public.app_now_interests to authenticated;

-- 3) 그날 추천 묶음
alter table public.app_home_day_picks add column recs jsonb not null default '[]'::jsonb;
alter table public.app_home_day_picks add column recs_at timestamptz;
alter table public.app_home_day_picks add constraint app_home_day_picks_recs_check check (
  jsonb_typeof(recs) = 'array' and jsonb_array_length(recs) <= 20 and octet_length(recs::text) <= 16000);
grant update (recs, recs_at) on table public.app_home_day_picks to authenticated;

-- 사후 확인: 새 표·새 칸의 권한 경계. 다르면 전체 취소.
do $$
declare
  f regclass := 'public.app_ai_feedback'::regclass;
  i regclass := 'public.app_now_interests'::regclass;
  d regclass := 'public.app_home_day_picks'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = f)
     or not (select relrowsecurity from pg_class where oid = i)
     or not (select relrowsecurity from pg_class where oid = d)
     or exists (select 1 from pg_class where oid in (f, i, d) and relacl::text ~ '(^|[{,])(anon)?=')
     or exists (select 1 from pg_attribute where attrelid in (f, i, d) and attacl::text ~ '(^|[{,])(anon)?=')
     or has_table_privilege('anon', f, 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('anon', f, 'select,insert,update,references')
     or has_table_privilege('service_role', f, 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('service_role', f, 'select,insert,update,references')
     or not has_table_privilege('authenticated', f, 'select,delete')
     or has_table_privilege('authenticated', f, 'insert,update,truncate,references,trigger')
     or not has_column_privilege('authenticated', f, 'body', 'insert')
     or not has_column_privilege('authenticated', f, 'body', 'update')
     or not has_column_privilege('authenticated', f, 'active', 'update')
     or has_column_privilege('authenticated', f, 'applied', 'insert')
     or has_column_privilege('authenticated', f, 'applied', 'update')
     or has_column_privilege('authenticated', f, 'active', 'insert')
     or has_column_privilege('authenticated', f, 'rating', 'update')
     or has_column_privilege('authenticated', f, 'workspace_id', 'update')
     or has_column_privilege('authenticated', f, 'place', 'update')
     or has_column_privilege('authenticated', f, 'kind', 'update')
     or has_column_privilege('authenticated', f, 'parent_id', 'update')
     or has_column_privilege('authenticated', f, 'target_key', 'update')
     or has_column_privilege('authenticated', f, 'created_at', 'insert,update')
     or (select count(*) from pg_policy where polrelid = f) <> 1
     or exists (select 1 from pg_policy where polrelid = f and not (polroles = array[to_regrole('authenticated')::oid]))
     or exists (select 1 from pg_policy where polrelid = f and not polpermissive)
     or exists (select 1 from pg_trigger where tgrelid = f and not tgisinternal)
     or exists (select 1 from public.app_ai_feedback)
     or has_any_column_privilege('anon', i, 'select,insert,update,references')
     or not has_column_privilege('authenticated', i, 'place', 'insert')
     or has_column_privilege('authenticated', i, 'place', 'update')
     or not has_column_privilege('authenticated', i, 'side', 'insert')
     or not has_column_privilege('authenticated', i, 'side', 'update')
     or has_table_privilege('authenticated', i, 'insert,update')
     or (select count(*) from pg_policy where polrelid = i) <> 1
     or has_any_column_privilege('anon', d, 'select,insert,update,references')
     or has_any_column_privilege('service_role', d, 'select,insert,update,references')
     or not has_column_privilege('authenticated', d, 'recs', 'select')
     or not has_column_privilege('authenticated', d, 'recs', 'update')
     or not has_column_privilege('authenticated', d, 'recs_at', 'update')
     or has_column_privilege('authenticated', d, 'recs', 'insert')
     or has_table_privilege('authenticated', d, 'insert,update,delete')
     or (select count(*) from pg_policy where polrelid = d) <> 1
     or exists (select 1 from public.app_now_interests where place <> 'read' or side <> 'like')
     or exists (select 1 from public.app_home_day_picks where recs <> '[]'::jsonb or recs_at is not null) then
    raise exception 'READ_RECS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261201170000', 'read_recs', array['READ-recs 1 DB: new app_ai_feedback (shared feedback box: place read|weekly|brief|basket|note_related, kind note|rate, one-level replies in the same workspace and place, body/active editable, applied server-only, owner RLS, no anon/PUBLIC/service_role); app_now_interests gets place (default read) and side (default like|avoid|rule) with unique (workspace_id, place, topic) and topic length 30 for read else 60, authenticated insert(place, side)/update(side); app_home_day_picks gets recs jsonb 0-20 and recs_at, authenticated update(recs, recs_at); no existing row changed']);
commit;
