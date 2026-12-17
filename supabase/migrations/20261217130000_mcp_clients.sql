begin;
-- PHOTOTAG-P1(설계 docs/design/photo-tags-muse.md 3절·8절 P1, 요청 #4521·#4606): AI마다 한 줄인 연결 표.
-- 사용자 결정(일상어 요약): 12/16 다른 AI 비서(Muse)도 읽기·쓰기 둘 다, Claude와 같은 보호 장치·따로 끊기. 12/17 사진 일은 '사진 전용 연결'을 따로(사진 도구 둘만),
--   일반 연결의 읽기 영역 처음 값은 모두 켬.
-- 무엇:
--   새 표 public.app_mcp_clients — (작업공간, OAuth 클라이언트 id)마다 한 줄: 짧은 이름 client_key·보일 이름·되돌아올 주소·종류(general|photo)
--     ·연결 켜기·읽기 영역 6칸·쓰기 켜기·사진 도구 켜기·이 연결만 끊은 시각. RLS 켬, 주인 읽기, 고치기는 일반 로그인만(위임 열쇠 거절 — 어느 AI 열쇠로도
--     자기 줄·다른 줄을 못 바꿈), 화면이 고치는 칸만 칸 단위 권한. 넣기·지우기 권한 없음(줄은 SQL로만). anon·PUBLIC·service_role 권한 없음.
--   옮기기(expand): 기존 설정 표 app_mcp_settings의 허용 클라이언트 줄을 'claude' 줄 하나로 복사(켜짐·영역·쓰기 스위치·끊은 시각 그대로, 되돌아올 주소는
--     적용 때 auth.oauth_clients에서 읽음 — 파일에 id·주소 없음). 옛 표·칸은 지우지 않는다(contract는 다음 단계 별도 PR).
--     화면(P2 전)은 아직 옛 설정 표를 고치므로, 옛 표 고치기를 Claude 줄로 옮겨 주는 트리거(INVOKER — 고친 사람 권한 그대로)를 둔다.
--   기록 표 app_mcp_read_log·app_mcp_write_log에 client_key 칸(옛 줄은 'claude'). 넣을 때 서버 트리거가 열쇠의 연결 줄에서 채운다(DEFINER, 읽기만).
--   문지기 다시 만들기(같은 이름·인자·DEFINER/INVOKER·search_path ''·실행권, 앞 원문 md5 확인 뒤):
--     private.app_mcp_gate·private.app_mcp_write_check·private.app_mcp_write_gate·private.app_mcp_w_area_open·public.app_mcp_attach_commit
--     — 설정 한 줄 대신 (작업공간, 열쇠 client_id) 연결 줄을 읽고(없으면 NOT_ALLOWED), 사진 전용 줄(kind photo)은 읽기·쓰기 도구 모두 NOT_ALLOWED,
--     상한(읽기 1분 20·하루 300, 쓰기 1분 10·하루 100 — 숫자 그대로)은 연결마다 따로 센다. 나머지 검사는 한 줄도 빼지 않는다.
--     첨부 도구 확인(app_mcp_attach_check)은 쓰기 문지기를 그대로 부르므로 다시 만들지 않는다.
--   public.app_mcp_write_tools 답에 kind(연결 종류)·photo(사진 도구를 보일지) 칸을 더한다(allowed·tg_send는 그대로).
--   새 public.app_mcp_client_card(클라이언트 id) — 동의 화면용(일반 로그인만, INVOKER, 주인 RLS): 우리 표에 있는 연결이면 이름·되돌아올 주소·종류.
-- 안 하는 것: 사진 도구·사진 표(P4), 화면(P2), Edge(P3·P5), Muse 줄 넣기(P6 — CC가 운영에서), 동적 클라이언트 등록, 요청 전 함수(L1) 목록 변경,
--   기존 정책·표 권한 변경, rtw 객체. 새 anon·PUBLIC 권한 없음.
-- 짝: docs/20261217130000_mcp_clients.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217130000')
     or (select count(*) from supabase_migrations.schema_migrations where (version = '20261128120000' and name = 'mcp_claude_attach')
           or (version = '20261212130000' and name = 'mcp_claude_open_all') or (version = '20261215030000' and name = 'tg_send_db')
           or (version = '20261216220000' and name = 'bargaining_mcp_read')) <> 4
     or to_regclass('public.app_mcp_clients') is not null
     or to_regclass('auth.oauth_clients') is null
     or (select format_type(a.atttypid, a.atttypmod) from pg_attribute a
          where a.attrelid = to_regclass('auth.oauth_clients') and a.attname = 'redirect_uris' and a.attnum > 0 and not a.attisdropped) is distinct from 'text'
     or (select count(*) from pg_attribute a where a.attrelid = to_regclass('public.app_mcp_settings') and not a.attisdropped
           and a.attname in ('workspace_id', 'enabled', 'allowed_client_id', 'revoked_before', 'write_enabled', 'updated_at', 'area_diary', 'area_calls',
                             'area_recordings', 'area_basket', 'area_family', 'area_telegram')) <> 12
     or exists (select 1 from pg_attribute a where a.attrelid in (to_regclass('public.app_mcp_read_log'), to_regclass('public.app_mcp_write_log'))
                  and a.attname = 'client_key' and not a.attisdropped)
     or (select count(*) from pg_proc p where p.oid = to_regprocedure('private.app_mcp_gate(text)') and p.prosecdef and p.proconfig = array['search_path=""']
           and md5(p.prosrc) = '327dc4808ce5d6f9663088791f6753c7') <> 1
     or (select count(*) from pg_proc p where p.oid = to_regprocedure('private.app_mcp_write_check(boolean)') and p.prosecdef and p.proconfig = array['search_path=""']
           and md5(p.prosrc) = '5c4ba3f9fb5800eff92d71e37c9d54b5') <> 1
     or (select count(*) from pg_proc p where p.oid = to_regprocedure('private.app_mcp_write_gate(text)') and p.prosecdef and p.proconfig = array['search_path=""']
           and md5(p.prosrc) = 'e023431fe99a8ff8be0c081e3f2413fa') <> 1
     or (select count(*) from pg_proc p where p.oid = to_regprocedure('private.app_mcp_w_area_open(text)') and p.prosecdef and p.proconfig = array['search_path=""']
           and md5(p.prosrc) = '12228c4e1a20fe0167b0ba0e2f96bda5') <> 1
     or (select count(*) from pg_proc p where p.oid = to_regprocedure('public.app_mcp_attach_commit(uuid,uuid,timestamptz,jsonb)') and p.prosecdef
           and p.proconfig = array['search_path=""'] and md5(p.prosrc) = 'd75a26e99dbf8ef2a7d1eb1f0610b873') <> 1
     or (select count(*) from pg_proc p where p.oid = to_regprocedure('public.app_mcp_write_tools()') and not p.prosecdef and p.proconfig = array['search_path=""']
           and md5(p.prosrc) = '0f7d9548e731187df5cd190a74522071') <> 1
     or to_regprocedure('public.app_mcp_client_card(text)') is not null
     or to_regprocedure('private.app_mcp_log_client_key()') is not null
     or to_regprocedure('private.app_mcp_settings_sync()') is not null
     or to_regprocedure('private.app_mcp_write_ext_tools()') is null
     or to_regprocedure('private.app_mcp_locked_areas()') is null
     or to_regprocedure('private.app_tg_send_ready(uuid,boolean)') is null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and prosecdef) then
    raise exception 'MCP_CLIENTS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 연결 표 ------------------------------------------------------------------------------------------------
