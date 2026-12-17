begin;
-- BARGAIN ⑤(요청 #4399, 설계 docs/design/bargaining-cases.md 7절): Claude 연결 읽기 도구 2개 — 교섭 건 찾기·교섭 건 한 건.
-- 무엇:
--   기록 표 app_mcp_read_log 도구 이름 검사 19개 → 21개(web2_bargaining_cases·web2_bargaining_case_get). 같은 이름 검사로 다시 만든다.
--   문지기 private.app_mcp_gate 교체(같은 이름·인자·DEFINER·search_path ''·실행권). 20261201153000(텔레그램 판) 본문 그대로에
--     ① 허용 도구 이름 2개 ② 두 도구는 운영자 기능 bargaining을 켠 작업공간만(아니면 NOT_ALLOWED, 거절은 기록 없음)만 더한다.
--   읽기 함수 public.app_mcp_bargaining_cases(조직·연도·구분·진행상황·건수)·public.app_mcp_bargaining_case_get(교섭 건 ID)
--     — SECURITY INVOKER·search_path ''·authenticated만 실행. 첫 줄에서 문지기를 부르고(작업공간은 문지기가 위임 열쇠로 정함, 입력으로 받지 않음),
--     표 읽기는 기존 owner RLS + 기능 bargaining restrictive 정책이 그대로 걸린다(두 겹). 칸은 함수 안 고정 목록만 내보낸다.
--     계산(찬성률·개시일·경고 글)은 화면 app/bargaining-model.mjs와 같은 규칙(tests/auth-handoff/bargaining-mcp-read-db.test.mjs가 대조).
-- 안 하는 것: 표·칸·정책·표 권한·자료 변경, 쓰기 도구, anon·PUBLIC·service_role 권한, rtw 객체. 공유(app_collab_*) 길 없음(내 작업공간만).
-- 요청 전 함수(L1)의 허용 RPC 이름 목록은 SQL Editor 파일 docs/ops/mcp-claude-bargain-guard.*.sql로 넓힌다(이 두 함수만).
-- 짝: docs/20261216220000_bargaining_mcp_read.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261216220000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261201153000' and name = 'tg_archive') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261214100000' and name = 'bargaining_cases') <> 1
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_mcp_gate(text)') and prosecdef and proconfig = array['search_path=""'])
     or pg_get_functiondef(to_regprocedure('private.app_mcp_gate(text)')) not like '%''web2_tg_search'', ''web2_tg_get'') then%'
     or pg_get_functiondef(to_regprocedure('private.app_mcp_gate(text)')) like '%bargaining%'
     or (select count(*) from pg_constraint c where c.conrelid = to_regclass('public.app_mcp_read_log') and c.conname = 'app_mcp_read_log_tool_check'
           and pg_get_constraintdef(c.oid) like '%web2_tg_get%' and pg_get_constraintdef(c.oid) not like '%bargaining%') <> 1
     or to_regprocedure('public.app_mcp_bargaining_cases(text,integer,text,text,integer)') is not null
     or to_regprocedure('public.app_mcp_bargaining_case_get(text)') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and prosecdef)
     or to_regprocedure('private.app_mcp_gate_done(text,integer,integer)') is null
     or to_regprocedure('private.app_mcp_clip(text,integer)') is null
     or to_regprocedure('private.app_mcp_arg(text,integer)') is null
     or to_regprocedure('private.app_mcp_uuid(text)') is null
     or to_regclass('public.app_documents') is null
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_documents') and not attisdropped
           and attname in ('id', 'workspace_id', 'title', 'file_name', 'file_id', 'created_at')) <> 6
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_suborganizations') and not attisdropped
           and attname in ('id', 'workspace_id', 'name', 'aliases', 'deleted_at')) <> 5
     or exists (select 1 from pg_class where oid in (to_regclass('public.app_bargaining_cases'), to_regclass('public.app_bargaining_mandates'),
                  to_regclass('public.app_bargaining_ratifications'), to_regclass('public.app_bargaining_case_files'))
                and not relrowsecurity)
     or (select count(*) from pg_policy where polname in ('bargaining_cases_feature', 'bargaining_mandates_feature', 'bargaining_ratifications_feature', 'bargaining_case_files_feature')
           and not polpermissive) <> 4 then
    raise exception 'BARGAINING_MCP_READ_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 기록 표 도구 이름 검사 ---------------------------------------------------------------------------
