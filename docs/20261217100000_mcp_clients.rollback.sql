begin;
-- 20261217100000_mcp_clients의 짝 되돌리기. SQL Editor 경로 전용(확장 규칙 migration이고 옛 함수 본문을 되살리므로 workflow rollback 모드 밖).
-- 무엇: ① Claude 줄의 지금 값(켜짐·영역·쓰기 스위치·끊은 시각)을 옛 설정 표로 돌려 적는다(P2 뒤에는 화면이 연결 줄만 고치므로 — 끊김 없이 되돌리기 위해).
--   ② 문지기 6개를 바로 앞 판 본문 그대로(같은 이름·서명·보안·권한)로 되살린다. ③ 새 트리거 3개·새 함수 3개·기록 표 client_key 칸·연결 표를 지운다.
--   ④ 기록 1행을 지운다. Claude 말고 다른 연결 줄(Muse 등)은 표와 함께 사라진다 — 그 연결은 옛 문지기에서 NOT_ALLOWED가 된다(의도).
-- 멈춤: 이번 기록이 없을 때.
-- 쓰기 전에 snapshot(docs/20261217100000_mcp_clients.snapshot.sql)을 저장해 두고, 실행 뒤 같은 snapshot이 적용 전과 같은지 대조한다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261217100000' and name = 'mcp_clients') <> 1
     or to_regclass('public.app_mcp_clients') is null then
    raise exception 'MCP_CLIENTS_ROLLBACK_NOT_APPLIED; stop';
  end if;
end
$$;

-- ① 옮겨 주는 트리거부터 떼고, Claude 줄 값을 옛 설정 행으로.
drop trigger app_mcp_settings_sync on public.app_mcp_settings;
update public.app_mcp_settings s
   set enabled = c.enabled, area_diary = c.area_diary, area_calls = c.area_calls, area_recordings = c.area_recordings,
       area_basket = c.area_basket, area_family = c.area_family, area_telegram = c.area_telegram,
       write_enabled = c.write_on, revoked_before = c.revoked_before, updated_at = now()
  from public.app_mcp_clients c
 where c.workspace_id = s.workspace_id and c.client_id = s.allowed_client_id and c.client_key = 'claude'
   and (s.enabled, s.area_diary, s.area_calls, s.area_recordings, s.area_basket, s.area_family, s.area_telegram, s.write_enabled, s.revoked_before)
       is distinct from (c.enabled, c.area_diary, c.area_calls, c.area_recordings, c.area_basket, c.area_family, c.area_telegram, c.write_on, c.revoked_before);

-- ② 문지기를 앞 판 본문 그대로.
-- private.app_mcp_gate: 20261216220000_bargaining_mcp_read 본문 그대로.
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

