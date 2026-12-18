begin;
-- LEDGER 1단계 ⓐ 칸·값 목록·보낼 줄 표 (요청 #4696, 설계 docs/design/ledger-commitment-auto.md 2.2·3.1·7·10절, 부록 A4.1). 앱·Edge 코드는 아직 이 칸을 쓰지 않는다.
-- 바로 뒤 20261218110100_ledger_commitment_fns(함수·확인일 트리거)가 이어서 들어간다. 두 파일로 나눈 까닭: 승인형 workflow는 새 칸에 권한을 준 표에
-- 같은 파일에서 트리거를 다는 것을 받지 않는다(docs/ops-db-workflow.md "기존 표의 새 칸 권한").
--
-- 무엇:
--   1) app_ledger_records: follow_up_basis(확인일이 말한 기한 stated / 저절로 붙인 auto), event_turn(타결·결렬·가결·후퇴).
--   2) app_ledger_record_sources: said_on·said_by·said_where(언제·누가·어디서 말했나). 모르면 비운다. 그때 한 말은 있는 locator 칸.
--   3) app_ledger_auto_runs: run_kind(자동 기록 record / 한 번 정리 tidy / 숫자만 tidy_dry), counts(숫자만 든 묶음 — 글 없음).
--   4) 값 목록 넓히기: 변화 종류 classified(주제·연결 붙임)·restored(되돌려 살아남), 허용 표 기능 이름 ledger_tidy_dry·ledger_tidy(이 파일은 켜지 않음).
--   5) 새 표 app_ledger_task_outbox: 우리 쪽 약속을 구글 할 일로 보내기 전까지 두는 줄. RLS 켬, 주인 정책 하나, authenticated만, 지우기 권한 없음.
-- 권한: 기존 정책·표 권한·기존 칸 권한은 그대로. 새 칸에만 authenticated 칸 단위 권한. PUBLIC·anon·service_role 권한 없음.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261218110000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261025110000' and name = 'ledger_sources') <> 1
     or to_regclass('public.app_ledger_records') is null
     or to_regclass('public.app_ledger_record_sources') is null
     or to_regclass('public.app_ledger_auto_runs') is null
     or to_regclass('public.app_ledger_record_changes') is null
     or to_regclass('public.app_operator_features') is null
     or to_regclass('public.app_ledger_task_outbox') is not null
     or exists (select 1 from pg_attribute where not attisdropped and (
          (attrelid = to_regclass('public.app_ledger_records') and attname in ('follow_up_basis', 'event_turn'))
          or (attrelid = to_regclass('public.app_ledger_record_sources') and attname in ('said_on', 'said_by', 'said_where'))
          or (attrelid = to_regclass('public.app_ledger_auto_runs') and attname in ('run_kind', 'counts'))))
     -- 네 표 모두 RLS 켜짐, anon·PUBLIC 표 권한 없음, 주인 확인 함수는 DEFINER.
     or (select count(*) from pg_class where oid in (to_regclass('public.app_ledger_records'), to_regclass('public.app_ledger_record_sources'),
          to_regclass('public.app_ledger_auto_runs'), to_regclass('public.app_ledger_record_changes'))
          and relrowsecurity and coalesce(relacl::text, '') !~ '(^|[{,])(anon|service_role)?=') <> 4
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     -- 바꿀 값 목록 둘이 예상한 앞 모양이다(다른 판이 끼어 있으면 멈춤).
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_ledger_record_changes') and conname = 'app_ledger_record_changes_action_check'
         and contype = 'c' and pg_get_constraintdef(oid) like '%retired%' and pg_get_constraintdef(oid) not like '%classified%') <> 1
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_operator_features') and conname = 'app_operator_features_feature_check'
         and contype = 'c' and pg_get_constraintdef(oid) like '%''tg_send''%' and pg_get_constraintdef(oid) not like '%ledger_tidy%'
         and pg_get_constraintdef(oid) like '%''bargaining''%' and pg_get_constraintdef(oid) like '%''photo_people''%'
         and length(regexp_replace(pg_get_constraintdef(oid), '[^'']', '', 'g')) = 36) <> 1 then
    raise exception 'LEDGER_COMMITMENT_COLS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 기록 칸