alter table public.app_mcp_read_log drop constraint app_mcp_read_log_tool_check;
alter table public.app_mcp_read_log add constraint app_mcp_read_log_tool_check check (tool in ('web2_org_status', 'web2_business_reports', 'web2_project_status',
  'ledger_search', 'ledger_get', 'web2_notes_search', 'google_where',
  'web2_day_list', 'web2_day_get', 'web2_calls_list', 'web2_call_get', 'web2_recordings_list', 'web2_recording_get',
  'web2_basket_search', 'web2_basket_get', 'web2_family_list', 'web2_family_get',
  'web2_tg_search', 'web2_tg_get', 'web2_bargaining_cases', 'web2_bargaining_case_get'));

-- 문지기 교체. 텔레그램 판(20261201153000) 검사 한 줄도 빼지 않고, 교섭 건 도구 이름 2개와 기능 bargaining 확인만 더한다.
create or replace function private.app_mcp_gate(p_tool text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_claims jsonb := coalesce((select auth.jwt()), '{}'::jsonb);
  v_client text;
  v_session text;
  v_owned integer;
  v_ws uuid;
  v_enabled boolean;
  v_allowed text;
  v_revoked timestamptz;
  v_started timestamptz;
  v_area text;
  v_area_on boolean;
  v_s public.app_mcp_settings%rowtype;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  v_client := coalesce(v_claims ->> 'client_id', '');
  v_session := coalesce(v_claims ->> 'session_id', '');
  if p_tool is null or p_tool not in ('web2_org_status', 'web2_business_reports', 'web2_project_status',
      'ledger_search', 'ledger_get', 'web2_notes_search', 'google_where',
      'web2_day_list', 'web2_day_get', 'web2_calls_list', 'web2_call_get', 'web2_recordings_list', 'web2_recording_get',
      'web2_basket_search', 'web2_basket_get', 'web2_family_list', 'web2_family_get',
      'web2_tg_search', 'web2_tg_get', 'web2_bargaining_cases', 'web2_bargaining_case_get') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 1. 로그인 + OAuth 클라이언트 열쇠(일반 Web2 로그인 열쇠는 client_id가 없어 거절).
  if v_uid is null or v_client = '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 2. 부른 사람이 owner인 작업공간이 정확히 하나. 작업공간은 이 결과만 쓴다.
  select pg_catalog.count(*)::integer, (pg_catalog.array_agg(m.workspace_id))[1] into v_owned, v_ws
    from public.app_workspace_members m
   where m.user_id = v_uid and m.role = 'owner';
  if v_owned <> 1 or v_ws is null or not private.app_is_workspace_owner(v_ws) then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 1(이어서). 허용 클라이언트와 같은지. 설정 행을 잠가 같은 작업공간의 동시 호출을 한 줄로 세운다(상한 셈이 겹치지 않게).
  select s.* into v_s
    from public.app_mcp_settings s
   where s.workspace_id = v_ws
     for update;
  v_enabled := v_s.enabled;
  v_allowed := v_s.allowed_client_id;
  v_revoked := v_s.revoked_before;
  if v_s.workspace_id is null or v_allowed is null or v_allowed <> v_client then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 3. 스위치.
  if v_enabled is not true then
    raise exception using errcode = 'PT403', message = 'DISCONNECTED';
  end if;
  -- 4. [모든 연결 끊기]: 열쇠의 로그인 세션이 그 시각 뒤에 만들어졌어야 한다.
  if v_revoked is not null then
    if v_session !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception using errcode = 'PT403', message = 'DISCONNECTED';
    end if;
    select se.created_at into v_started
      from auth.sessions se
     where se.id = v_session::uuid and se.user_id = v_uid;
    if v_started is null or v_started <= v_revoked then
      raise exception using errcode = 'PT403', message = 'DISCONNECTED';
    end if;
  end if;
  -- 4-1(3판, TG-수집함찾기 ② 텔레그램 더함). 영역 도구: 영역 스위치·운영자 기능·앱 잠금.
  v_area := case
    when p_tool in ('web2_day_list', 'web2_day_get') then 'diary'
    when p_tool in ('web2_calls_list', 'web2_call_get') then 'calls'
    when p_tool in ('web2_recordings_list', 'web2_recording_get') then 'recordings'
    when p_tool in ('web2_basket_search', 'web2_basket_get') then 'basket'
    when p_tool in ('web2_family_list', 'web2_family_get') then 'family'
    when p_tool in ('web2_tg_search', 'web2_tg_get') then 'telegram'
  end;
  if v_area is not null then
    if (v_area = 'calls' and not private.app_workspace_has_feature(v_ws, 'calls'))
       or (v_area = 'family' and not private.app_workspace_has_feature(v_ws, 'family'))
       or (v_area = 'telegram' and not private.app_workspace_has_feature(v_ws, 'telegram')) then
      raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
    end if;
    v_area_on := case v_area
      when 'diary' then v_s.area_diary when 'calls' then v_s.area_calls when 'recordings' then v_s.area_recordings
      when 'basket' then v_s.area_basket when 'family' then v_s.area_family when 'telegram' then v_s.area_telegram end;
    if v_area_on is not true or v_area = any (private.app_mcp_locked_areas()) then
      raise exception using errcode = 'PT403', message = 'AREA_OFF';
    end if;
  end if;
  -- 4-2(BARGAIN ⑤). 교섭 건 도구: 운영자 기능 bargaining을 켠 작업공간만(영역 스위치·앱 잠금 칸은 없다 — 기능 켬 = 이 영역 켬, 설계 7절).
  if p_tool in ('web2_bargaining_cases', 'web2_bargaining_case_get') and not private.app_workspace_has_feature(v_ws, 'bargaining') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 5. 상한: 최근 1분 20번 미만, 오늘(KST) 300번 미만(통과한 호출만 센다).
  if (select pg_catalog.count(*) from public.app_mcp_read_log l
       where l.workspace_id = v_ws and l.status = 'ok' and l.called_at > pg_catalog.now() - interval '1 minute') >= 20
     or (select pg_catalog.count(*) from public.app_mcp_read_log l
       where l.workspace_id = v_ws and l.status = 'ok' and l.called_at >= v_day_start) >= 300 then
    raise exception using errcode = 'PT429', message = 'RATE_LIMITED';
  end if;
  -- 6. 기록 1행(실패하면 읽기도 실패).
  insert into public.app_mcp_read_log(workspace_id, tool, status) values (v_ws, p_tool, 'ok');
  return v_ws;
end
$$;
revoke all on function private.app_mcp_gate(text) from public, anon, service_role;
grant execute on function private.app_mcp_gate(text) to authenticated;

-- 도우미(INVOKER, authenticated만 — 두 읽기 함수 안에서만 쓴다) ---------------------------------------------
-- 교섭 건 한 건의 요지(목록·한 건 공통 칸). 화면 app/bargaining-model.mjs와 같은 규칙:
--   구분·진행상황 이름, 개시일 = 1차 본교섭일 또는 요구안 전달일, 찬성률 = 마지막 차수 찬성수÷투표수×100(소수 첫째 자리),
--   경고 ① 조인일 < 체결권 위임장 중 가장 이른 날짜, 경고 ② 날짜 앞뒤 어긋남(교섭 순서 6칸 중 있는 날짜끼리).
create function private.app_mcp_bargain_row(p_case_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  c public.app_bargaining_cases%rowtype;
  v_org text;
  v_last record;
  v_conclude date;
  v_warn jsonb := '[]'::jsonb;
  v_bad text[] := '{}';
  v_names text[] := array['요구안 전달', '1차 본교섭', '결렬', '쟁의권 확보', '잠정합의', '조인'];
  v_days date[];
  v_files jsonb;
  i integer;
  j integer;
begin
  select * into c from public.app_bargaining_cases b where b.id = p_case_id;
  if c.id is null then
    return null;
  end if;
  select o.name into v_org from public.app_suborganizations o where o.id = c.organization_id;
  select r.round, r.voted, r.yes, r.result into v_last from public.app_bargaining_ratifications r where r.case_id = c.id order by r.round desc limit 1;
  select pg_catalog.min(m.issued_on) into v_conclude from public.app_bargaining_mandates m where m.case_id = c.id and m.kind = 'conclude' and m.issued_on is not null;
  if c.signed_on is not null and v_conclude is not null and c.signed_on < v_conclude then
    v_warn := v_warn || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'signed-before-mandate',
      'text', pg_catalog.format('조인일(%s.%s)이 체결권 위임장 날짜(%s.%s)보다 빨라요.',
        pg_catalog.date_part('month', c.signed_on)::int, pg_catalog.date_part('day', c.signed_on)::int,
        pg_catalog.date_part('month', v_conclude)::int, pg_catalog.date_part('day', v_conclude)::int)));
  end if;
  v_days := array[c.demand_sent_on, c.first_session_on, c.broke_off_on, c.strike_right_on, c.tentative_on, c.signed_on];
  for i in 1..6 loop
    for j in (i + 1)..6 loop
      if v_days[i] is not null and v_days[j] is not null and v_days[j] < v_days[i] then
        if not (v_names[i] = any (v_bad)) then v_bad := v_bad || v_names[i]; end if;
        if not (v_names[j] = any (v_bad)) then v_bad := v_bad || v_names[j]; end if;
      end if;
    end loop;
  end loop;
  if pg_catalog.cardinality(v_bad) > 0 then
    select pg_catalog.array_agg(n order by pg_catalog.array_position(v_names, n)) into v_bad from pg_catalog.unnest(v_bad) n;
    v_warn := v_warn || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'date-order',
      'text', '날짜 순서가 어긋나요: ' || pg_catalog.array_to_string(v_bad, ' · ')));
  end if;
  select coalesce(pg_catalog.jsonb_object_agg(k.file_kind, k.n), '{}'::jsonb) into v_files
    from (select f.file_kind, pg_catalog.count(*)::int n from public.app_bargaining_case_files f where f.case_id = c.id group by f.file_kind) k;
  return pg_catalog.jsonb_build_object(
    'type', 'bargaining_case', 'id', c.id,
    'organization', pg_catalog.jsonb_build_object('id', c.organization_id, 'name', private.app_mcp_clip(v_org, 100)),
    'title', private.app_mcp_clip(c.title, 60), 'year', c.year,
    'kind', case c.kind when 'wage' then '임협' when 'collective' then '단협' when 'supplement' then '보충협약' when 'subcontract' then '원하청' end,
    'counterpart', private.app_mcp_clip(c.counterpart, 80),
    'status', case c.status when 'preparing' then '준비중' when 'bargaining' then '교섭진행중' when 'tentative' then '잠정합의' when 'concluded' then '체결' end,
    'start_day', coalesce(c.first_session_on, c.demand_sent_on), 'tentative_on', c.tentative_on, 'signed_on', c.signed_on,
    'approval_rate', case when v_last.voted > 0 and v_last.yes is not null then pg_catalog.round(v_last.yes::numeric * 100 / v_last.voted, 1) end,
    'last_round', case when v_last.round is not null then pg_catalog.jsonb_build_object('round', v_last.round,
      'result', case v_last.result when 'passed' then '가결' when 'failed' then '부결' end) end,
    'valid_from', c.valid_from, 'valid_to', c.valid_to,
    'demand_summary', private.app_mcp_clip(c.demand_summary, 1000), 'employer_summary', private.app_mcp_clip(c.employer_summary, 1000),
    'agreed_summary', private.app_mcp_clip(c.agreed_summary, 1000),
    'warnings', v_warn, 'file_counts', v_files);
