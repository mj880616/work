begin;
-- 20261216220000_bargaining_mcp_read의 짝 되돌리기. SQL Editor 경로 전용(확장 규칙 migration이라 workflow rollback 모드 밖).
-- 순서: 먼저 요청 전 함수 목록 되돌리기(docs/ops/mcp-claude-bargain-guard.rollback.sql)를 실행한 뒤 이 파일.
-- 무엇: 새 함수 4개를 지우고, 문지기를 텔레그램 판(20261201153000) 본문 그대로로, 기록 표 도구 이름 검사를 19개로 돌리고, 기록 1행을 지운다.
-- 멈춤: 교섭 건 도구 호출 기록 행이 있으면(이름 검사를 19개로 돌릴 수 없음) 멈춘다 — 그때는 Edge mcp-read를 이전 운영 SHA로 다시 배포해 도구만 내린다.
-- 자료(교섭 건 표)·표 권한·정책은 이 migration이 바꾸지 않았으므로 건드리지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261216220000' and name = 'bargaining_mcp_read') <> 1 then
    raise exception 'BARGAINING_MCP_READ_ROLLBACK_NOT_APPLIED; stop';
  end if;
  if to_regprocedure('public.app_mcp_pre_request()') is not null
     and pg_get_functiondef(to_regprocedure('public.app_mcp_pre_request()')) like '%bargaining%' then
    raise exception 'BARGAINING_MCP_READ_ROLLBACK_GUARD_FIRST; stop';
  end if;
  if exists (select 1 from public.app_mcp_read_log where tool in ('web2_bargaining_cases', 'web2_bargaining_case_get')) then
    raise exception 'BARGAINING_MCP_READ_ROLLBACK_LOG_ROWS; stop';
  end if;
end
$$;

drop function public.app_mcp_bargaining_case_get(text);
drop function public.app_mcp_bargaining_cases(text, integer, text, text, integer);
drop function private.app_mcp_bargain_code(text, text);
drop function private.app_mcp_bargain_row(uuid);

alter table public.app_mcp_read_log drop constraint app_mcp_read_log_tool_check;
alter table public.app_mcp_read_log add constraint app_mcp_read_log_tool_check check (tool in ('web2_org_status', 'web2_business_reports', 'web2_project_status',
  'ledger_search', 'ledger_get', 'web2_notes_search', 'google_where',
  'web2_day_list', 'web2_day_get', 'web2_calls_list', 'web2_call_get', 'web2_recordings_list', 'web2_recording_get',
  'web2_basket_search', 'web2_basket_get', 'web2_family_list', 'web2_family_get',
  'web2_tg_search', 'web2_tg_get'));

-- 문지기: 텔레그램 판 본문 그대로(20261201153000).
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
      'web2_tg_search', 'web2_tg_get') then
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

delete from supabase_migrations.schema_migrations where version = '20261216220000' and name = 'bargaining_mcp_read';
commit;