-- private.app_mcp_write_check: 20261128100000_mcp_claude_write 본문 그대로.
create or replace function private.app_mcp_write_check(p_lock boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_claims jsonb := coalesce((select auth.jwt()), '{}'::jsonb);
  v_client text := coalesce(v_claims ->> 'client_id', '');
  v_session text := coalesce(v_claims ->> 'session_id', '');
  v_owned integer;
  v_ws uuid;
  v_s public.app_mcp_settings%rowtype;
  v_started timestamptz;
begin
  -- 1. 로그인 + OAuth 클라이언트 열쇠(일반 로그인 열쇠는 client_id가 없어 거절).
  if v_uid is null or v_client = '' then
    return pg_catalog.jsonb_build_object('status', 'NOT_ALLOWED');
  end if;
  -- 2. 부른 사람이 owner인 작업공간이 정확히 하나.
  select pg_catalog.count(*)::integer, (pg_catalog.array_agg(m.workspace_id))[1] into v_owned, v_ws
    from public.app_workspace_members m
   where m.user_id = v_uid and m.role = 'owner';
  if v_owned <> 1 or v_ws is null or not private.app_is_workspace_owner(v_ws) then
    return pg_catalog.jsonb_build_object('status', 'NOT_ALLOWED');
  end if;
  if p_lock then
    select s.* into v_s from public.app_mcp_settings s where s.workspace_id = v_ws for update;
  else
    select s.* into v_s from public.app_mcp_settings s where s.workspace_id = v_ws;
  end if;
  -- 허용 클라이언트·운영자 기능(SQL로만 넣는 허용 표).
  if v_s.workspace_id is null or v_s.allowed_client_id is null or v_s.allowed_client_id <> v_client
     or not private.app_workspace_has_feature(v_ws, 'mcp_write') then
    return pg_catalog.jsonb_build_object('status', 'NOT_ALLOWED');
  end if;
  -- 3. 연결 스위치. 4. [모든 연결 끊기].
  if v_s.enabled is not true then
    return pg_catalog.jsonb_build_object('status', 'DISCONNECTED');
  end if;
  if v_s.revoked_before is not null then
    if v_session !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return pg_catalog.jsonb_build_object('status', 'DISCONNECTED');
    end if;
    select se.created_at into v_started from auth.sessions se where se.id = v_session::uuid and se.user_id = v_uid;
    if v_started is null or v_started <= v_s.revoked_before then
      return pg_catalog.jsonb_build_object('status', 'DISCONNECTED');
    end if;
  end if;
  -- 쓰기 스위치(화면, 기본 꺼짐).
  if v_s.write_enabled is not true then
    return pg_catalog.jsonb_build_object('status', 'WRITE_OFF');
  end if;
  return pg_catalog.jsonb_build_object('status', 'ok', 'workspace_id', v_ws);
end
$$;
revoke all on function private.app_mcp_write_check(boolean) from public, anon, service_role;
grant execute on function private.app_mcp_write_check(boolean) to authenticated;

-- private.app_mcp_write_gate: 20261212130000_mcp_claude_open_all 본문 그대로.
create or replace function private.app_mcp_write_gate(p_tool text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c jsonb;
  v_ws uuid;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if p_tool is null or (p_tool not in ('web2_record_get', 'web2_note_create', 'web2_note_edit', 'web2_update_create', 'web2_update_edit',
      'web2_trash', 'web2_work_line_add', 'web2_org_record_add', 'web2_org_record_edit', 'web2_business_record_add', 'web2_business_record_edit',
      'web2_attach_file', 'web2_attach_drive_file') and not (p_tool = any (private.app_mcp_write_ext_tools()))) then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_c := private.app_mcp_write_check(true);
  if v_c ->> 'status' <> 'ok' then
    raise exception using errcode = 'PT403', message = v_c ->> 'status';
  end if;
  v_ws := (v_c ->> 'workspace_id')::uuid;
  if (select pg_catalog.count(*) from public.app_mcp_write_log l
       where l.workspace_id = v_ws and l.called_at > pg_catalog.now() - interval '1 minute') >= 10
     or (select pg_catalog.count(*) from public.app_mcp_write_log l
       where l.workspace_id = v_ws and l.called_at >= v_day_start) >= 100 then
    raise exception using errcode = 'PT429', message = 'RATE_LIMITED';
  end if;
  return v_ws;
end
$$;
revoke all on function private.app_mcp_write_gate(text) from public, anon, service_role;
grant execute on function private.app_mcp_write_gate(text) to authenticated;

-- private.app_mcp_w_area_open: 20261212130000_mcp_claude_open_all 본문 그대로.
create or replace function private.app_mcp_w_area_open(p_area text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_area in ('calls', 'family'), false)
     and (select pg_catalog.count(*) from public.app_workspace_members m where m.user_id = (select auth.uid()) and m.role = 'owner') = 1
     and exists (
       select 1 from public.app_workspace_members m
         join public.app_mcp_settings s on s.workspace_id = m.workspace_id
        where m.user_id = (select auth.uid()) and m.role = 'owner'
          and private.app_workspace_has_feature(m.workspace_id, p_area)
          and (case p_area when 'calls' then s.area_calls when 'family' then s.area_family end) is true)
     and not (p_area = any (private.app_mcp_locked_areas()))
$$;
revoke all on function private.app_mcp_w_area_open(text) from public, anon, service_role;
grant execute on function private.app_mcp_w_area_open(text) to authenticated;

-- public.app_mcp_attach_commit: 20261128120000_mcp_claude_attach 본문 그대로.
create or replace function public.app_mcp_attach_commit(p_log_id uuid, p_user_id uuid, p_base timestamptz, p_file jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_log public.app_mcp_write_log%rowtype;
  v_s public.app_mcp_settings%rowtype;
  v_note public.app_notes%rowtype;
  v_size bigint;
  v_bytes bigint;
  v_after timestamptz;
  v_att jsonb;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if p_log_id is null or p_user_id is null or p_base is null or pg_catalog.jsonb_typeof(p_file) is distinct from 'object'
     or exists (select 1 from pg_catalog.jsonb_object_keys(p_file) k where k not in ('drive_file_id', 'file_name', 'mime_type', 'size_bytes'))
     or coalesce(p_file ->> 'drive_file_id', '') !~ '^[A-Za-z0-9_-]{1,255}$'
     or pg_catalog.jsonb_typeof(p_file -> 'file_name') is distinct from 'string'
     or pg_catalog.char_length(p_file ->> 'file_name') not between 1 and 255
     or coalesce(p_file ->> 'mime_type', '') !~ '^[^/[:space:]]{1,127}/[^/[:space:]]{1,127}$'
     or pg_catalog.jsonb_typeof(p_file -> 'size_bytes') is distinct from 'number' or (p_file ->> 'size_bytes') !~ '^[0-9]{1,10}$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_size := (p_file ->> 'size_bytes')::bigint;
  if v_size < 1 or v_size > 104857600 then
    raise exception using errcode = '22023', message = 'TOO_LARGE';
  end if;

  select l.* into v_log from public.app_mcp_write_log l where l.id = p_log_id for update;
  if v_log.id is null or v_log.action <> 'attach' or v_log.files is not null or v_log.after_version is not null
     or v_log.undone_at is not null or v_log.called_at < pg_catalog.now() - interval '10 minutes' then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_log.tool = 'web2_attach_file' and v_size > 8388608 then
    raise exception using errcode = '22023', message = 'TOO_LARGE';
  end if;
  -- 부른 사람(basket-files가 Auth로 확인한 사용자)이 그 기록 작업공간의 owner, 허용·스위치가 아직 켜져 있음.
  if not exists (select 1 from public.app_workspace_members m
                  where m.workspace_id = v_log.workspace_id and m.user_id = p_user_id and m.role = 'owner')
     -- 서버 키 호출이라 auth.uid()가 없다: 운영자 기능은 허용 표를 직접 본다(private.app_workspace_has_feature는 부른 사람 owner 확인을 겸함).
     or not exists (select 1 from public.app_operator_features f where f.workspace_id = v_log.workspace_id and f.feature = 'mcp_write') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  select s.* into v_s from public.app_mcp_settings s where s.workspace_id = v_log.workspace_id for update;
  if v_s.workspace_id is null or v_s.enabled is not true
     or (v_s.revoked_before is not null and v_s.revoked_before >= v_log.called_at) then
    raise exception using errcode = 'PT403', message = 'DISCONNECTED';
  end if;
  if v_s.write_enabled is not true then
    raise exception using errcode = 'PT403', message = 'WRITE_OFF';
  end if;
  select coalesce(pg_catalog.sum(l.file_bytes), 0) into v_bytes from public.app_mcp_write_log l
   where l.workspace_id = v_log.workspace_id and l.action = 'attach' and l.called_at >= v_day_start and l.id <> v_log.id;
  if v_bytes + v_size > 1073741824 then
    raise exception using errcode = 'PT429', message = 'RATE_LIMITED';
  end if;

  select n.* into v_note from public.app_notes n
   where n.id = v_log.target_id and n.workspace_id = v_log.workspace_id and n.deleted_at is null
     and n.kind = case v_log.kind when 'note' then 'note' else 'basket' end
   for update;
  if v_note.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_note.updated_at <> p_base then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  if pg_catalog.jsonb_typeof(v_note.attachments) <> 'array' or pg_catalog.jsonb_array_length(v_note.attachments) >= 20 then
    raise exception using errcode = '22023', message = 'TOO_MANY';
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_note.attachments) a where a ->> 'drive_file_id' = p_file ->> 'drive_file_id') then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  v_att := v_note.attachments || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
    'drive_file_id', p_file ->> 'drive_file_id', 'file_name', p_file ->> 'file_name', 'mime_type', p_file ->> 'mime_type', 'size_bytes', v_size));
  update public.app_notes n set attachments = v_att, updated_at = pg_catalog.clock_timestamp()
   where n.id = v_note.id and n.workspace_id = v_log.workspace_id and n.updated_at = p_base and n.deleted_at is null
   returning n.updated_at into v_after;
  if v_after is null then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  -- 기록에는 이름 없이 id·종류·크기만.
  update public.app_mcp_write_log l
     set files = pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('drive_file_id', p_file ->> 'drive_file_id', 'mime_type', p_file ->> 'mime_type', 'size_bytes', v_size)),
         file_bytes = v_size, after_version = v_after, chars_before = null, chars_after = null
   where l.id = v_log.id;
  return pg_catalog.jsonb_build_object('ok', true, 'kind', v_log.kind, 'id', v_note.id, 'version', v_after, 'action', 'attach', 'attachments', v_att);