create table public.app_mcp_clients (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  client_id text not null,
  client_key text not null,
  name text not null,
  redirect_uri text not null,
  kind text not null default 'general',
  enabled boolean not null default false,
  area_diary boolean not null default true,
  area_calls boolean not null default true,
  area_recordings boolean not null default true,
  area_basket boolean not null default true,
  area_family boolean not null default true,
  area_telegram boolean not null default true,
  write_on boolean not null default false,
  photo_on boolean not null default false,
  revoked_before timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, client_id),
  constraint app_mcp_clients_key_unique unique (workspace_id, client_key),
  constraint app_mcp_clients_client_check check (char_length(client_id) between 1 and 200 and client_id !~ '[[:cntrl:][:space:]]'),
  constraint app_mcp_clients_key_check check (client_key ~ '^[a-z][a-z0-9_]{0,30}$'),
  constraint app_mcp_clients_name_check check (char_length(name) between 1 and 40 and name !~ '[[:cntrl:]]' and name = btrim(name)),
  constraint app_mcp_clients_redirect_check check (char_length(redirect_uri) between 9 and 500 and redirect_uri ~ '^https://[^[:space:][:cntrl:],]+$'),
  constraint app_mcp_clients_kind_check check (kind in ('general', 'photo')),
  constraint app_mcp_clients_photo_kind_check check (kind = 'general' or not write_on)
);

