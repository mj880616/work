begin;
-- BARGAIN ① DB(요청 #4399): 담당조직별 '교섭 건' 기록 표 + 운영자 기능 키 bargaining. 설계 docs/design/bargaining-cases.md 2·5·8절(2026-12-14 사용자 결정 반영).
-- 앱 화면 코드 변경 없음. 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"(또는 폰 경로 C)으로만 한다. 이 브랜치는 운영 적용 직전 정지.
--
-- 무엇:
--  1) 운영자 기능 키에 'bargaining'을 더한다(검사 지우고 같은 이름으로 다시 만듦 — 앞 단계 20261212040000_photo_people의 키 열은 그대로).
--     허용 행은 넣지 않는다(켜는 SQL은 CC가 따로, 본인 작업공간 한 곳 — 사용자 결정 ① '내 화면에만').
--  2) public.app_bargaining_cases(교섭 건: 조직·연도·구분·제목·상대·진행상황·날짜 6개·유효기간·한 줄 요약 3칸·교섭 건 하위 폴더·휴지통 시각).
--     같은 조직·같은 해·같은 구분도 여러 건 허용(유일 조건 없음). 날짜 사이 앞뒤는 막지 않는다(화면 경고만).
--  3) public.app_bargaining_mandates(위임장: 교섭권·체결권, 종류마다 여러 장 — 사용자 결정 ③-1).
--  4) public.app_bargaining_ratifications(인준투표 차수: 1차·2차… 차수마다 재적·투표수·찬성수·방식·기간·가결/부결 — 사용자 결정 ③-2). 찬성률은 저장하지 않는다(계산).
--  5) public.app_bargaining_case_files(교섭 건 파일 = 자료실 자료 + 종류 7개). 자료는 자료실(app_documents) 그대로, 연결만 더한다.
--  하위 표 세 개는 (workspace_id, case_id) 겹 열쇠로 교섭 건에 묶는다 — 다른 작업공간의 교섭 건을 가리킬 수 없다. 교섭 건이 지워지면 함께 지워진다.
-- 권한(보안 규칙 3절): 새 표 4개 모두 RLS 켬, 표마다 정책 2개(authenticated만):
--   허용(permissive) = 작업공간 주인(private.app_is_workspace_owner, 기존 소유자 정책과 같은 모양),
--   좁히기(restrictive) = 서버 허용 표 기능 bargaining(private.app_workspace_has_feature) — 꺼진 작업공간은 읽기·쓰기 모두 서버가 거절(자료는 지우지 않음).
--   넣기·고치기 때 좁히기 정책이 연결 대상의 작업공간을 확인한다: 교섭 건의 조직·하위 폴더, 파일의 자료실 자료가 같은 작업공간이어야 한다.
--   칸 단위 권한: workspace_id·id·created_at·연결 열쇠(조직·교섭 건·자료)는 넣을 때만, 고칠 수 없음. anon·PUBLIC·service_role 권한 없음.
--   공유: 담당조직 공유(collab-sharing.md 7절 4단계, 아직 없음)를 만들 때 이 표들을 그 조직의 읽기·쓰기 허용 칸 목록에 함께 넣는다(사용자 결정 ⑤).
--   지금은 app_collab_* 함수가 이 표를 읽지 않는다. 운영자 화면·원장 자동 기록·전체 검색도 읽지 않는다.
-- 안 하는 것: 기존 표·기존 자료·기존 허용 행·기존 함수·기존 정책 변경, 함수·트리거·확장 추가, rtw_* 객체.
-- 사후 확인은 카탈로그·개수만(기록 내용 없음).
-- 짝 파일: docs/20261214100000_bargaining_cases.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_operator_features in access exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261214100000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261212040000' and name = 'photo_people') <> 1
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_suborganizations') is null
     or to_regclass('public.app_documents') is null
     or to_regclass('public.app_library_folders') is null
     or to_regclass('public.app_operator_features') is null
     or to_regclass('public.app_bargaining_cases') is not null
     or to_regclass('public.app_bargaining_mandates') is not null
     or to_regclass('public.app_bargaining_ratifications') is not null
     or to_regclass('public.app_bargaining_case_files') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and prosecdef)
     or (select count(*) from pg_constraint where conrelid = 'public.app_operator_features'::regclass
         and conname = 'app_operator_features_feature_check' and contype = 'c' and convalidated
         and pg_get_constraintdef(oid) ~ '''photo_people''' and pg_get_constraintdef(oid) !~ '''bargaining''') <> 1
     or exists (select 1 from public.app_operator_features
                 where feature not in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people'))
     -- 연결 대상 표: RLS 켜짐(정책 안 확인 질의가 주인 것만 보게).
     or exists (select 1 from pg_class where oid in ('public.app_suborganizations'::regclass, 'public.app_documents'::regclass, 'public.app_library_folders'::regclass)
                 and not relrowsecurity) then
    raise exception 'BARGAINING_CASES_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_operator_features drop constraint app_operator_features_feature_check;
alter table public.app_operator_features add constraint app_operator_features_feature_check
  check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people', 'bargaining'));

-- 2) 교섭 건.
create table public.app_bargaining_cases (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  organization_id uuid not null references public.app_suborganizations(id) on delete cascade,
  folder_id uuid references public.app_library_folders(id) on delete set null,
  year smallint not null,
  kind text not null,
  title text not null,
  counterpart text,
  status text not null default 'preparing',
  demand_sent_on date,
  first_session_on date,
  broke_off_on date,
  strike_right_on date,
  tentative_on date,
  signed_on date,
  valid_from date,
  valid_to date,
  demand_summary text,
  employer_summary text,
  agreed_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint app_bargaining_cases_pkey primary key (id),
  constraint app_bargaining_cases_ws_id_key unique (workspace_id, id),
  constraint app_bargaining_cases_year_check check (year between 2000 and 2100),
  constraint app_bargaining_cases_kind_check check (kind in ('wage', 'collective', 'supplement', 'subcontract')),
  constraint app_bargaining_cases_status_check check (status in ('preparing', 'bargaining', 'tentative', 'concluded')),
  constraint app_bargaining_cases_title_check check (char_length(btrim(title)) between 1 and 60 and title !~ '[[:cntrl:]]'),
  constraint app_bargaining_cases_counterpart_check check (counterpart is null or (char_length(counterpart) <= 80 and counterpart !~ '[[:cntrl:]]')),
  constraint app_bargaining_cases_summary_check check (
    (demand_summary is null or char_length(demand_summary) <= 1000)
    and (employer_summary is null or char_length(employer_summary) <= 1000)
    and (agreed_summary is null or char_length(agreed_summary) <= 1000)),
  constraint app_bargaining_cases_valid_check check (valid_to is null or valid_from is null or valid_from <= valid_to)
);
create index app_bargaining_cases_org_idx on public.app_bargaining_cases (workspace_id, organization_id, year desc) where deleted_at is null;
create index app_bargaining_cases_trash_idx on public.app_bargaining_cases (workspace_id, deleted_at) where deleted_at is not null;