end
$$;
revoke all on function public.app_mcp_attach_commit(uuid, uuid, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.app_mcp_attach_commit(uuid, uuid, timestamptz, jsonb) to service_role;

-- public.app_mcp_write_tools: 20261215030000_tg_send_db 본문 그대로.
create or replace function public.app_mcp_write_tools()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_c jsonb := private.app_mcp_write_check(false);
  v_ok boolean := coalesce(v_c ->> 'status', '') = 'ok';
begin
  return pg_catalog.jsonb_build_object('allowed', v_ok,
    'tg_send', v_ok and coalesce(private.app_tg_send_ready((v_c ->> 'workspace_id')::uuid, false) = 'ok', false));
end
$$;
revoke all on function public.app_mcp_write_tools() from public, anon, service_role;
grant execute on function public.app_mcp_write_tools() to authenticated;

-- ③ 새 트리거·함수·칸·표.
drop trigger app_mcp_read_log_client_key on public.app_mcp_read_log;
drop trigger app_mcp_write_log_client_key on public.app_mcp_write_log;
drop function private.app_mcp_log_client_key();
drop function private.app_mcp_settings_sync();
drop function public.app_mcp_client_card(text);
drop index public.app_mcp_read_log_client_idx;
drop index public.app_mcp_write_log_client_idx;
alter table public.app_mcp_read_log drop constraint app_mcp_read_log_client_key_check;
alter table public.app_mcp_read_log drop column client_key;
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_client_key_check;
alter table public.app_mcp_write_log drop column client_key;
drop table public.app_mcp_clients;

-- ④ 기록 1행.
delete from supabase_migrations.schema_migrations where version = '20261217100000' and name = 'mcp_clients';
commit;