alter table public.app_mcp_clients enable row level security;
revoke all on table public.app_mcp_clients from public, anon, authenticated, service_role;
grant select on table public.app_mcp_clients to authenticated;
grant update (enabled, area_diary, area_calls, area_recordings, area_basket, area_family, area_telegram, write_on, photo_on, revoked_before, updated_at)
  on table public.app_mcp_clients to authenticated;

create policy app_mcp_clients_owner_select on public.app_mcp_clients for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
-- 위임 열쇠(client_id 있음)로는 어느 줄도 못 바꾼다(Muse 열쇠로 Claude 줄을, Claude 열쇠로 Muse 줄을, 자기 줄도 — 설정 표와 같은 겹).
create policy app_mcp_clients_owner_update on public.app_mcp_clients for update to authenticated
  using (private.app_is_workspace_owner(workspace_id) and coalesce((select auth.jwt()) ->> 'client_id', '') = '')
  with check (private.app_is_workspace_owner(workspace_id) and coalesce((select auth.jwt()) ->> 'client_id', '') = '');

-- Claude 줄 복사(옛 설정 행의 허용 클라이언트마다 한 줄). 되돌아올 주소는 Auth 등록 값을 적용 때 읽는다.
insert into public.app_mcp_clients (workspace_id, client_id, client_key, name, redirect_uri, kind, enabled,
  area_diary, area_calls, area_recordings, area_basket, area_family, area_telegram, write_on, photo_on, revoked_before, created_at, updated_at)
select s.workspace_id, s.allowed_client_id, 'claude', 'Claude', o.redirect_uris, 'general', s.enabled,
       s.area_diary, s.area_calls, s.area_recordings, s.area_basket, s.area_family, s.area_telegram, s.write_enabled, false, s.revoked_before,
       now(), s.updated_at
  from public.app_mcp_settings s
  join auth.oauth_clients o on o.id::text = s.allowed_client_id
 where s.allowed_client_id is not null;

do $$
begin
  -- 허용 클라이언트가 있는 설정 행마다 Claude 줄이 정확히 하나(Auth에 그 클라이언트가 없거나 주소 모양이 다르면 멈춤 — 끊김 없이).
  if (select count(*) from public.app_mcp_clients) <> (select count(*) from public.app_mcp_settings s where s.allowed_client_id is not null)
     or exists (select 1 from public.app_mcp_settings s where s.allowed_client_id is not null
                  and not exists (select 1 from public.app_mcp_clients c
                                   where c.workspace_id = s.workspace_id and c.client_id = s.allowed_client_id and c.client_key = 'claude'
                                     and c.enabled is not distinct from s.enabled and c.write_on is not distinct from s.write_enabled
                                     and c.revoked_before is not distinct from s.revoked_before and c.area_family is not distinct from s.area_family)) then
    raise exception 'MCP_CLIENTS_COPY_DIFFERS; stop';
  end if;
end
$$;