end
$$;
revoke all on function private.app_mcp_bargain_row(uuid) from public, anon, service_role;
grant execute on function private.app_mcp_bargain_row(uuid) to authenticated;

-- 구분·진행상황 입력: 화면 이름(임협·교섭진행중 …) 또는 저장 값(wage·bargaining …) → 저장 값. 모르는 값은 BAD_INPUT.
create function private.app_mcp_bargain_code(p_text text, p_what text)
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  v text := private.app_mcp_arg(p_text, 20);
  r text;
begin
  if v is null then
    return null;
  end if;
  if p_what = 'kind' then
    r := case v when '임협' then 'wage' when '단협' then 'collective' when '보충협약' then 'supplement' when '원하청' then 'subcontract'
                when 'wage' then 'wage' when 'collective' then 'collective' when 'supplement' then 'supplement' when 'subcontract' then 'subcontract' end;
  else
    r := case v when '준비중' then 'preparing' when '교섭진행중' then 'bargaining' when '잠정합의' then 'tentative' when '체결' then 'concluded'
                when 'preparing' then 'preparing' when 'bargaining' then 'bargaining' when 'tentative' then 'tentative' when 'concluded' then 'concluded' end;
  end if;
  if r is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  return r;
end
$$;
revoke all on function private.app_mcp_bargain_code(text, text) from public, anon, service_role;
grant execute on function private.app_mcp_bargain_code(text, text) to authenticated;