-- 3) 위임장(교섭권·체결권, 종류마다 여러 장).
create table public.app_bargaining_mandates (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  case_id uuid not null,
  kind text not null,
  serial text,
  issued_on date,
  recipient text,
  scope text not null default 'wage_collective',
  scope_note text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_bargaining_mandates_pkey primary key (id),
  constraint app_bargaining_mandates_case_fkey foreign key (workspace_id, case_id)
    references public.app_bargaining_cases (workspace_id, id) on delete cascade,
  constraint app_bargaining_mandates_kind_check check (kind in ('negotiate', 'conclude')),
  constraint app_bargaining_mandates_scope_check check (scope in ('wage_only', 'wage_collective', 'other')),
  constraint app_bargaining_mandates_text_check check (
    (serial is null or (char_length(serial) <= 40 and serial !~ '[[:cntrl:]]'))
    and (recipient is null or (char_length(recipient) <= 80 and recipient !~ '[[:cntrl:]]'))
    and (scope_note is null or (char_length(scope_note) <= 100 and scope_note !~ '[[:cntrl:]]')))
);
create index app_bargaining_mandates_case_idx on public.app_bargaining_mandates (workspace_id, case_id, kind, sort_order);

-- 4) 인준투표 차수(1차·2차…).
create table public.app_bargaining_ratifications (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  case_id uuid not null,
  round smallint not null,
  eligible integer,
  voted integer,
  yes integer,
  method text,
  vote_from date,
  vote_to date,
  result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_bargaining_ratifications_pkey primary key (id),
  constraint app_bargaining_ratifications_case_fkey foreign key (workspace_id, case_id)
    references public.app_bargaining_cases (workspace_id, id) on delete cascade,
  constraint app_bargaining_ratifications_round_key unique (case_id, round),
  constraint app_bargaining_ratifications_round_check check (round between 1 and 20),
  constraint app_bargaining_ratifications_count_check check (
    (eligible is null or eligible >= 0) and (voted is null or voted >= 0) and (yes is null or yes >= 0)
    and (voted is null or eligible is null or voted <= eligible)
    and (yes is null or voted is null or yes <= voted)),
  constraint app_bargaining_ratifications_method_check check (method is null or method in ('assembly', 'electronic', 'delegates')),
  constraint app_bargaining_ratifications_result_check check (result is null or result in ('passed', 'failed')),
  constraint app_bargaining_ratifications_period_check check (vote_to is null or vote_from is null or vote_from <= vote_to)
);