alter table public.app_ledger_records
  add column follow_up_basis text,
  add column event_turn text;
alter table public.app_ledger_records
  add constraint app_ledger_records_follow_up_basis_check check (
    follow_up_basis is null or (kind = 'commitment' and follow_up_basis in ('stated', 'auto'))),
  add constraint app_ledger_records_event_turn_check check (
    event_turn is null or (kind in ('event', 'change') and event_turn in ('settled', 'collapsed', 'passed', 'setback')));
grant insert (follow_up_basis, event_turn) on table public.app_ledger_records to authenticated;

-- 2) 근거 줄 칸
alter table public.app_ledger_record_sources
  add column said_on date,
  add column said_by text,
  add column said_where text;
alter table public.app_ledger_record_sources
  add constraint app_ledger_record_sources_said_check check (
    (said_by is null or (char_length(btrim(said_by)) between 1 and 100 and said_by !~ '[[:cntrl:]]'))
    and (said_where is null or (char_length(btrim(said_where)) between 1 and 200 and said_where !~ '[[:cntrl:]]')));
grant insert (said_on, said_by, said_where) on table public.app_ledger_record_sources to authenticated;

-- 3) 실행 칸: counts는 {이름: 숫자}만. 글이 들어갈 자리가 없다.
alter table public.app_ledger_auto_runs
  add column run_kind text not null default 'record',
  add column counts jsonb not null default '{}'::jsonb;
alter table public.app_ledger_auto_runs
  add constraint app_ledger_auto_runs_kind_check check (run_kind in ('record', 'tidy', 'tidy_dry')),
  add constraint app_ledger_auto_runs_counts_json_check check (
    case when jsonb_typeof(counts) <> 'object' then false
      else octet_length(counts::text) <= 2048
        and not jsonb_path_exists(counts, 'strict $.keyvalue() ? (@.value.type() != "number")')
        and not jsonb_path_exists(counts, 'strict $.keyvalue() ? (!(@.key like_regex "^[a-z][a-z0-9_]{0,39}$"))') end);
grant insert (run_kind), update (counts) on table public.app_ledger_auto_runs to authenticated;

-- 4) 값 목록 넓히기(옛 값 그대로, 권한·정책 아님)
alter table public.app_ledger_record_changes drop constraint app_ledger_record_changes_action_check;
alter table public.app_ledger_record_changes add constraint app_ledger_record_changes_action_check
  check (action in ('created', 'source_added', 'needs_check', 'replaced', 'retired', 'classified', 'restored'));
alter table public.app_operator_features drop constraint app_operator_features_feature_check;
alter table public.app_operator_features add constraint app_operator_features_feature_check
  check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people', 'bargaining', 'tg_send', 'ledger_tidy_dry', 'ledger_tidy'));