-- 읽기 함수 ---------------------------------------------------------------------------------------

-- web2_bargaining_cases: 교섭 건 찾기. 조직(이름·다른 이름·ID, 일부 일치는 6곳까지)·연도·구분·진행상황, 최신 연도부터, 휴지통 제외.
create function public.app_mcp_bargaining_cases(p_organization text default null, p_year integer default null, p_kind text default null,
                                                p_status text default null, p_limit integer default 20)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_q text := private.app_mcp_arg(p_organization, 50);
  v_kind text := private.app_mcp_bargain_code(p_kind, 'kind');
  v_status text := private.app_mcp_bargain_code(p_status, 'status');
  v_limit integer := coalesce(p_limit, 20);
  v_ws uuid;
  v_orgs uuid[];
  v_ids uuid[];
  v_total integer;
  v_records jsonb;
begin
  if v_limit < 1 or v_limit > 50 or (p_year is not null and (p_year < 2000 or p_year > 2100)) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ws := private.app_mcp_gate('web2_bargaining_cases');
  if v_q is not null then
    select pg_catalog.array_agg(o.id) into v_orgs
      from public.app_suborganizations o
     where o.workspace_id = v_ws and o.deleted_at is null
       and (o.id::text = pg_catalog.lower(v_q) or pg_catalog.lower(o.name) = pg_catalog.lower(v_q)
            or exists (select 1 from pg_catalog.unnest(coalesce(o.aliases, '{}'::text[])) x where pg_catalog.lower(x) = pg_catalog.lower(v_q)));
    if v_orgs is null then
      select pg_catalog.array_agg(k.id) into v_orgs
        from (select o.id from public.app_suborganizations o
               where o.workspace_id = v_ws and o.deleted_at is null
                 and pg_catalog.strpos(pg_catalog.lower(o.name), pg_catalog.lower(v_q)) > 0
               order by o.name limit 6) k;
    end if;
    v_orgs := coalesce(v_orgs, '{}'::uuid[]);
  end if;
  select pg_catalog.count(*)::integer, (pg_catalog.array_agg(b.id order by b.year desc, b.created_at desc, b.id))[1:v_limit]
    into v_total, v_ids
    from public.app_bargaining_cases b
   where b.workspace_id = v_ws and b.deleted_at is null
     and (v_orgs is null or b.organization_id = any (v_orgs))
     and (p_year is null or b.year = p_year)
     and (v_kind is null or b.kind = v_kind)
     and (v_status is null or b.status = v_status);
  select coalesce(pg_catalog.jsonb_agg(private.app_mcp_bargain_row(x.id) order by x.ord), '[]'::jsonb) into v_records
    from pg_catalog.unnest(coalesce(v_ids, '{}'::uuid[])) with ordinality x(id, ord);
  perform private.app_mcp_gate_done('web2_bargaining_cases', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', v_total > v_limit, 'withheld', pg_catalog.jsonb_build_object(), 'untrusted_text', true);
end
$$;
revoke all on function public.app_mcp_bargaining_cases(text, integer, text, text, integer) from public, anon, service_role;
grant execute on function public.app_mcp_bargaining_cases(text, integer, text, text, integer) to authenticated;

-- web2_bargaining_case_get: 교섭 건 한 건 — 위 요지 + 날짜 6개 전부 + 인준투표 차수 + 위임장 + 파일(종류·이름·올린 날·Drive 파일 ID).
create function public.app_mcp_bargaining_case_get(p_case_id text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := private.app_mcp_uuid(p_case_id);
  v_ws uuid;
  v_row jsonb;
  v_records jsonb := '[]'::jsonb;
begin
  v_ws := private.app_mcp_gate('web2_bargaining_case_get');
  if exists (select 1 from public.app_bargaining_cases b where b.id = v_id and b.workspace_id = v_ws and b.deleted_at is null) then
    v_row := private.app_mcp_bargain_row(v_id);
    select v_row || pg_catalog.jsonb_build_object(
        'dates', pg_catalog.jsonb_build_object('demand_sent_on', b.demand_sent_on, 'first_session_on', b.first_session_on, 'broke_off_on', b.broke_off_on,
          'strike_right_on', b.strike_right_on, 'tentative_on', b.tentative_on, 'signed_on', b.signed_on),
        'rounds', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'round', r.round, 'eligible', r.eligible, 'voted', r.voted, 'yes', r.yes,
            'approval_rate', case when r.voted > 0 and r.yes is not null then pg_catalog.round(r.yes::numeric * 100 / r.voted, 1) end,
            'turnout', case when r.eligible > 0 and r.voted is not null then pg_catalog.round(r.voted::numeric * 100 / r.eligible, 1) end,
            'method', case r.method when 'assembly' then '총회' when 'electronic' then '전자투표' when 'delegates' then '대의원대회' end,
            'vote_from', r.vote_from, 'vote_to', r.vote_to, 'result', case r.result when 'passed' then '가결' when 'failed' then '부결' end) order by r.round)
          from public.app_bargaining_ratifications r where r.case_id = b.id), '[]'::jsonb),
        'mandates', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'kind', case m.kind when 'negotiate' then '교섭권' when 'conclude' then '체결권' end,
            'serial', private.app_mcp_clip(m.serial, 40), 'issued_on', m.issued_on, 'recipient', private.app_mcp_clip(m.recipient, 80),
            'scope', case m.scope when 'wage_only' then '임협만' when 'wage_collective' then '임단협' when 'other' then '기타' end,
            'scope_note', private.app_mcp_clip(m.scope_note, 100)) order by case m.kind when 'negotiate' then 0 else 1 end, m.sort_order, m.created_at, m.id)
          from public.app_bargaining_mandates m where m.case_id = b.id), '[]'::jsonb),
        'files', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'kind', case f.file_kind when 'demand' then '요구안' when 'negotiate_mandate' then '교섭권 위임장' when 'tentative' then '잠정합의안'
                      when 'ratify_result' then '인준투표 결과' when 'explainer' then '잠정합의 해설서' when 'conclude_mandate' then '체결권 위임장'
                      when 'agreement' then '합의서' end,
            'title', private.app_mcp_clip(coalesce(d.title, d.file_name), 200), 'file_name', private.app_mcp_clip(d.file_name, 200),
            'uploaded_on', (d.created_at at time zone 'Asia/Seoul')::date, 'drive_file_id', private.app_mcp_clip(d.file_id, 200))
            order by pg_catalog.array_position(array['demand', 'negotiate_mandate', 'tentative', 'ratify_result', 'explainer', 'conclude_mandate', 'agreement'], f.file_kind), f.sort_order, f.created_at, f.id)
          from public.app_bargaining_case_files f join public.app_documents d on d.id = f.document_id
         where f.case_id = b.id), '[]'::jsonb))
      into v_row
      from public.app_bargaining_cases b where b.id = v_id;
    v_records := pg_catalog.jsonb_build_array(v_row);
  end if;
  perform private.app_mcp_gate_done('web2_bargaining_case_get', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', false, 'withheld', pg_catalog.jsonb_build_object(), 'untrusted_text', true);
end
$$;
revoke all on function public.app_mcp_bargaining_case_get(text) from public, anon, service_role;
grant execute on function public.app_mcp_bargaining_case_get(text) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261216220000', 'bargaining_mcp_read', array['BARGAIN 5: app_mcp_read_log tool check widened from 19 to 21 names (web2_bargaining_cases, web2_bargaining_case_get); private.app_mcp_gate replaced with the same name, signature, SECURITY DEFINER, empty search_path and grants, keeping every telegram edition check and adding the two tool names plus an operator feature bargaining check for them; private SECURITY INVOKER helpers app_mcp_bargain_row(uuid) and app_mcp_bargain_code(text,text); public SECURITY INVOKER read RPCs app_mcp_bargaining_cases(text,integer,text,text,integer) and app_mcp_bargaining_case_get(text) with fixed column lists, authenticated execute only; no table, column, policy, table grant or row change; no anon, PUBLIC or service_role privilege; pre-request allow list widening is a separate SQL Editor file']);
commit;