-- 5) 교섭 건 파일(자료실 자료 + 종류).
create table public.app_bargaining_case_files (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  case_id uuid not null,
  document_id uuid not null references public.app_documents(id) on delete cascade,
  file_kind text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint app_bargaining_case_files_pkey primary key (id),
  constraint app_bargaining_case_files_case_fkey foreign key (workspace_id, case_id)
    references public.app_bargaining_cases (workspace_id, id) on delete cascade,
  constraint app_bargaining_case_files_doc_key unique (case_id, document_id),
  constraint app_bargaining_case_files_kind_check check (file_kind in (
    'demand', 'negotiate_mandate', 'tentative', 'ratify_result', 'explainer', 'conclude_mandate', 'agreement'))
);
create index app_bargaining_case_files_case_idx on public.app_bargaining_case_files (workspace_id, case_id, file_kind, sort_order);
create index app_bargaining_case_files_doc_idx on public.app_bargaining_case_files (document_id);

alter table public.app_bargaining_cases enable row level security;
alter table public.app_bargaining_mandates enable row level security;
alter table public.app_bargaining_ratifications enable row level security;
alter table public.app_bargaining_case_files enable row level security;
revoke all on table public.app_bargaining_cases from public, anon, authenticated, service_role;
revoke all on table public.app_bargaining_mandates from public, anon, authenticated, service_role;
revoke all on table public.app_bargaining_ratifications from public, anon, authenticated, service_role;
revoke all on table public.app_bargaining_case_files from public, anon, authenticated, service_role;

grant select, delete on table public.app_bargaining_cases to authenticated;
grant insert (id, workspace_id, organization_id, folder_id, year, kind, title, counterpart, status,
  demand_sent_on, first_session_on, broke_off_on, strike_right_on, tentative_on, signed_on, valid_from, valid_to,
  demand_summary, employer_summary, agreed_summary) on table public.app_bargaining_cases to authenticated;
grant update (folder_id, year, kind, title, counterpart, status,
  demand_sent_on, first_session_on, broke_off_on, strike_right_on, tentative_on, signed_on, valid_from, valid_to,
  demand_summary, employer_summary, agreed_summary, updated_at, deleted_at) on table public.app_bargaining_cases to authenticated;
grant select, delete on table public.app_bargaining_mandates to authenticated;
grant insert (id, workspace_id, case_id, kind, serial, issued_on, recipient, scope, scope_note, sort_order) on table public.app_bargaining_mandates to authenticated;
grant update (kind, serial, issued_on, recipient, scope, scope_note, sort_order, updated_at) on table public.app_bargaining_mandates to authenticated;
grant select, delete on table public.app_bargaining_ratifications to authenticated;
grant insert (id, workspace_id, case_id, round, eligible, voted, yes, method, vote_from, vote_to, result) on table public.app_bargaining_ratifications to authenticated;
grant update (round, eligible, voted, yes, method, vote_from, vote_to, result, updated_at) on table public.app_bargaining_ratifications to authenticated;
grant select, delete on table public.app_bargaining_case_files to authenticated;
grant insert (id, workspace_id, case_id, document_id, file_kind, sort_order) on table public.app_bargaining_case_files to authenticated;
grant update (file_kind, sort_order) on table public.app_bargaining_case_files to authenticated;

-- 허용: 작업공간 주인.
create policy bargaining_cases_owner_all on public.app_bargaining_cases for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
create policy bargaining_mandates_owner_all on public.app_bargaining_mandates for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
create policy bargaining_ratifications_owner_all on public.app_bargaining_ratifications for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
create policy bargaining_case_files_owner_all on public.app_bargaining_case_files for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

-- 좁히기: 기능 bargaining이 켜진 작업공간만(읽기·쓰기 모두) + 연결 대상이 같은 작업공간.
create policy bargaining_cases_feature on public.app_bargaining_cases as restrictive for all to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'bargaining'))
  with check (private.app_workspace_has_feature(workspace_id, 'bargaining')
    and exists (select 1 from public.app_suborganizations o
                 where o.id = app_bargaining_cases.organization_id and o.workspace_id = app_bargaining_cases.workspace_id)
    and (app_bargaining_cases.folder_id is null or exists (select 1 from public.app_library_folders f
                 where f.id = app_bargaining_cases.folder_id and f.workspace_id = app_bargaining_cases.workspace_id)));