-- 옛 설정 표를 고치면(P2 전 화면·SQL) 그 허용 클라이언트 줄로 옮긴다. [모든 연결 끊기](끊은 시각이 앞으로 감)는 그 작업공간 모든 줄에.
-- INVOKER: 고친 사람 권한(주인·일반 로그인만 통과하는 정책)·칸 단위 권한 그대로. 다른 작업공간 줄은 닿지 않는다.
create function private.app_mcp_settings_sync()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.app_mcp_clients c
     set enabled = new.enabled, area_diary = new.area_diary, area_calls = new.area_calls, area_recordings = new.area_recordings,
         area_basket = new.area_basket, area_family = new.area_family, area_telegram = new.area_telegram,
         write_on = new.write_enabled, updated_at = pg_catalog.now()
   where c.workspace_id = new.workspace_id and c.client_id = new.allowed_client_id and c.kind = 'general'
     and (c.enabled, c.area_diary, c.area_calls, c.area_recordings, c.area_basket, c.area_family, c.area_telegram, c.write_on)
         is distinct from (new.enabled, new.area_diary, new.area_calls, new.area_recordings, new.area_basket, new.area_family, new.area_telegram, new.write_enabled);
  if new.revoked_before is not null and new.revoked_before is distinct from old.revoked_before then
    update public.app_mcp_clients c
       set revoked_before = new.revoked_before, updated_at = pg_catalog.now()
     where c.workspace_id = new.workspace_id and (c.revoked_before is null or c.revoked_before < new.revoked_before);
  end if;
  return new;
end
$$;
revoke all on function private.app_mcp_settings_sync() from public, anon, authenticated, service_role;

create trigger app_mcp_settings_sync after update on public.app_mcp_settings
  for each row execute function private.app_mcp_settings_sync();

-- 기록 표: 연결 이름 칸(옛 줄은 Claude뿐이라 'claude') -----------------------------------------------------
alter table public.app_mcp_read_log add column client_key text not null default 'claude';
alter table public.app_mcp_read_log alter column client_key drop default;
alter table public.app_mcp_read_log add constraint app_mcp_read_log_client_key_check check (client_key ~ '^[a-z][a-z0-9_]{0,30}$');
create index app_mcp_read_log_client_idx on public.app_mcp_read_log(workspace_id, client_key, called_at desc);
alter table public.app_mcp_write_log add column client_key text not null default 'claude';
alter table public.app_mcp_write_log alter column client_key drop default;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_client_key_check check (client_key ~ '^[a-z][a-z0-9_]{0,30}$');
create index app_mcp_write_log_client_idx on public.app_mcp_write_log(workspace_id, client_key, called_at desc);

-- 기록 1행을 넣을 때 연결 이름을 서버가 채운다: 그 작업공간의 주인 + 열쇠 client_id의 연결 줄(없으면 거절). 넣는 쪽 값은 믿지 않는다.
create function private.app_mcp_log_client_key()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  select c.client_key into v_key
    from public.app_mcp_clients c
   where c.workspace_id = new.workspace_id
     and c.client_id = coalesce((select auth.jwt()) ->> 'client_id', '')
     and private.app_is_workspace_owner(c.workspace_id);
  if v_key is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  new.client_key := v_key;
  return new;
end
$$;
revoke all on function private.app_mcp_log_client_key() from public, anon, authenticated, service_role;

create trigger app_mcp_read_log_client_key before insert on public.app_mcp_read_log
  for each row execute function private.app_mcp_log_client_key();
create trigger app_mcp_write_log_client_key before insert on public.app_mcp_write_log
  for each row execute function private.app_mcp_log_client_key();