-- 5) 할 일로 보낼 줄. 사용자가 쓴 글(업무일지·업데이트·사업 보고·조직·프로젝트 기록·노트)만 재료다: 통화·캘린더는 표가 거절한다(설계 7절).
--    원문과 할 일 이름(title_key)이 같으면 한 번만. 끝낸 것·취소한 것도 남아 다시 만들지 않는다.
create table public.app_ledger_task_outbox (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  run_id uuid not null,
  record_id uuid,
  source_kind text not null,
  source_id uuid not null,
  title text not null,
  title_key text not null,
  counterparty text,
  due_on date,
  quote text not null,
  status text not null default 'pending',
  google_list_id text,
  google_task_id text,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  constraint app_ledger_task_outbox_run_fk foreign key (workspace_id, run_id) references public.app_ledger_auto_runs(workspace_id, id),
  constraint app_ledger_task_outbox_record_fk foreign key (workspace_id, record_id) references public.app_ledger_records(workspace_id, id),
  constraint app_ledger_task_outbox_kind_check check (source_kind in ('basket', 'note', 'work', 'meeting', 'org_update', 'project_update')),
  constraint app_ledger_task_outbox_title_check check (
    char_length(btrim(title)) between 1 and 300 and title !~ '[[:cntrl:]]' and char_length(title_key) between 1 and 300),
  constraint app_ledger_task_outbox_party_check check (
    counterparty is null or (char_length(btrim(counterparty)) between 1 and 200 and counterparty !~ '[[:cntrl:]]')),
  constraint app_ledger_task_outbox_quote_check check (char_length(btrim(quote)) between 1 and 300 and quote !~ '[[:cntrl:]]'),
  constraint app_ledger_task_outbox_status_check check (
    status in ('pending', 'sent', 'linked', 'cancelled')
    and (status = 'pending') = (done_at is null)
    and (status not in ('sent', 'linked') or google_task_id is not null)),
  constraint app_ledger_task_outbox_google_check check (
    (google_list_id is null or char_length(google_list_id) between 1 and 300) and (google_task_id is null or char_length(google_task_id) between 1 and 300)),
  constraint app_ledger_task_outbox_once_key unique (workspace_id, source_kind, source_id, title_key)
);
create index app_ledger_task_outbox_pending_idx on public.app_ledger_task_outbox(workspace_id, created_at) where status = 'pending';
create index app_ledger_task_outbox_run_idx on public.app_ledger_task_outbox(run_id);
alter table public.app_ledger_task_outbox enable row level security;
revoke all on table public.app_ledger_task_outbox from public, anon, authenticated, service_role;
grant select on table public.app_ledger_task_outbox to authenticated;
grant insert (workspace_id, run_id, record_id, source_kind, source_id, title, title_key, counterparty, due_on, quote)
  on table public.app_ledger_task_outbox to authenticated;
grant update (status, google_list_id, google_task_id, done_at) on table public.app_ledger_task_outbox to authenticated;
create policy ledger_task_outbox_owner_all on public.app_ledger_task_outbox for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

-- 사후 확인: 어긋나면 전체 취소.
do $$
begin
  if (select count(*) from pg_attribute where not attisdropped and (
          (attrelid = 'public.app_ledger_records'::regclass and attname in ('follow_up_basis', 'event_turn'))
          or (attrelid = 'public.app_ledger_record_sources'::regclass and attname in ('said_on', 'said_by', 'said_where')))
          and not attnotnull and not atthasdef and coalesce(attacl::text, '') !~ '(^|[{,])(anon|service_role)?=') <> 5
     or (select count(*) from pg_attribute where attrelid = 'public.app_ledger_auto_runs'::regclass and attname in ('run_kind', 'counts') and attnotnull
          and coalesce(attacl::text, '') !~ '(^|[{,])(anon|service_role)?=') <> 2
     or not exists (select 1 from pg_class where oid = 'public.app_ledger_task_outbox'::regclass and relrowsecurity
          and relacl::text !~ '(^|[{,])(anon|service_role)?=')
     or (select count(*) from pg_policy where polrelid = 'public.app_ledger_task_outbox'::regclass) <> 1
     or (select count(*) from pg_policy where polrelid = 'public.app_ledger_task_outbox'::regclass and polroles = array['authenticated'::regrole]::oid[]) <> 1
     or has_table_privilege('authenticated', 'public.app_ledger_task_outbox', 'delete')
     or has_table_privilege('authenticated', 'public.app_ledger_task_outbox', 'truncate')
     or has_any_column_privilege('anon', 'public.app_ledger_task_outbox', 'select,insert,update')
     or has_any_column_privilege('service_role', 'public.app_ledger_task_outbox', 'select,insert,update')
     or exists (select 1 from public.app_operator_features where feature in ('ledger_tidy_dry', 'ledger_tidy')) then
    raise exception 'LEDGER_COMMITMENT_COLS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261218110000', 'ledger_commitment_cols', array['LEDGER stage 1a: app_ledger_records.follow_up_basis/event_turn, app_ledger_record_sources.said_on/said_by/said_where, app_ledger_auto_runs.run_kind/counts, change actions classified/restored, feature names ledger_tidy_dry/ledger_tidy, new table app_ledger_task_outbox (owner RLS, authenticated only, no delete)']);
commit;