create policy bargaining_mandates_feature on public.app_bargaining_mandates as restrictive for all to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'bargaining'))
  with check (private.app_workspace_has_feature(workspace_id, 'bargaining'));
create policy bargaining_ratifications_feature on public.app_bargaining_ratifications as restrictive for all to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'bargaining'))
  with check (private.app_workspace_has_feature(workspace_id, 'bargaining'));
create policy bargaining_case_files_feature on public.app_bargaining_case_files as restrictive for all to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'bargaining'))
  with check (private.app_workspace_has_feature(workspace_id, 'bargaining')
    and exists (select 1 from public.app_documents d
                 where d.id = app_bargaining_case_files.document_id and d.workspace_id = app_bargaining_case_files.workspace_id));

-- 사후 확인: 새 표 4개 RLS 켬·정책 2개(주인 허용 + bargaining 좁히기, 모두 authenticated)·anon·service_role 없음·칸 단위 권한 그대로,
-- 운영자 표는 RLS 켬·정책 없음·API 역할 권한 없음 그대로, bargaining 허용 행 없음. 다르면 전체 취소.
do $$
declare
  t regclass;
begin
  foreach t in array array['public.app_bargaining_cases'::regclass, 'public.app_bargaining_mandates'::regclass,
                           'public.app_bargaining_ratifications'::regclass, 'public.app_bargaining_case_files'::regclass] loop
    if not (select relrowsecurity from pg_class where oid = t)
       or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('anon', t, 'select,insert,update,references')
       or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('service_role', t, 'select,insert,update,references')
       or not has_table_privilege('authenticated', t, 'select,delete')
       or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
       or not has_column_privilege('authenticated', t, 'workspace_id', 'insert')
       or has_column_privilege('authenticated', t, 'workspace_id', 'update')
       or has_column_privilege('authenticated', t, 'id', 'update')
       or has_column_privilege('authenticated', t, 'created_at', 'insert')
       or has_column_privilege('authenticated', t, 'created_at', 'update')
       or (select count(*) from pg_policy where polrelid = t) <> 2
       or (select count(*) from pg_policy where polrelid = t and polpermissive and polcmd = '*'
             and polroles = array[to_regrole('authenticated')::oid]
             and pg_get_expr(polqual, polrelid) = 'private.app_is_workspace_owner(workspace_id)'
             and pg_get_expr(polwithcheck, polrelid) = 'private.app_is_workspace_owner(workspace_id)') <> 1
       or (select count(*) from pg_policy where polrelid = t and not polpermissive and polcmd = '*'
             and polroles = array[to_regrole('authenticated')::oid]
             and pg_get_expr(polqual, polrelid) = 'private.app_workspace_has_feature(workspace_id, ''bargaining''::text)'
             and pg_get_expr(polwithcheck, polrelid) ~ 'private\.app_workspace_has_feature\(workspace_id, ''bargaining''::text\)') <> 1
       or exists (select 1 from pg_trigger where tgrelid = t and not tgisinternal) then
      raise exception 'BARGAINING_CASES_POSTCHECK_FAILED; stop';
    end if;
  end loop;
  if has_column_privilege('authenticated', 'public.app_bargaining_cases', 'organization_id', 'update')
     or has_column_privilege('authenticated', 'public.app_bargaining_mandates', 'case_id', 'update')
     or has_column_privilege('authenticated', 'public.app_bargaining_ratifications', 'case_id', 'update')
     or has_column_privilege('authenticated', 'public.app_bargaining_case_files', 'case_id', 'update')
     or has_column_privilege('authenticated', 'public.app_bargaining_case_files', 'document_id', 'update')
     or not has_column_privilege('authenticated', 'public.app_bargaining_cases', 'deleted_at', 'update')
     or not (select relrowsecurity from pg_class where oid = 'public.app_operator_features'::regclass)
     or exists (select 1 from pg_policy where polrelid = 'public.app_operator_features'::regclass)
     or has_table_privilege('authenticated', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('anon', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('service_role', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or exists (select 1 from public.app_operator_features where feature = 'bargaining') then
    raise exception 'BARGAINING_CASES_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261214100000', 'bargaining_cases', array['BARGAIN 1: operator feature key bargaining (no allow row); app_bargaining_cases (org, year, kind, title, counterpart, status, 6 dates, validity, 3 summaries, case folder, trash time), app_bargaining_mandates (negotiate/conclude, many per kind), app_bargaining_ratifications (rounds), app_bargaining_case_files (library document + kind) — children tied by (workspace_id, case_id) composite keys; owner permissive + bargaining restrictive (read and write, same-workspace links); column grants; no anon/PUBLIC/service_role, no functions/triggers/extensions']);
commit;