-- 읽기 문지기 교체. 교섭 건 판(20261216220000) 검사 한 줄도 빼지 않고, 설정 한 줄 → 연결 줄, 사진 전용 줄 거절, 상한 연결마다만 바꾼다.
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
  v_revoked timestamptz;
  v_started timestamptz;
  v_area text;
  v_area_on boolean;
  v_c public.app_mcp_clients%rowtype;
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
  -- 1(이어서). 그 작업공간에 이 열쇠의 연결 줄이 있는지(없으면 등록하지 않은 연결). 줄을 잠가 같은 연결의 동시 호출을 한 줄로 세운다(상한 셈이 겹치지 않게).
  --   사진 전용 연결(kind photo)은 읽기 도구를 못 쓴다.
  select c.* into v_c
    from public.app_mcp_clients c
   where c.workspace_id = v_ws and c.client_id = v_client
     for update;
  if v_c.workspace_id is null or v_c.kind <> 'general' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_enabled := v_c.enabled;
  v_revoked := v_c.revoked_before;
  -- 3. 스위치.
  if v_enabled is not true then
    raise exception using errcode = 'PT403', message = 'DISCONNECTED';
  end if;
  -- 4. [이 연결 끊기]·[모든 연결 끊기]: 열쇠의 로그인 세션이 그 시각 뒤에 만들어졌어야 한다.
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
  -- 4-1. 영역 도구: 영역 스위치(연결 줄)·운영자 기능·앱 잠금.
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
      when 'diary' then v_c.area_diary when 'calls' then v_c.area_calls when 'recordings' then v_c.area_recordings
      when 'basket' then v_c.area_basket when 'family' then v_c.area_family when 'telegram' then v_c.area_telegram end;
    if v_area_on is not true or v_area = any (private.app_mcp_locked_areas()) then
      raise exception using errcode = 'PT403', message = 'AREA_OFF';
    end if;
  end if;
  -- 4-2. 교섭 건 도구: 운영자 기능 bargaining을 켠 작업공간만.
  if p_tool in ('web2_bargaining_cases', 'web2_bargaining_case_get') and not private.app_workspace_has_feature(v_ws, 'bargaining') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  -- 5. 상한(이 연결만 센다): 최근 1분 20번 미만, 오늘(KST) 300번 미만(통과한 호출만).
  if (select pg_catalog.count(*) from public.app_mcp_read_log l
       where l.workspace_id = v_ws and l.client_key = v_c.client_key and l.status = 'ok' and l.called_at > pg_catalog.now() - interval '1 minute') >= 20
     or (select pg_catalog.count(*) from public.app_mcp_read_log l
       where l.workspace_id = v_ws and l.client_key = v_c.client_key and l.status = 'ok' and l.called_at >= v_day_start) >= 300 then
    raise exception using errcode = 'PT429', message = 'RATE_LIMITED';
  end if;
  -- 6. 기록 1행(연결 이름은 기록 표 트리거가 채움. 실패하면 읽기도 실패).
  insert into public.app_mcp_read_log(workspace_id, tool, status) values (v_ws, p_tool, 'ok');
  return v_ws;
end
$$;
revoke all on function private.app_mcp_gate(text) from public, anon, service_role;
grant execute on function private.app_mcp_gate(text) to authenticated;

-- 쓰기 허용 판정 교체(문지기·목록이 같이 씀). 'ok' 또는 거절 코드와 작업공간·연결 이름, 줄을 찾았으면 연결 종류(kind)·사진 도구(photo)도.
--   검사 순서·거절 코드는 1판 그대로(줄·운영자 기능 → 스위치 → 끊기 → 쓰기 스위치). 사진 전용 줄은 쓰기 NOT_ALLOWED.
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
  v_c public.app_mcp_clients%rowtype;
  v_info jsonb;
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
    select c.* into v_c from public.app_mcp_clients c where c.workspace_id = v_ws and c.client_id = v_client for update;
  else
    select c.* into v_c from public.app_mcp_clients c where c.workspace_id = v_ws and c.client_id = v_client;
  end if;
  -- 등록한 연결 줄이 있어야 한다.
  if v_c.workspace_id is null then
    return pg_catalog.jsonb_build_object('status', 'NOT_ALLOWED');
  end if;
  v_info := pg_catalog.jsonb_build_object('kind', v_c.kind, 'photo', v_c.kind = 'photo' or v_c.photo_on);
  -- 일반 연결만·운영자 기능(SQL로만 넣는 허용 표).
  if v_c.kind <> 'general' or not private.app_workspace_has_feature(v_ws, 'mcp_write') then
    return v_info || pg_catalog.jsonb_build_object('status', 'NOT_ALLOWED');
  end if;
  -- 3. 연결 스위치. 4. [이 연결 끊기]·[모든 연결 끊기].
  if v_c.enabled is not true then
    return v_info || pg_catalog.jsonb_build_object('status', 'DISCONNECTED');
  end if;
  if v_c.revoked_before is not null then
    if v_session !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return v_info || pg_catalog.jsonb_build_object('status', 'DISCONNECTED');
    end if;
    select se.created_at into v_started from auth.sessions se where se.id = v_session::uuid and se.user_id = v_uid;
    if v_started is null or v_started <= v_c.revoked_before then
      return v_info || pg_catalog.jsonb_build_object('status', 'DISCONNECTED');
    end if;
  end if;
  -- 쓰기 스위치(화면, 기본 꺼짐).
  if v_c.write_on is not true then
    return v_info || pg_catalog.jsonb_build_object('status', 'WRITE_OFF');
  end if;
  return v_info || pg_catalog.jsonb_build_object('status', 'ok', 'workspace_id', v_ws, 'client_key', v_c.client_key);
end
$$;
revoke all on function private.app_mcp_write_check(boolean) from public, anon, service_role;
grant execute on function private.app_mcp_write_check(boolean) to authenticated;

-- 쓰기 문지기 교체: 도구 이름 목록·판정 그대로, 상한(1분 10번·하루 100번)만 이 연결 기록으로 센다.
create or replace function private.app_mcp_write_gate(p_tool text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c jsonb;
  v_ws uuid;
  v_key text;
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
  v_key := v_c ->> 'client_key';
  if (select pg_catalog.count(*) from public.app_mcp_write_log l
       where l.workspace_id = v_ws and l.client_key = v_key and l.called_at > pg_catalog.now() - interval '1 minute') >= 10
     or (select pg_catalog.count(*) from public.app_mcp_write_log l
       where l.workspace_id = v_ws and l.client_key = v_key and l.called_at >= v_day_start) >= 100 then
    raise exception using errcode = 'PT429', message = 'RATE_LIMITED';
  end if;
  return v_ws;
end
$$;
revoke all on function private.app_mcp_write_gate(text) from public, anon, service_role;
grant execute on function private.app_mcp_write_gate(text) to authenticated;

-- 통화·가족 쓰기 영역이 열려 있나(참/거짓만): 부른 사람이 owner인 작업공간 하나 + 운영자 기능(calls·family)
-- + 이 열쇠 연결 줄(일반 연결)의 영역 스위치 + 앱 잠금(통화). 같은 이름·서명·DEFINER(읽기만), 설정 행 대신 연결 줄만 바꿈.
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
         join public.app_mcp_clients c on c.workspace_id = m.workspace_id
        where m.user_id = (select auth.uid()) and m.role = 'owner'
          and c.client_id = coalesce((select auth.jwt()) ->> 'client_id', '') and c.kind = 'general'
          and private.app_workspace_has_feature(m.workspace_id, p_area)
          and (case p_area when 'calls' then c.area_calls when 'family' then c.area_family end) is true)
     and not (p_area = any (private.app_mcp_locked_areas()))
$$;
revoke all on function private.app_mcp_w_area_open(text) from public, anon, service_role;
grant execute on function private.app_mcp_w_area_open(text) to authenticated;

-- 첨부 저장 교체(서버 키 전용). 확인 때 남긴 기록 행의 연결 줄(작업공간 + 연결 이름)이 아직 켜짐·안 끊김·쓰기 켬·일반 연결인지 본다. 나머지 그대로.
create or replace function public.app_mcp_attach_commit(p_log_id uuid, p_user_id uuid, p_base timestamptz, p_file jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_log public.app_mcp_write_log%rowtype;
  v_c public.app_mcp_clients%rowtype;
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
  -- 확인 때의 연결 줄(같은 작업공간·같은 연결 이름). 서버 키 호출이라 열쇠 client_id가 없어 기록 행의 연결 이름으로 찾는다.
  select c.* into v_c from public.app_mcp_clients c
   where c.workspace_id = v_log.workspace_id and c.client_key = v_log.client_key
     for update;
  if v_c.workspace_id is null or v_c.kind <> 'general' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  if v_c.enabled is not true
     or (v_c.revoked_before is not null and v_c.revoked_before >= v_log.called_at) then
    raise exception using errcode = 'PT403', message = 'DISCONNECTED';
  end if;
  if v_c.write_on is not true then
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

-- 도구 목록 답: 쓰기 도구를 보여 줄지·텔레그램 보내기를 보여 줄지(그대로) + 연결 종류(kind: general|photo, 등록 안 된 연결은 null)
-- + 사진 도구를 보여 줄지(photo: 사진 전용 연결이거나 일반 연결의 사진 도구 스위치). 예외·기록 없음. 믿는 곳은 문지기다.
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
    'tg_send', v_ok and coalesce(private.app_tg_send_ready((v_c ->> 'workspace_id')::uuid, false) = 'ok', false),
    'kind', v_c ->> 'kind',
    'photo', coalesce((v_c ->> 'photo')::boolean, false));
end
$$;
revoke all on function public.app_mcp_write_tools() from public, anon, service_role;
grant execute on function public.app_mcp_write_tools() to authenticated;

-- 동의 화면용 연결 확인(일반 로그인만 — 위임 열쇠 거절). 내 작업공간 표에 그 클라이언트 줄이 있으면 이름·되돌아올 주소·종류, 없으면 null.
--   INVOKER: 주인 읽기 정책이 그대로 걸린다(남의 작업공간 줄은 안 보임). 클라이언트 id만 받는다.
create function public.app_mcp_client_card(p_client_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_c public.app_mcp_clients%rowtype;
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  if p_client_id is null or pg_catalog.char_length(p_client_id) not between 1 and 200 or p_client_id ~ '[[:cntrl:][:space:]]' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select c.* into v_c from public.app_mcp_clients c
   where c.client_id = p_client_id and private.app_is_workspace_owner(c.workspace_id)
   limit 1;
  if v_c.workspace_id is null then
    return null;
  end if;
  return pg_catalog.jsonb_build_object('name', v_c.name, 'redirect_uri', v_c.redirect_uri, 'kind', v_c.kind);
end
$$;
revoke all on function public.app_mcp_client_card(text) from public, anon, service_role;
grant execute on function public.app_mcp_client_card(text) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261217130000', 'mcp_clients', array['PHOTOTAG-P1 AI connection table: new public.app_mcp_clients (one row per workspace and OAuth client: client_key, name, redirect_uri, kind general|photo, enabled, 6 read area switches, write_on, photo_on, revoked_before; RLS on, owner select, owner update only without a delegated client_id token, column update for the screen switches only, no insert/delete grants, no anon/PUBLIC/service_role); the existing app_mcp_settings allowed client rows copied as claude rows (redirect uri read at apply time from auth.oauth_clients, no id in the file) and an invoker after-update trigger on app_mcp_settings that carries screen switches to that row until the screen moves; client_key column on app_mcp_read_log and app_mcp_write_log (old rows claude) filled by a definer before-insert trigger from the caller connection row; private.app_mcp_gate, private.app_mcp_write_check, private.app_mcp_write_gate, private.app_mcp_w_area_open and public.app_mcp_attach_commit replaced with the same name, signature, security, empty search_path and grants after a source md5 check, reading the caller connection row (missing row NOT_ALLOWED, photo rows refused for read and write tools) and counting limits per connection; public.app_mcp_write_tools answer gains kind and photo; new invoker public.app_mcp_client_card(text) for the consent screen (normal login only); no pre-request list, policy or existing grant change']);
commit;
