begin;
-- MCX 열기(요청 #4189, 사용자 결정 2026-12-12 09:35 "모든 곳 / 다 열어 / Ai에 보내지 않기로 뺀 적 없음 다 보내 / 통화·녹음·텔레그램 원문도 다 보내",
--   09:47 "기본적으로 원장을 업무 할 때 잘 참고하도록 하세요"): Claude 연결 읽기·쓰기에서 막아 두었던 곳을 연다. 설계 docs/design/mcp-claude-write.md 13절.
-- 무엇:
--  읽기 ① 노트 찾기·정리함 찾기·정리함 한 건이 'AI 재료에서 뺀' 표시(ai_export_allowed=false — 가족 노트·웹에서 가져온 글·AI 초안)로 빼던 조건을 없앤다.
--       ② 원장 한 건(ledger_get)이 S2·관심 범위 기록도, 요지 전체·메모·결정 이유·상대측·이행 상태·출처 전부·대체 관계·판(version)까지 돌려준다.
--       ③ 원장 검색에 종류(p_kind)·지난 기록 포함(p_include_inactive)을 받는 판을 더한다(같은 이름, p_kind 필수 판. 옛 판은 그대로 둠).
--       ④ 가족 방 영역 스위치 기본값을 켜짐으로(새 설정 행만. 이미 있는 행 값은 바꾸지 않는다).
--  쓰기 ⑤ 노트·업데이트·첨부 쓰기에서 가족 노트·AI 제외 노트를 막던 조건을 없앤다(잠근 폴더·앱 잠금은 그대로).
--       ⑥ 새 쓰기 도구 4개(묶음 갈래 private.app_mcp_write_ext — 설계 12.6 구조): 원장 더하기(web2_ledger_add)·원장 대체(web2_ledger_supersede —
--          옛 기록은 지우지 않고 '대체됨'으로 표시만)·통화 사람 칸 고치기(web2_call_edit — 기존 public.app_call_edit 길, AI·전사 원문 칸은 그대로)·
--          가족 줄 상태(web2_family_line_set). 고치기 전 읽기(web2_record_get)에 원장·통화·가족 줄 종류를 더한다.
--       ⑦ 새 종류 되돌리기 public.app_mcp_write_undo_ext(화면 전용 — 위임 열쇠 거절). 원장은 지우지 않고 '거둠(retired)'·'대체 풀기'로만.
-- 그대로: 위임 열쇠만·주인만(문지기·RLS)·쓰기 스위치·허용 표 mcp_write·운영자 기능(calls·family) 서버 확인·1분 10번·하루 100번·한 번에 한 건·판 확인·
--   휴지통만(완전 삭제 없음)·호출 기록(내용 없음)·되돌리기 자료 30일·잠근 폴더·앱 잠금·서버 AI 자동 원장 기록(ledger_auto). 텔레그램 가림·텔레그램 쓰기는 바꾸지 않는다.
-- 안 하는 것: 표·정책·권한 넓히기 없음(새 함수 실행권은 authenticated만, DEFINER는 영역 확인 도우미 하나 — search_path 고정·참/거짓만), 기존 표 줄 바꾸기 없음,
--   수집 원문 칸(app_feed_items·app_call_personal·텔레그램 보관·녹음 글) 쓰기 없음, rtw_* 없음.
-- 안전: 바꾸는 함수 원문 해시가 저장소 원문과 다르면 멈춘다(그사이 다른 손이 고쳤으면 덮지 않음).
-- 짝: docs/20261212130000_mcp_claude_open_all.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212130000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210180000' and name = 'mcp_record_get_attachments') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_write(text,jsonb)') and not prosecdef and md5(prosrc) = '4be521f3f734767ad2f92491f42029ba') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_gate(text)') and prosecdef and md5(prosrc) = '90e5f73d73300b9d7fb80056625bc764') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_w_note_blocked(jsonb,boolean,jsonb)') and not prosecdef and md5(prosrc) = '4cd914063d50d8d0babc9961b046684a') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_notes_search(text,text,integer)') and not prosecdef and md5(prosrc) = '35e80026a42656246718892a623ee2c0') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_basket_search(text,date,date,integer)') and not prosecdef and md5(prosrc) = 'e1a7a702d45ae798c25a0eb894943837') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_basket_get(text,integer)') and not prosecdef and md5(prosrc) = '421c1cb311ff01230895616a275baa6c') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_ledger_get(text)') and not prosecdef and md5(prosrc) = '65403c4b6bd881ce299a511da1a39412') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_ledger_search(text,text,text,date,date,integer)') and not prosecdef and md5(prosrc) = 'c3e5af296ae33dbecfdc767987145cdd') <> 1
     or to_regprocedure('public.app_mcp_ledger_search(text,text,text,text,date,date,boolean,integer)') is not null
     or to_regprocedure('private.app_mcp_write_ext(text,jsonb)') is not null
     or to_regprocedure('public.app_mcp_write_undo_ext(uuid)') is not null
     or to_regprocedure('public.app_call_edit(uuid,jsonb)') is null
     or to_regprocedure('public.app_ledger_search(text,text[],uuid,uuid,date,date,text,text,boolean,integer)') is null
     or to_regprocedure('private.app_mcp_locked_areas()') is null
     or to_regprocedure('private.app_mcp_page(text,integer)') is null
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_call_edits') and attname in ('vals', 'updated_at', 'workspace_id') and not attisdropped) <> 3
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_family_notes') and attname in ('status', 'decided_at', 'updated_at', 'workspace_id') and not attisdropped) <> 4
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_mcp_settings') and attname in ('area_family', 'area_calls') and not attisdropped) <> 2
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_mcp_write_log')
           and conname in ('app_mcp_write_log_tool_check', 'app_mcp_write_log_kind_check', 'app_mcp_write_log_action_check')) <> 3
     or to_regclass('public.app_ledger_records') is null or to_regclass('public.app_ledger_links') is null or to_regclass('public.app_ledger_id_counters') is null then
    raise exception 'MCP_CLAUDE_OPEN_ALL_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- 기록 표 검사: 새 도구 4개·새 종류 3개(원장·통화·가족 줄)·새 동작 하나(대체) ---------------------------------------------------
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_tool_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_tool_check check (tool in ('web2_record_get', 'web2_note_create', 'web2_note_edit', 'web2_update_create', 'web2_update_edit',
    'web2_trash', 'web2_work_line_add', 'web2_org_record_add', 'web2_org_record_edit', 'web2_business_record_add', 'web2_business_record_edit',
    'web2_attach_file', 'web2_attach_drive_file',
    'web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_kind_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_kind_check check (kind in ('note', 'update', 'work', 'org_record', 'business_record',
    'ledger', 'call', 'family_line'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_action_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_action_check check (action in ('read', 'create', 'edit', 'trash', 'append', 'attach', 'supersede'));

-- 읽기 영역: 가족 방 기본 켜짐(새 설정 행만 — 이미 있는 행 값은 사용자 값이라 그대로) ----------------------------------------------
alter table public.app_mcp_settings alter column area_family set default true;

-- 노트·업데이트·첨부 쓰기에서 빠지는 것: 잠근 폴더(하위)·이름만 적힌 옛 잠근 폴더만. 가족 노트·AI 제외 표시로는 빼지 않는다(같은 서명, p_ai는 받기만).
create or replace function private.app_mcp_w_note_blocked(p_meta jsonb, p_ai boolean, p_locks jsonb)
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select (coalesce(p_meta ->> 'folder_id', '') <> '' and coalesce(p_locks -> 'covered', '[]'::jsonb) ? (p_meta ->> 'folder_id'))
      or (coalesce(p_meta ->> 'folder_id', '') = '' and pg_catalog.btrim(coalesce(p_meta ->> 'folder', '')) <> ''
          and coalesce(p_locks -> 'top_names', '[]'::jsonb) ? pg_catalog.btrim(p_meta ->> 'folder'))
$$;
revoke all on function private.app_mcp_w_note_blocked(jsonb, boolean, jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_note_blocked(jsonb, boolean, jsonb) to authenticated;

-- 묶음 도구 이름(고정 목록, 설계 12.6). 문지기·묶음 갈래가 같이 쓴다. 다음 묶음은 이 함수와 app_mcp_write_ext만 다시 만든다.
create function private.app_mcp_write_ext_tools()
returns text[]
language sql
immutable
security invoker
set search_path = ''
as $$
  select array['web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set']::text[]
$$;
revoke all on function private.app_mcp_write_ext_tools() from public, anon, service_role;
grant execute on function private.app_mcp_write_ext_tools() to authenticated;

-- 쓰기 문지기: 1판·③ 목록 + 묶음 목록. 판정·상한은 그대로.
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

-- 도우미 -------------------------------------------------------------------------------------------

-- 입력 묶음: 객체·60000바이트 이하·정해진 칸만.
create function private.app_mcp_w_keys(p_args jsonb, p_allowed text[])
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
begin
  if p_args is null or pg_catalog.jsonb_typeof(p_args) <> 'object' or pg_catalog.octet_length(p_args::text) > 60000
     or exists (select 1 from pg_catalog.jsonb_object_keys(p_args) k where k <> all (p_allowed)) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  return true;
end
$$;
revoke all on function private.app_mcp_w_keys(jsonb, text[]) from public, anon, service_role;
grant execute on function private.app_mcp_w_keys(jsonb, text[]) to authenticated;

-- 고르는 칸: 정해진 값 중 하나(없으면 null).
create function private.app_mcp_w_pick(p_args jsonb, p_key text, p_allowed text[])
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  v text := private.app_mcp_w_text(p_args, p_key, 40, false);
begin
  if v is not null and v <> all (p_allowed) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  return v;
end
$$;
revoke all on function private.app_mcp_w_pick(jsonb, text, text[]) from public, anon, service_role;
grant execute on function private.app_mcp_w_pick(jsonb, text, text[]) to authenticated;

-- 통화·가족 쓰기 영역이 열려 있나(참/거짓만): 부른 사람이 owner인 작업공간 하나 + 운영자 기능(calls·family, SQL로만 넣는 허용 표)
-- + Claude 연결 영역 스위치 + 앱 잠금(통화). 허용 표·잠금 표는 API 역할에 닫혀 있어 DEFINER로 읽는다(읽기만).
create function private.app_mcp_w_area_open(p_area text)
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

-- 원장 기록 한 건을 Claude에 보이는 모양으로(쓰기 묶음의 고치기 전 읽기·읽기 도구 ledger_get이 같이 씀). 글 칸은 모두, 판(version) 포함.
create function private.app_mcp_w_ledger_shape(p_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'type', 'ledger', 'id', r.id, 'ledger_id', r.ledger_id, 'kind', r.kind, 'scope', r.scope,
    'date', r.date_start, 'end_date', r.date_end, 'date_precision', r.date_precision, 'date_note', nullif(r.date_note, ''),
    'title', r.title, 'validity', r.validity, 'sensitivity', r.sensitivity, 'importance', r.importance,
    'confidence', r.confidence, 'verification', r.verification,
    'summary', r.summary, 'note', nullif(r.note, ''),
    'event_status', r.event_status, 'decision_type', r.decision_type, 'decision_reason', r.decision_reason, 'evidence_type', r.evidence_type,
    'counterparty', r.counterparty, 'commitment_status', r.commitment_status, 'follow_up_on', r.follow_up_on,
    'superseded_by', (select x.ledger_id from public.app_ledger_records x where x.id = r.superseded_by), 'supersede_reason', r.supersede_reason,
    'replaces', coalesce((select pg_catalog.jsonb_agg(x.ledger_id order by x.ledger_id) from public.app_ledger_records x
                           where x.superseded_by = r.id and x.workspace_id = r.workspace_id), '[]'::jsonb),
    'version', r.updated_at, 'created_at', r.created_at,
    'topic', (select t.name from public.app_ledger_topics t where t.id = r.topic_id),
    'organizations', coalesce((select pg_catalog.jsonb_agg(distinct o.name)
                                 from public.app_ledger_links l join public.app_ledger_organizations o on o.id = l.target_organization_id
                                where l.record_id = r.id), '[]'::jsonb),
    'projects', coalesce((select pg_catalog.jsonb_agg(distinct s.name)
                            from public.app_ledger_links l join public.app_spaces s on s.id = l.target_project_id
                           where l.record_id = r.id), '[]'::jsonb),
    'sources', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                            'ledger_id', s.ledger_id, 'title', s.title, 'doc_type', s.doc_type, 'date', s.source_date,
                            'sensitivity', s.sensitivity, 'status', s.status, 'location', nullif(s.location, ''), 'locator', nullif(rs.locator, ''))
                            order by s.source_date desc nulls last, s.ledger_id)
                           from public.app_ledger_record_sources rs join public.app_ledger_sources s on s.id = rs.source_id
                          where rs.record_id = r.id), '[]'::jsonb),
    'links', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                          'ledger_id', x.ledger_id, 'title', x.title, 'relation', l.relation,
                          'direction', case when l.record_id = r.id then 'to' else 'from' end)
                          order by x.ledger_id)
                         from public.app_ledger_links l
                         join public.app_ledger_records x on x.id = case when l.record_id = r.id then l.target_record_id else l.record_id end
                        where (l.record_id = r.id and l.target_record_id is not null) or l.target_record_id = r.id), '[]'::jsonb))
    from public.app_ledger_records r
   where r.id = p_id
$$;
revoke all on function private.app_mcp_w_ledger_shape(uuid) from public, anon, service_role;
grant execute on function private.app_mcp_w_ledger_shape(uuid) to authenticated;

-- 이름·ID로 원장 주제·원장 조직 하나 고르기(없으면 NOT_FOUND, 둘 이상이면 AMBIGUOUS). 조직은 담당조직 이름으로 이어진 원장 조직도 받는다.
create function private.app_mcp_w_ledger_pick(p_ws uuid, p_what text, p_name text)
returns uuid
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_n integer;
  v_id uuid;
begin
  if p_name is null then
    return null;
  end if;
  if p_what = 'topic' then
    select pg_catalog.count(*)::integer, (pg_catalog.array_agg(t.id))[1] into v_n, v_id
      from public.app_ledger_topics t
     where t.workspace_id = p_ws and (pg_catalog.upper(t.ledger_id) = pg_catalog.upper(p_name) or pg_catalog.lower(t.name) = pg_catalog.lower(p_name)
            or exists (select 1 from pg_catalog.unnest(t.aliases) x where pg_catalog.lower(x) = pg_catalog.lower(p_name)));
  elsif p_what = 'organization' then
    select pg_catalog.count(*)::integer, (pg_catalog.array_agg(o.id))[1] into v_n, v_id
      from public.app_ledger_organizations o
     where o.workspace_id = p_ws and (pg_catalog.upper(o.ledger_id) = pg_catalog.upper(p_name) or pg_catalog.lower(o.name) = pg_catalog.lower(p_name)
            or exists (select 1 from pg_catalog.unnest(o.aliases) x where pg_catalog.lower(x) = pg_catalog.lower(p_name))
            or exists (select 1 from public.app_suborganizations so where so.id = o.suborganization_id and so.workspace_id = p_ws
                         and so.deleted_at is null and pg_catalog.lower(so.name) = pg_catalog.lower(p_name)));
  else
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  if v_n = 0 then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_n > 1 then
    raise exception using errcode = '22023', message = 'AMBIGUOUS';
  end if;
  return v_id;
end
$$;
revoke all on function private.app_mcp_w_ledger_pick(uuid, text, text) from public, anon, service_role;
grant execute on function private.app_mcp_w_ledger_pick(uuid, text, text) to authenticated;

-- 원장 칸 읽기(더하기·대체 공통). 종류에 맞지 않는 칸은 거절(원장 표 검사와 같은 규칙을 먼저 일상어 코드로).
create function private.app_mcp_w_ledger_fields(p_args jsonb, p_kind text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_party text := private.app_mcp_w_text(p_args, 'counterparty', 200, false);
  v_cstatus text := private.app_mcp_w_pick(p_args, 'commitment_status', array['waiting', 'fulfilled', 'broken', 'cancelled']);
  v_follow date := case when p_args ? 'follow_up_on' then private.app_mcp_w_day(pg_catalog.jsonb_build_object('day', p_args -> 'follow_up_on')) end;
  v_estatus text := private.app_mcp_w_pick(p_args, 'event_status', array['tracking', 'watching', 'closed', 'on_hold']);
  v_dtype text := private.app_mcp_w_pick(p_args, 'decision_type', array['adopted', 'rejected', 'on_hold', 'changed']);
  v_dreason text := private.app_mcp_w_text(p_args, 'decision_reason', 2000, true);
  v_etype text := private.app_mcp_w_pick(p_args, 'evidence_type', array['law', 'statistics', 'budget', 'agreement', 'precedent', 'gov_position',
    'counterpart_statement', 'field_fact', 'argument', 'other']);
begin
  if (p_kind <> 'commitment' and (v_party is not null or v_cstatus is not null or v_follow is not null))
     or (p_kind <> 'event' and v_estatus is not null)
     or (p_kind <> 'decision' and (v_dtype is not null or v_dreason is not null))
     or (p_kind <> 'evidence' and v_etype is not null) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  return pg_catalog.jsonb_build_object(
    'title', private.app_mcp_w_text(p_args, 'title', 300, false),
    'summary', private.app_mcp_w_text(p_args, 'summary', 4000, true),
    'day', private.app_mcp_w_day(p_args),
    'scope', private.app_mcp_w_pick(p_args, 'scope', array['work', 'interest']),
    'importance', private.app_mcp_w_pick(p_args, 'importance', array['very_high', 'high', 'normal', 'low']),
    'sensitivity', private.app_mcp_w_pick(p_args, 'sensitivity', array['S0', 'S1', 'S2']),
    'topic', private.app_mcp_w_text(p_args, 'topic', 80, false),
    'organization', private.app_mcp_w_text(p_args, 'organization', 120, false),
    'counterparty', v_party, 'commitment_status', v_cstatus, 'follow_up_on', v_follow, 'event_status', v_estatus,
    'decision_type', v_dtype, 'decision_reason', v_dreason, 'evidence_type', v_etype,
    'note', private.app_mcp_w_text(p_args, 'note', 4000, true));
end
$$;
revoke all on function private.app_mcp_w_ledger_fields(jsonb, text) from public, anon, service_role;
grant execute on function private.app_mcp_w_ledger_fields(jsonb, text) to authenticated;

-- 도구 함수(설계 12.6: 도구마다 하나, INVOKER — 원장·통화·가족 표의 owner 정책·운영자 기능 정책이 그대로 걸린다. 첫 일은 문지기) ------------------

-- web2_ledger_add: 원장에 새 기록 한 건(사용자가 대화에서 말한 약속·결정·근거·사건·변화). 원장 ID는 DB가 붙인다.
create function private.app_mcp_w_ledger_add(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_kind text;
  v_f jsonb;
  v_topic uuid;
  v_org uuid;
  v_day date;
  v_id uuid;
  v_lid text;
  v_after timestamptz;
begin
  perform private.app_mcp_w_keys(p_args, array['kind', 'title', 'summary', 'day', 'scope', 'importance', 'sensitivity', 'topic', 'organization',
    'counterparty', 'commitment_status', 'follow_up_on', 'event_status', 'decision_type', 'decision_reason', 'evidence_type', 'note']);
  v_ws := private.app_mcp_write_gate('web2_ledger_add');
  v_kind := private.app_mcp_w_pick(p_args, 'kind', array['event', 'change', 'decision', 'evidence', 'commitment']);
  if v_kind is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_f := private.app_mcp_w_ledger_fields(p_args, v_kind);
  if v_f ->> 'title' is null or (v_kind = 'commitment' and v_f ->> 'counterparty' is null) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  if not exists (select 1 from public.app_ledger_id_counters c where c.workspace_id = v_ws and c.scope = v_kind) then
    raise exception using errcode = 'P0002', message = 'LEDGER_NOT_READY';
  end if;
  v_topic := private.app_mcp_w_ledger_pick(v_ws, 'topic', v_f ->> 'topic');
  v_org := private.app_mcp_w_ledger_pick(v_ws, 'organization', v_f ->> 'organization');
  v_day := (v_f ->> 'day')::date;
  insert into public.app_ledger_records(workspace_id, kind, title, summary, scope, topic_id, sensitivity, importance, validity,
    date_start, date_precision, event_status, decision_type, decision_reason, evidence_type, counterparty, commitment_status, follow_up_on, note)
  values (v_ws, v_kind, v_f ->> 'title', coalesce(v_f ->> 'summary', ''), coalesce(v_f ->> 'scope', 'work'), v_topic,
    coalesce(v_f ->> 'sensitivity', 'S1'), coalesce(v_f ->> 'importance', 'normal'), 'current',
    v_day, case when v_day is null then 'unknown' else 'day' end,
    case when v_kind = 'event' then coalesce(v_f ->> 'event_status', 'tracking') end,
    v_f ->> 'decision_type', v_f ->> 'decision_reason', v_f ->> 'evidence_type',
    v_f ->> 'counterparty', case when v_kind = 'commitment' then coalesce(v_f ->> 'commitment_status', 'waiting') end,
    (v_f ->> 'follow_up_on')::date, coalesce(v_f ->> 'note', ''))
  returning id, ledger_id, updated_at into v_id, v_lid, v_after;
  if v_org is not null then
    insert into public.app_ledger_links(workspace_id, record_id, target_organization_id, relation) values (v_ws, v_id, v_org, 'direct');
  end if;
  perform private.app_mcp_write_note(v_ws, 'web2_ledger_add', 'ledger', v_id, v_day, 'create', null, 0,
    pg_catalog.char_length(v_f ->> 'title') + pg_catalog.char_length(coalesce(v_f ->> 'summary', '')), v_after);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'ledger', 'id', v_id, 'ledger_id', v_lid,
    'version', v_after, 'action', 'create'));
end
$$;
revoke all on function private.app_mcp_w_ledger_add(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_ledger_add(jsonb) to authenticated;

-- web2_ledger_supersede: 원장 기록을 고칠 때. 옛 기록은 지우지 않고 '대체됨'(superseded_by·이유)으로 표시하고, 고친 내용으로 새 기록을 더한다.
-- 새 기록은 옛 기록 칸을 이어받고 준 칸만 바꾼다(종류는 같음). 조직·사업·회의 연결도 이어받는다. 읽은 판(base_version) 필수.
create function private.app_mcp_w_ledger_supersede(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_lid text;
  v_base timestamptz;
  v_reason text;
  v_old public.app_ledger_records%rowtype;
  v_f jsonb;
  v_day date;
  v_new uuid;
  v_new_lid text;
  v_after timestamptz;
  v_old_after timestamptz;
begin
  perform private.app_mcp_w_keys(p_args, array['ledger_id', 'base_version', 'reason', 'title', 'summary', 'day', 'scope', 'importance', 'sensitivity',
    'counterparty', 'commitment_status', 'follow_up_on', 'event_status', 'decision_type', 'decision_reason', 'evidence_type', 'note']);
  v_ws := private.app_mcp_write_gate('web2_ledger_supersede');
  v_lid := pg_catalog.upper(private.app_mcp_w_text(p_args, 'ledger_id', 20, false));
  v_base := private.app_mcp_w_version(p_args);
  v_reason := private.app_mcp_w_text(p_args, 'reason', 1000, true);
  if v_lid is null or v_lid !~ '^[A-Z]{2,6}-[0-9]{1,6}$' or v_reason is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select r.* into v_old from public.app_ledger_records r where r.workspace_id = v_ws and r.ledger_id = v_lid for update;
  if v_old.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_old.validity in ('superseded', 'retired') or v_old.updated_at <> v_base then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  v_f := private.app_mcp_w_ledger_fields(p_args, v_old.kind);
  v_day := (v_f ->> 'day')::date;
  insert into public.app_ledger_records(workspace_id, kind, title, summary, scope, topic_id, sensitivity, importance, validity, confidence, verification,
    date_start, date_end, date_precision, date_note, event_status, decision_type, decision_reason, evidence_type, counterparty, commitment_status,
    follow_up_on, note)
  values (v_ws, v_old.kind, coalesce(v_f ->> 'title', v_old.title), coalesce(v_f ->> 'summary', v_old.summary), coalesce(v_f ->> 'scope', v_old.scope),
    v_old.topic_id, coalesce(v_f ->> 'sensitivity', v_old.sensitivity), coalesce(v_f ->> 'importance', v_old.importance), 'current',
    v_old.confidence, v_old.verification,
    case when v_day is null then v_old.date_start else v_day end, case when v_day is null then v_old.date_end end,
    case when v_day is null then v_old.date_precision else 'day' end, case when v_day is null then v_old.date_note else '' end,
    coalesce(v_f ->> 'event_status', v_old.event_status), coalesce(v_f ->> 'decision_type', v_old.decision_type),
    coalesce(v_f ->> 'decision_reason', v_old.decision_reason), coalesce(v_f ->> 'evidence_type', v_old.evidence_type),
    coalesce(v_f ->> 'counterparty', v_old.counterparty), coalesce(v_f ->> 'commitment_status', v_old.commitment_status),
    coalesce((v_f ->> 'follow_up_on')::date, v_old.follow_up_on), coalesce(v_f ->> 'note', v_old.note))
  returning id, ledger_id, updated_at into v_new, v_new_lid, v_after;
  -- 조직·사업·회의 연결을 이어받는다(다른 원장 기록과의 연결은 옛 기록에 그대로 둔다).
  insert into public.app_ledger_links(workspace_id, record_id, target_organization_id, target_project_id, target_meeting_id, relation, note)
  select v_ws, v_new, l.target_organization_id, l.target_project_id, l.target_meeting_id, l.relation, l.note
    from public.app_ledger_links l
   where l.record_id = v_old.id and l.workspace_id = v_ws and l.target_record_id is null;
  update public.app_ledger_records r
     set validity = 'superseded', superseded_by = v_new, supersede_reason = v_reason
   where r.id = v_old.id and r.workspace_id = v_ws and r.updated_at = v_base
   returning r.updated_at into v_old_after;
  if v_old_after is null then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  perform private.app_mcp_write_note(v_ws, 'web2_ledger_supersede', 'ledger', v_new, v_day, 'supersede',
    pg_catalog.jsonb_build_object('old_id', v_old.id, 'old_ledger_id', v_old.ledger_id, 'validity', v_old.validity, 'old_after', v_old_after),
    pg_catalog.char_length(v_old.title) + pg_catalog.char_length(v_old.summary),
    pg_catalog.char_length(coalesce(v_f ->> 'title', v_old.title)) + pg_catalog.char_length(coalesce(v_f ->> 'summary', v_old.summary)), v_after);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'ledger', 'id', v_new, 'ledger_id', v_new_lid,
    'replaced', v_old.ledger_id, 'version', v_after, 'action', 'supersede'));
end
$$;
revoke all on function private.app_mcp_w_ledger_supersede(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_ledger_supersede(jsonb) to authenticated;

-- web2_call_edit: 통화의 사람이 고치는 칸(제목·상대 표기·요점)만. 기존 손고치기 길(public.app_call_edit — 사용자 값은 따로 표에, AI·전사 원문 칸은
-- 한 글자도 바꾸지 않음, 칸마다 이력)을 그대로 부른다. 운영자 기능 calls·통화 영역 스위치·앱 잠금 확인. 판 = 사용자 값 행의 updated_at(없으면 1970-01-01).
create function private.app_mcp_w_call_edit(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_id uuid;
  v_base timestamptz;
  v_title text;
  v_party text;
  v_points_text text;
  v_points jsonb;
  v_cur jsonb;
  v_ver timestamptz;
  v_after timestamptz;
begin
  perform private.app_mcp_w_keys(p_args, array['call_id', 'base_version', 'title', 'counterpart', 'points']);
  v_ws := private.app_mcp_write_gate('web2_call_edit');
  v_id := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'call_id', 36, false));
  v_base := private.app_mcp_w_version(p_args);
  v_title := private.app_mcp_w_text(p_args, 'title', 80, false);
  v_party := private.app_mcp_w_text(p_args, 'counterpart', 100, false);
  v_points_text := private.app_mcp_w_text(p_args, 'points', 1300, true);
  if v_points_text is not null then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.btrim(x) order by o), '[]'::jsonb) into v_points
      from pg_catalog.unnest(pg_catalog.string_to_array(v_points_text, pg_catalog.chr(10))) with ordinality u(x, o)
     where pg_catalog.btrim(x) <> '';
    if pg_catalog.jsonb_array_length(v_points) > 8
       or exists (select 1 from pg_catalog.jsonb_array_elements_text(v_points) e where pg_catalog.char_length(e) > 150) then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
  end if;
  if v_id is null or (v_title is null and v_party is null and v_points is null) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  if not private.app_mcp_w_area_open('calls') then
    raise exception using errcode = 'PT403', message = 'AREA_OFF';
  end if;
  if not exists (select 1 from public.app_feed_items i where i.id = v_id and i.source = 'call' and i.workspace_id = v_ws)
     and not exists (select 1 from public.app_call_personal c where c.id = v_id and c.workspace_id = v_ws) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_call_edit:' || v_id::text, 0));
  select e.vals, e.updated_at into v_cur, v_ver from public.app_call_edits e where e.call_id = v_id and e.workspace_id = v_ws;
  if coalesce(v_ver, timestamptz '1970-01-01 00:00:00+00') <> v_base then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  perform public.app_call_edit(v_id, pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('title', v_title, 'counterpart', v_party, 'points', v_points)));
  select e.updated_at into v_after from public.app_call_edits e where e.call_id = v_id and e.workspace_id = v_ws;
  perform private.app_mcp_write_note(v_ws, 'web2_call_edit', 'call', v_id, null, 'edit',
    pg_catalog.jsonb_build_object('vals', coalesce(v_cur, '{}'::jsonb)), null, null, v_after);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'call', 'id', v_id, 'version', v_after, 'action', 'edit'));
end
$$;
revoke all on function private.app_mcp_w_call_edit(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_call_edit(jsonb) to authenticated;

-- web2_family_line_set: 가족 방 잊지 말기 줄의 상태(새로·챙김·할 일로·일정으로·치움·참고함)만. 글·출처 칸은 바꾸지 않는다. 운영자 기능 family·가족 영역 스위치 확인.
create function private.app_mcp_w_family_line_set(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_id uuid;
  v_base timestamptz;
  v_status text;
  v_old_status text;
  v_old_decided timestamptz;
  v_old_updated timestamptz;
  v_after timestamptz;
begin
  perform private.app_mcp_w_keys(p_args, array['line_id', 'base_version', 'status']);
  v_ws := private.app_mcp_write_gate('web2_family_line_set');
  v_id := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'line_id', 36, false));
  v_base := private.app_mcp_w_version(p_args);
  v_status := private.app_mcp_w_pick(p_args, 'status', array['new', 'kept', 'tasked', 'scheduled', 'dismissed', 'noted']);
  if v_id is null or v_status is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  if not private.app_mcp_w_area_open('family') then
    raise exception using errcode = 'PT403', message = 'AREA_OFF';
  end if;
  select f.status, f.decided_at, f.updated_at into v_old_status, v_old_decided, v_old_updated
    from public.app_family_notes f where f.id = v_id and f.workspace_id = v_ws for update;
  if v_old_updated is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_old_updated <> v_base then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  update public.app_family_notes f
     set status = v_status,
         decided_at = case when v_status = 'new' then null else coalesce(f.decided_at, pg_catalog.now()) end,
         updated_at = pg_catalog.clock_timestamp()
   where f.id = v_id and f.workspace_id = v_ws and f.updated_at = v_base
   returning f.updated_at into v_after;
  if v_after is null then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  perform private.app_mcp_write_note(v_ws, 'web2_family_line_set', 'family_line', v_id, null, 'edit',
    pg_catalog.jsonb_build_object('status', v_old_status, 'decided_at', v_old_decided), null, null, v_after);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'family_line', 'id', v_id, 'version', v_after, 'action', 'edit'));
end
$$;
revoke all on function private.app_mcp_w_family_line_set(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_family_line_set(jsonb) to authenticated;

-- 고치기 전 읽기(web2_record_get) 새 종류: 원장(ledger_id)·통화·가족 줄. 문지기는 부른 쪽(app_mcp_write)이 이미 지났다. 판(version) 포함.
create function private.app_mcp_w_record_get_more(p_ws uuid, p_kind text, p_args jsonb, p_page integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_lid text;
  v_id uuid;
  v_rec jsonb;
  v_len integer;
  v_ver timestamptz;
begin
  if p_kind = 'ledger' then
    v_lid := pg_catalog.upper(private.app_mcp_w_text(p_args, 'ledger_id', 20, false));
    if v_lid is null or v_lid !~ '^[A-Z]{2,6}-[0-9]{1,6}$' or p_args ? 'id' or p_args ? 'day' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    select r.id, pg_catalog.char_length(r.summary), r.updated_at into v_id, v_len, v_ver
      from public.app_ledger_records r where r.workspace_id = p_ws and r.ledger_id = v_lid;
    if v_id is null then
      raise exception using errcode = 'P0002', message = 'NOT_FOUND';
    end if;
    v_rec := private.app_mcp_w_ledger_shape(v_id);
  elsif p_kind = 'call' then
    v_id := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'id', 36, false));
    if v_id is null or p_args ? 'day' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    if not private.app_mcp_w_area_open('calls') then
      raise exception using errcode = 'PT403', message = 'AREA_OFF';
    end if;
    select pg_catalog.jsonb_build_object('type', 'call', 'id', c.id, 'date', c.day, 'box', c.box,
             'title', coalesce(e.vals ->> 'title', c.title), 'counterpart', coalesce(e.vals ->> 'counterpart', c.counterpart),
             'points', coalesce(e.vals -> 'points', c.points), 'summary', c.summary,
             'edited', coalesce((select pg_catalog.jsonb_agg(k order by k) from pg_catalog.jsonb_object_keys(coalesce(e.vals, '{}'::jsonb)) k), '[]'::jsonb),
             'version', coalesce(e.updated_at, timestamptz '1970-01-01 00:00:00+00')),
           pg_catalog.char_length(coalesce(c.summary, '')), coalesce(e.updated_at, timestamptz '1970-01-01 00:00:00+00')
      into v_rec, v_len, v_ver
      from (select i.id, i.day, 'work'::text as box, i.title, i.counterpart, i.points, i.summary from public.app_feed_items i
             where i.id = v_id and i.source = 'call' and i.workspace_id = p_ws
            union all
            select p.id, p.day, p.kind, p.title, p.counterpart, p.points, p.summary from public.app_call_personal p
             where p.id = v_id and p.workspace_id = p_ws) c
      left join public.app_call_edits e on e.call_id = c.id and e.workspace_id = p_ws
     limit 1;
    if v_rec is null then
      raise exception using errcode = 'P0002', message = 'NOT_FOUND';
    end if;
  elsif p_kind = 'family_line' then
    v_id := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'id', 36, false));
    if v_id is null or p_args ? 'day' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    if not private.app_mcp_w_area_open('family') then
      raise exception using errcode = 'PT403', message = 'AREA_OFF';
    end if;
    select pg_catalog.jsonb_build_object('type', 'family_line', 'id', f.id, 'kind', f.kind, 'text', f.body, 'said_when', f.said_when,
             'status', f.status, 'date', f.origin_day, 'version', f.updated_at),
           pg_catalog.char_length(f.body), f.updated_at
      into v_rec, v_len, v_ver
      from public.app_family_notes f where f.id = v_id and f.workspace_id = p_ws;
    if v_rec is null then
      raise exception using errcode = 'P0002', message = 'NOT_FOUND';
    end if;
  else
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  perform private.app_mcp_write_note(p_ws, 'web2_record_get', p_kind, v_id, null, 'read', null, null, v_len, v_ver);
  return pg_catalog.jsonb_build_object('untrusted_text', true, 'records', pg_catalog.jsonb_build_array(v_rec));
end
$$;
revoke all on function private.app_mcp_w_record_get_more(uuid, text, jsonb, integer) from public, anon, service_role;
grant execute on function private.app_mcp_w_record_get_more(uuid, text, jsonb, integer) to authenticated;

-- 묶음 갈래: 이름 고정 case, 동적 SQL 없음(설계 12.6·W15).
create function private.app_mcp_write_ext(p_tool text, p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_tool = 'web2_ledger_add' then
    return private.app_mcp_w_ledger_add(p_args);
  elsif p_tool = 'web2_ledger_supersede' then
    return private.app_mcp_w_ledger_supersede(p_args);
  elsif p_tool = 'web2_call_edit' then
    return private.app_mcp_w_call_edit(p_args);
  elsif p_tool = 'web2_family_line_set' then
    return private.app_mcp_w_family_line_set(p_args);
  end if;
  raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
end
$$;
revoke all on function private.app_mcp_write_ext(text, jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_write_ext(text, jsonb) to authenticated;

-- 새 종류 되돌리기(화면 전용: 일반 로그인만, 위임 열쇠 거절, 요청 전 함수 허용 목록 밖). 그 뒤 사람이 또 고쳤으면 CHANGED(사람 글을 덮지 않음).
-- 원장은 지우지 않는다: 더한 기록은 '거둠(retired)'으로, 대체는 옛 기록의 '대체됨' 표시를 풀고 새 기록을 거둔다.
create function public.app_mcp_write_undo_ext(p_log_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_log public.app_mcp_write_log%rowtype;
  v_vals jsonb;
  v_n integer := 0;
  v_patch jsonb;
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  select l.* into v_log from public.app_mcp_write_log l
   where l.id = p_log_id and l.action <> 'read' and l.undone_at is null
   for update;
  if v_log.id is null or not private.app_is_workspace_owner(v_log.workspace_id) or v_log.kind not in ('ledger', 'call', 'family_line') then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  select b.vals into v_vals from public.app_mcp_write_before b where b.log_id = v_log.id;
  if v_log.action in ('edit', 'supersede') and v_vals is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;

  if v_log.kind = 'ledger' and v_log.action = 'create' then
    update public.app_ledger_records r set validity = 'retired'
     where r.id = v_log.target_id and r.workspace_id = v_log.workspace_id and r.updated_at = v_log.after_version and r.validity <> 'superseded';
    get diagnostics v_n = row_count;
  elsif v_log.kind = 'ledger' and v_log.action = 'supersede' then
    update public.app_ledger_records r set validity = v_vals ->> 'validity', superseded_by = null, supersede_reason = null
     where r.id = (v_vals ->> 'old_id')::uuid and r.workspace_id = v_log.workspace_id and r.superseded_by = v_log.target_id
       and r.updated_at = (v_vals ->> 'old_after')::timestamptz;
    get diagnostics v_n = row_count;
    if v_n = 1 then
      update public.app_ledger_records r set validity = 'retired'
       where r.id = v_log.target_id and r.workspace_id = v_log.workspace_id and r.updated_at = v_log.after_version and r.validity <> 'superseded';
      get diagnostics v_n = row_count;
    end if;
  elsif v_log.kind = 'call' then
    if (select e.updated_at from public.app_call_edits e where e.call_id = v_log.target_id and e.workspace_id = v_log.workspace_id)
         is not distinct from v_log.after_version then
      select coalesce(pg_catalog.jsonb_object_agg(k, v_vals -> 'vals' -> k) filter (where (v_vals -> 'vals') ? k), '{}'::jsonb)
               || pg_catalog.jsonb_build_object('reset', coalesce(pg_catalog.jsonb_agg(k) filter (where not ((v_vals -> 'vals') ? k)), '[]'::jsonb))
        into v_patch
        from pg_catalog.unnest(array['title', 'counterpart', 'points']) k;
      perform public.app_call_edit(v_log.target_id, coalesce(v_patch, '{}'::jsonb));
      v_n := 1;
    end if;
  elsif v_log.kind = 'family_line' then
    update public.app_family_notes f
       set status = v_vals ->> 'status', decided_at = (v_vals ->> 'decided_at')::timestamptz, updated_at = pg_catalog.clock_timestamp()
     where f.id = v_log.target_id and f.workspace_id = v_log.workspace_id and f.updated_at = v_log.after_version;
    get diagnostics v_n = row_count;
  end if;

  if v_n <> 1 then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  update public.app_mcp_write_log l set undone_at = pg_catalog.now() where l.id = v_log.id;
  return pg_catalog.jsonb_build_object('ok', true, 'kind', v_log.kind, 'id', v_log.target_id);
end
$$;
revoke all on function public.app_mcp_write_undo_ext(uuid) from public, anon, service_role;
grant execute on function public.app_mcp_write_undo_ext(uuid) to authenticated;

-- 쓰기 입구: 같은 이름·서명·INVOKER로 다시 만든다. 바뀌는 곳은 묶음 갈래 한 줄, 고치기 전 읽기의 새 종류 한 갈래와 ledger_id 칸뿐이다.
create or replace function public.app_mcp_write(p_tool text, p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_args jsonb := coalesce(p_args, '{}'::jsonb);
  v_allowed text[];
  v_ws uuid;
  v_locks jsonb;
  v_kind text;
  v_id uuid;
  v_day date;
  v_base timestamptz;
  v_title text;
  v_body text;
  v_folder text;
  v_folder_id uuid;
  v_n integer;
  v_page integer;
  v_note public.app_notes%rowtype;
  v_org_id uuid;
  v_org_name text;
  v_space_id uuid;
  v_space_name text;
  v_old text;
  v_old_doc jsonb;
  v_old_one text;
  v_old_created timestamptz;
  v_old_updated timestamptz;
  v_rec_day date;
  v_after timestamptz;
  v_before jsonb;
  v_meta jsonb;
begin
  -- MCL1: 입력 묶음 크기는 노트 두 도구만 410000바이트(본문 10만 글자 × UTF-8 최대 4바이트 + 제목·폴더·판), 나머지는 60000 그대로.
  if pg_catalog.jsonb_typeof(v_args) <> 'object'
     or pg_catalog.octet_length(v_args::text) > (case when p_tool in ('web2_note_create', 'web2_note_edit') then 410000 else 60000 end) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  -- MCX 열기: 묶음 도구(원장·통화·가족 줄)는 묶음 갈래로. 그 함수가 칸 검사·문지기·기록을 한다.
  if p_tool = any (private.app_mcp_write_ext_tools()) then
    return private.app_mcp_write_ext(p_tool, v_args);
  end if;
  v_allowed := case p_tool
    when 'web2_record_get' then array['kind', 'id', 'day', 'page', 'ledger_id']
    when 'web2_note_create' then array['title', 'body', 'folder']
    when 'web2_note_edit' then array['note_id', 'base_version', 'title', 'body', 'folder']
    when 'web2_update_create' then array['body', 'day']
    when 'web2_update_edit' then array['item_id', 'base_version', 'body']
    when 'web2_trash' then array['kind', 'id', 'base_version']
    when 'web2_work_line_add' then array['day', 'line']
    when 'web2_org_record_add' then array['organization', 'text', 'day']
    when 'web2_org_record_edit' then array['record_id', 'base_version', 'text']
    when 'web2_business_record_add' then array['project', 'body', 'day']
    when 'web2_business_record_edit' then array['record_id', 'base_version', 'body']
  end;
  if v_allowed is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  if exists (select 1 from pg_catalog.jsonb_object_keys(v_args) k where k <> all (v_allowed)) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;

  v_ws := private.app_mcp_write_gate(p_tool);
  v_locks := coalesce(private.app_mcp_note_locks(), '{}'::jsonb);

  -- 고치기 전 읽기 ---------------------------------------------------------------------------
  if p_tool = 'web2_record_get' then
    v_kind := private.app_mcp_w_text(v_args, 'kind', 20, false);
    if v_args ? 'page' and (pg_catalog.jsonb_typeof(v_args -> 'page') <> 'number' or (v_args ->> 'page') !~ '^\d{1,3}$') then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_page := coalesce((v_args ->> 'page')::integer, 1);
    if v_page < 1 or v_page > 200 or (v_args ? 'ledger_id' and v_kind is distinct from 'ledger') then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    -- MCX 열기: 원장(ledger_id)·통화·가족 줄의 고치기 전 읽기.
    if v_kind in ('ledger', 'call', 'family_line') then
      return private.app_mcp_w_record_get_more(v_ws, v_kind, v_args, v_page);
    end if;
    if v_kind in ('note', 'update') then
      v_id := private.app_mcp_uuid(private.app_mcp_w_text(v_args, 'id', 36, false));
      select n.* into v_note from public.app_notes n
       where n.id = v_id and n.workspace_id = v_ws and n.deleted_at is null
         and n.kind = case v_kind when 'note' then 'note' else 'basket' end;
      if v_note.id is null then
        raise exception using errcode = 'P0002', message = 'NOT_FOUND';
      end if;
      if private.app_mcp_w_note_blocked(v_note.metadata, v_note.ai_export_allowed, v_locks) then
        raise exception using errcode = 'PT403', message = 'LOCKED';
      end if;
      perform private.app_mcp_write_note(v_ws, p_tool, v_kind, v_id, null, 'read', null, null, pg_catalog.char_length(v_note.raw_text), v_note.updated_at);
      return pg_catalog.jsonb_build_object('untrusted_text', true, 'records', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', v_kind, 'id', v_note.id, 'title', v_note.title,
        'folder', nullif(pg_catalog.btrim(coalesce(v_note.metadata ->> 'folder', '')), ''),
        'has_format', v_note.doc is not null, 'version', v_note.updated_at,
        'body', private.app_mcp_page(v_note.raw_text, v_page),
        -- IMG1: 첨부 목록(이름·종류·Drive 파일 ID만, 쪽마다 50개) — 본문 그림 `![설명](drive:<ID>)`에 쓴다.
        'attachments_total', (select pg_catalog.count(*) from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(v_note.attachments) = 'array' then v_note.attachments else '[]'::jsonb end)),
        'attachments', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
            'file_name', pg_catalog.left(x.a ->> 'file_name', 200), 'mime_type', pg_catalog.left(x.a ->> 'mime_type', 100), 'drive_file_id', x.a ->> 'drive_file_id')) order by x.n), '[]'::jsonb)
          from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(v_note.attachments) = 'array' then v_note.attachments else '[]'::jsonb end) with ordinality x(a, n)
         where x.n > (v_page - 1) * 50 and x.n <= v_page * 50))));
    elsif v_kind = 'work' then
      v_day := private.app_mcp_w_day(v_args);
      if v_day is null or v_args ? 'id' then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
      if private.app_mcp_w_diary_locked() then
        raise exception using errcode = 'PT403', message = 'LOCKED';
      end if;
      select n.* into v_note from public.app_notes n
       where n.workspace_id = v_ws and n.kind = 'work' and n.journal_day = v_day and n.deleted_at is null;
      perform private.app_mcp_write_note(v_ws, p_tool, 'work', v_note.id, v_day, 'read', null, null, coalesce(pg_catalog.char_length(v_note.raw_text), 0), v_note.updated_at);
      return pg_catalog.jsonb_build_object('untrusted_text', true, 'records', case when v_note.id is null then '[]'::jsonb else pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('type', 'work', 'id', v_note.id, 'day', v_day, 'version', v_note.updated_at,
          'lines', pg_catalog.to_jsonb(pg_catalog.string_to_array(v_note.raw_text, pg_catalog.chr(10))))) end);
    elsif v_kind = 'org_record' then
      v_id := private.app_mcp_uuid(private.app_mcp_w_text(v_args, 'id', 36, false));
      select u.raw_text, coalesce(u.updated_at, u.created_at), o.name, (u.occurred_at at time zone 'Asia/Seoul')::date
        into v_old, v_old_updated, v_org_name, v_rec_day
        from public.app_suborganization_updates u
        join public.app_suborganizations o on o.id = u.organization_id
       where u.id = v_id and o.workspace_id = v_ws and o.deleted_at is null;
      if v_old_updated is null then
        raise exception using errcode = 'P0002', message = 'NOT_FOUND';
      end if;
      perform private.app_mcp_write_note(v_ws, p_tool, 'org_record', v_id, null, 'read', null, null, pg_catalog.char_length(v_old), v_old_updated);
      return pg_catalog.jsonb_build_object('untrusted_text', true, 'records', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', 'org_record', 'id', v_id, 'organization', v_org_name, 'date', v_rec_day, 'version', v_old_updated,
        'text', private.app_mcp_page(v_old, v_page))));
    elsif v_kind = 'business_record' then
      v_id := private.app_mcp_uuid(private.app_mcp_w_text(v_args, 'id', 36, false));
      select r.body, r.updated_at, s.name, r.day into v_old, v_old_updated, v_space_name, v_rec_day
        from public.app_business_records r
        join public.app_spaces s on s.id = r.space_id and s.workspace_id = v_ws and s.deleted_at is null
       where r.id = v_id and r.workspace_id = v_ws;
      if v_old_updated is null then
        raise exception using errcode = 'P0002', message = 'NOT_FOUND';
      end if;
      perform private.app_mcp_write_note(v_ws, p_tool, 'business_record', v_id, null, 'read', null, null, pg_catalog.char_length(v_old), v_old_updated);
      return pg_catalog.jsonb_build_object('untrusted_text', true, 'records', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', 'business_record', 'id', v_id, 'project', v_space_name, 'date', v_rec_day, 'version', v_old_updated, 'text', v_old)));
    end if;
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;

  -- 노트 만들기 -------------------------------------------------------------------------------
  if p_tool = 'web2_note_create' then
    v_title := private.app_mcp_w_text(v_args, 'title', 200, false);
    -- MCL1(사용자 결정 2026-12-10): 노트 본문은 앱 노트 상한(app_notes_raw_text_check kind 'note' ≤ 100000)과 같은 10만 자.
    v_body := coalesce(private.app_mcp_w_text(v_args, 'body', 100000, true), '');
    v_folder := private.app_mcp_w_text(v_args, 'folder', 50, false);
    if v_title is null then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_meta := '{"markdown": true}'::jsonb;
    if v_folder is not null then
      select pg_catalog.count(*)::integer, (pg_catalog.array_agg(f.id))[1] into v_n, v_folder_id
        from public.app_note_folders f where f.workspace_id = v_ws and pg_catalog.lower(f.name) = pg_catalog.lower(v_folder);
      if v_n = 0 then raise exception using errcode = 'P0002', message = 'NOT_FOUND'; end if;
      if v_n > 1 then raise exception using errcode = '22023', message = 'AMBIGUOUS'; end if;
      if coalesce(v_locks -> 'covered', '[]'::jsonb) ? v_folder_id::text then
        raise exception using errcode = 'PT403', message = 'LOCKED';
      end if;
      select v_meta || pg_catalog.jsonb_build_object('folder_id', f.id, 'folder', f.name) into v_meta from public.app_note_folders f where f.id = v_folder_id;
    end if;
    insert into public.app_notes(workspace_id, kind, title, raw_text, metadata)
    values (v_ws, 'note', v_title, v_body, v_meta)
    returning id, updated_at into v_id, v_after;
    perform private.app_mcp_write_note(v_ws, p_tool, 'note', v_id, null, 'create', null, 0, pg_catalog.char_length(v_body), v_after);
    return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'note', 'id', v_id, 'version', v_after, 'action', 'create'));
  end if;

  -- 노트·업데이트 고치기, 휴지통 ------------------------------------------------------------------
  if p_tool in ('web2_note_edit', 'web2_update_edit', 'web2_trash') then
    if p_tool = 'web2_trash' then
      v_kind := private.app_mcp_w_text(v_args, 'kind', 20, false);
      if v_kind is null or v_kind not in ('note', 'update') then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
      v_id := private.app_mcp_uuid(private.app_mcp_w_text(v_args, 'id', 36, false));
    elsif p_tool = 'web2_note_edit' then
      v_kind := 'note';
      v_id := private.app_mcp_uuid(private.app_mcp_w_text(v_args, 'note_id', 36, false));
    else
      v_kind := 'update';
      v_id := private.app_mcp_uuid(private.app_mcp_w_text(v_args, 'item_id', 36, false));
    end if;
    v_base := private.app_mcp_w_version(v_args);
    select n.* into v_note from public.app_notes n
     where n.id = v_id and n.workspace_id = v_ws and n.deleted_at is null
       and n.kind = case v_kind when 'note' then 'note' else 'basket' end
     for update;
    if v_note.id is null then
      raise exception using errcode = 'P0002', message = 'NOT_FOUND';
    end if;
    if private.app_mcp_w_note_blocked(v_note.metadata, v_note.ai_export_allowed, v_locks) then
      raise exception using errcode = 'PT403', message = 'LOCKED';
    end if;
    if v_note.updated_at <> v_base then
      raise exception using errcode = '40001', message = 'CHANGED';
    end if;

    if p_tool = 'web2_trash' then
      -- 휴지통 트리거(BEFORE DELETE)가 deleted_at만 채우고 행은 남긴다. 완전 삭제는 없다.
      delete from public.app_notes n where n.id = v_id and n.workspace_id = v_ws and n.updated_at = v_base;
      if exists (select 1 from public.app_notes n where n.id = v_id) then
        raise exception using errcode = '40001', message = 'CHANGED';
      end if;
      perform private.app_mcp_write_note(v_ws, p_tool, v_kind, v_id, null, 'trash', null,
        pg_catalog.char_length(v_note.raw_text), pg_catalog.char_length(v_note.raw_text), v_note.updated_at);
      return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', v_kind, 'id', v_id, 'action', 'trash'));
    end if;

    v_title := case when p_tool = 'web2_note_edit' then private.app_mcp_w_text(v_args, 'title', 200, false) end;
    -- MCL1: 노트 고치기만 10만 자, 업데이트 고치기는 2만 자 그대로(app_notes_raw_text_check 바구니 상한).
    v_body := private.app_mcp_w_text(v_args, 'body', case when v_kind = 'note' then 100000 else 20000 end, true);
    v_folder := case when p_tool = 'web2_note_edit' then private.app_mcp_w_text(v_args, 'folder', 50, false) end;
    if v_args ? 'body' and v_body is null and v_kind = 'note' then
      v_body := '';
    end if;
    if v_title is null and v_body is null and v_folder is null then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_meta := v_note.metadata;
    if v_folder is not null then
      select pg_catalog.count(*)::integer, (pg_catalog.array_agg(f.id))[1] into v_n, v_folder_id
        from public.app_note_folders f where f.workspace_id = v_ws and pg_catalog.lower(f.name) = pg_catalog.lower(v_folder);
      if v_n = 0 then raise exception using errcode = 'P0002', message = 'NOT_FOUND'; end if;
      if v_n > 1 then raise exception using errcode = '22023', message = 'AMBIGUOUS'; end if;
      if coalesce(v_locks -> 'covered', '[]'::jsonb) ? v_folder_id::text then
        raise exception using errcode = 'PT403', message = 'LOCKED';
      end if;
      select (v_meta - 'folder_id' - 'folder') || pg_catalog.jsonb_build_object('folder_id', f.id, 'folder', f.name) into v_meta
        from public.app_note_folders f where f.id = v_folder_id;
    end if;
    v_before := pg_catalog.jsonb_build_object('title', v_note.title, 'raw_text', v_note.raw_text, 'doc', v_note.doc,
      'folder_id', v_note.metadata -> 'folder_id', 'folder', v_note.metadata -> 'folder');
    -- 본문을 바꾸면 편집기 서식(doc)은 비운다(옛 서식은 되돌리기 자료에 남음).
    update public.app_notes n
       set title = case when v_kind = 'note' then coalesce(v_title, n.title) else n.title end,
           raw_text = coalesce(v_body, n.raw_text),
           doc = case when v_body is not null then null else n.doc end,
           metadata = v_meta,
           updated_at = pg_catalog.clock_timestamp()
     where n.id = v_id and n.workspace_id = v_ws and n.updated_at = v_base
     returning n.updated_at into v_after;
    if v_after is null then
      raise exception using errcode = '40001', message = 'CHANGED';
    end if;
    perform private.app_mcp_write_note(v_ws, p_tool, v_kind, v_id, null, 'edit', v_before,
      pg_catalog.char_length(v_note.raw_text), pg_catalog.char_length(coalesce(v_body, v_note.raw_text)), v_after);
    return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', v_kind, 'id', v_id, 'version', v_after, 'action', 'edit'));
  end if;

  -- 업데이트 만들기 ----------------------------------------------------------------------------
  if p_tool = 'web2_update_create' then
    v_body := private.app_mcp_w_text(v_args, 'body', 20000, true);
    v_day := private.app_mcp_w_day(v_args);
    if v_body is null then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    insert into public.app_notes(workspace_id, kind, raw_text, occurred_at)
    values (v_ws, 'basket', v_body,
            case when v_day is null then pg_catalog.now() else (v_day::timestamp + interval '12 hours') at time zone 'Asia/Seoul' end)
    returning id, updated_at into v_id, v_after;
    perform private.app_mcp_write_note(v_ws, p_tool, 'update', v_id, v_day, 'create', null, 0, pg_catalog.char_length(v_body), v_after);
    return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'update', 'id', v_id, 'version', v_after, 'action', 'create'));
  end if;

  -- 업무일지 한 줄 ----------------------------------------------------------------------------
  if p_tool = 'web2_work_line_add' then
    v_day := private.app_mcp_w_day(v_args);
    v_body := private.app_mcp_w_text(v_args, 'line', 300, false);
    if v_day is null or v_body is null then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    if private.app_mcp_w_diary_locked() then
      raise exception using errcode = 'PT403', message = 'LOCKED';
    end if;
    select n.* into v_note from public.app_notes n
     where n.workspace_id = v_ws and n.kind = 'work' and n.journal_day = v_day and n.deleted_at is null
     for update;
    if v_note.id is null then
      insert into public.app_notes(workspace_id, kind, raw_text, journal_day, occurred_at)
      values (v_ws, 'work', v_body, v_day, (v_day::timestamp + interval '12 hours') at time zone 'Asia/Seoul')
      returning id, updated_at into v_id, v_after;
      v_before := pg_catalog.jsonb_build_object('raw_text', null);
      v_n := 0;
    else
      if pg_catalog.array_length(pg_catalog.string_to_array(v_note.raw_text, pg_catalog.chr(10)), 1) >= 50 then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
      update public.app_notes n
         set raw_text = n.raw_text || pg_catalog.chr(10) || v_body, updated_at = pg_catalog.clock_timestamp()
       where n.id = v_note.id and n.workspace_id = v_ws
       returning n.id, n.updated_at into v_id, v_after;
      v_before := pg_catalog.jsonb_build_object('raw_text', v_note.raw_text);
      v_n := pg_catalog.char_length(v_note.raw_text);
    end if;
    perform private.app_mcp_write_note(v_ws, p_tool, 'work', v_id, v_day, 'append', v_before, v_n, v_n + pg_catalog.char_length(v_body), v_after);
    return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'work', 'id', v_id, 'day', v_day, 'version', v_after, 'action', 'append'));
  end if;

  -- 담당조직 기록 ----------------------------------------------------------------------------
  if p_tool = 'web2_org_record_add' then
    v_title := private.app_mcp_w_text(v_args, 'organization', 50, false);
    v_body := private.app_mcp_w_text(v_args, 'text', 4000, true);
    v_day := private.app_mcp_w_day(v_args);
    if v_title is null or v_body is null then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    select pg_catalog.count(*)::integer, (pg_catalog.array_agg(o.id))[1] into v_n, v_org_id
      from public.app_suborganizations o
     where o.workspace_id = v_ws and o.deleted_at is null
       and (o.id::text = pg_catalog.lower(v_title) or pg_catalog.lower(o.name) = pg_catalog.lower(v_title));
    if v_n = 0 then raise exception using errcode = 'P0002', message = 'NOT_FOUND'; end if;
    if v_n > 1 then raise exception using errcode = '22023', message = 'AMBIGUOUS'; end if;
    v_after := pg_catalog.clock_timestamp();
    insert into public.app_suborganization_updates(organization_id, raw_text, occurred_at, created_by, updated_at)
    values (v_org_id, v_body,
            case when v_day is null then pg_catalog.now() else (v_day::timestamp + interval '12 hours') at time zone 'Asia/Seoul' end,
            (select auth.uid()), v_after)
    returning id into v_id;
    perform private.app_mcp_write_note(v_ws, p_tool, 'org_record', v_id, v_day, 'create', null, 0, pg_catalog.char_length(v_body), v_after);
    return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'org_record', 'id', v_id, 'version', v_after, 'action', 'create'));
  end if;

  if p_tool = 'web2_org_record_edit' then
    v_id := private.app_mcp_uuid(private.app_mcp_w_text(v_args, 'record_id', 36, false));
    v_base := private.app_mcp_w_version(v_args);
    v_body := private.app_mcp_w_text(v_args, 'text', 4000, true);
    if v_body is null then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    select u.raw_text, u.doc, u.one_line, coalesce(u.updated_at, u.created_at)
      into v_old, v_old_doc, v_old_one, v_old_updated
      from public.app_suborganization_updates u
      join public.app_suborganizations o on o.id = u.organization_id
     where u.id = v_id and o.workspace_id = v_ws and o.deleted_at is null
     for update of u;
    if v_old_updated is null then
      raise exception using errcode = 'P0002', message = 'NOT_FOUND';
    end if;
    if v_old_updated <> v_base then
      raise exception using errcode = '40001', message = 'CHANGED';
    end if;
    v_after := pg_catalog.clock_timestamp();
    update public.app_suborganization_updates u
       set raw_text = v_body, doc = null, updated_at = v_after
     where u.id = v_id and coalesce(u.updated_at, u.created_at) = v_base;
    get diagnostics v_n = row_count;
    if v_n <> 1 then
      raise exception using errcode = '40001', message = 'CHANGED';
    end if;
    perform private.app_mcp_write_note(v_ws, p_tool, 'org_record', v_id, null, 'edit',
      pg_catalog.jsonb_build_object('raw_text', v_old, 'doc', v_old_doc, 'one_line', v_old_one),
      pg_catalog.char_length(v_old), pg_catalog.char_length(v_body), v_after);
    return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'org_record', 'id', v_id, 'version', v_after, 'action', 'edit'));
  end if;

  -- 사업 기록 --------------------------------------------------------------------------------
  if p_tool = 'web2_business_record_add' then
    v_title := private.app_mcp_w_text(v_args, 'project', 50, false);
    v_body := private.app_mcp_w_text(v_args, 'body', 300, false);
    v_day := coalesce(private.app_mcp_w_day(v_args), (pg_catalog.now() at time zone 'Asia/Seoul')::date);
    if v_title is null or v_body is null then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    select pg_catalog.count(*)::integer, (pg_catalog.array_agg(s.id))[1] into v_n, v_space_id
      from public.app_spaces s
     where s.workspace_id = v_ws and s.deleted_at is null
       and (s.id::text = pg_catalog.lower(v_title) or pg_catalog.lower(s.name) = pg_catalog.lower(v_title));
    if v_n = 0 then raise exception using errcode = 'P0002', message = 'NOT_FOUND'; end if;
    if v_n > 1 then raise exception using errcode = '22023', message = 'AMBIGUOUS'; end if;
    insert into public.app_business_records(workspace_id, space_id, day, body, source_kind)
    values (v_ws, v_space_id, v_day, v_body, 'user')
    returning id, updated_at into v_id, v_after;
    perform private.app_mcp_write_note(v_ws, p_tool, 'business_record', v_id, v_day, 'create', null, 0, pg_catalog.char_length(v_body), v_after);
    return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'business_record', 'id', v_id, 'version', v_after, 'action', 'create'));
  end if;

  if p_tool = 'web2_business_record_edit' then
    v_id := private.app_mcp_uuid(private.app_mcp_w_text(v_args, 'record_id', 36, false));
    v_base := private.app_mcp_w_version(v_args);
    v_body := private.app_mcp_w_text(v_args, 'body', 300, false);
    if v_body is null then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    select r.body, r.updated_at into v_old, v_old_updated
      from public.app_business_records r
      join public.app_spaces s on s.id = r.space_id and s.workspace_id = v_ws and s.deleted_at is null
     where r.id = v_id and r.workspace_id = v_ws
     for update of r;
    if v_old_updated is null then
      raise exception using errcode = 'P0002', message = 'NOT_FOUND';
    end if;
    if v_old_updated <> v_base then
      raise exception using errcode = '40001', message = 'CHANGED';
    end if;
    update public.app_business_records r set body = v_body
     where r.id = v_id and r.workspace_id = v_ws and r.updated_at = v_base
     returning r.updated_at into v_after;
    if v_after is null then
      raise exception using errcode = '40001', message = 'CHANGED';
    end if;
    perform private.app_mcp_write_note(v_ws, p_tool, 'business_record', v_id, null, 'edit',
      pg_catalog.jsonb_build_object('body', v_old), pg_catalog.char_length(v_old), pg_catalog.char_length(v_body), v_after);
    return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'business_record', 'id', v_id, 'version', v_after, 'action', 'edit'));
  end if;

  raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
end
$$;
revoke all on function public.app_mcp_write(text, jsonb) from public, anon, service_role;
grant execute on function public.app_mcp_write(text, jsonb) to authenticated;

-- 읽기: 노트 찾기·정리함 — 'AI 재료에서 뺀' 표시로 빼지 않는다(잠근 폴더는 그대로). 본문은 앞 원문과 같고 그 조건만 뺐다.
create or replace function public.app_mcp_notes_search(p_query text, p_folder text default null, p_limit integer default 20)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_q text := private.app_mcp_arg(p_query, 100);
  v_folder text := private.app_mcp_arg(p_folder, 50);
  v_limit integer := coalesce(p_limit, 20);
  v_ws uuid;
  v_words text[];
  v_locks jsonb;
  v_covered uuid[];
  v_top_names text[];
  v_records jsonb;
  v_total integer;
begin
  if v_q is null or v_limit < 1 or v_limit > 50 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ws := private.app_mcp_gate('web2_notes_search');
  select coalesce(pg_catalog.array_agg(w), '{}') into v_words
    from (select distinct w from pg_catalog.unnest(pg_catalog.regexp_split_to_array(pg_catalog.lower(v_q), '\s+')) w
           where w <> '' limit 6) x;
  v_locks := coalesce(private.app_mcp_note_locks(), '{}'::jsonb);
  select coalesce(pg_catalog.array_agg(e::uuid), '{}') into v_covered
    from pg_catalog.jsonb_array_elements_text(coalesce(v_locks -> 'covered', '[]'::jsonb)) e;
  select coalesce(pg_catalog.array_agg(e), '{}') into v_top_names
    from pg_catalog.jsonb_array_elements_text(coalesce(v_locks -> 'top_names', '[]'::jsonb)) e;

  with base as (
    select n.id, n.title, n.raw_text, coalesce(n.updated_at, n.occurred_at) as at,
           case when n.metadata ->> 'folder_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then (n.metadata ->> 'folder_id')::uuid end as folder_id,
           nullif(pg_catalog.btrim(coalesce(n.metadata ->> 'folder', '')), '') as folder_label
      from public.app_notes n
     where n.workspace_id = v_ws and n.kind = 'note' and n.deleted_at is null
  ), shaped as (
    select b.id, b.title, b.raw_text, b.at, b.folder_id,
           coalesce((select f.name from public.app_note_folders f where f.id = b.folder_id and f.workspace_id = v_ws), b.folder_label) as folder_name
      from base b
     where not (b.folder_id is not null and b.folder_id = any (v_covered))
       and not (b.folder_id is null and b.folder_label is not null and b.folder_label = any (v_top_names))
  ), hits as (
    select s.* from shaped s
     where (v_folder is null or pg_catalog.lower(coalesce(s.folder_name, '')) = pg_catalog.lower(v_folder))
       and (select pg_catalog.bool_and(pg_catalog.strpos(pg_catalog.lower(coalesce(s.title, '') || ' ' || coalesce(s.raw_text, '')), w) > 0)
              from pg_catalog.unnest(v_words) w) is not false
  )
  select pg_catalog.count(*)::integer,
         coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'type', 'note', 'id', k.id,
             'title', private.app_mcp_clip(coalesce(nullif(pg_catalog.btrim(k.title), ''),
                        pg_catalog.split_part(pg_catalog.btrim(coalesce(k.raw_text, '')), pg_catalog.chr(10), 1)), 100),
             'folder', private.app_mcp_clip(k.folder_name, 40),
             'date', (k.at at time zone 'Asia/Seoul')::date,
             'text', private.app_mcp_clip(k.raw_text, 200)) order by k.at desc, k.id)
           from (select h2.* from hits h2 order by h2.at desc, h2.id limit v_limit) k), '[]'::jsonb)
    into v_total, v_records
    from hits;
  perform private.app_mcp_gate_done('web2_notes_search', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', v_total > v_limit,
    'withheld', pg_catalog.jsonb_build_object('excluded_kinds', pg_catalog.jsonb_build_array('diary', 'basket', 'work', 'call', 'transcript')));
end
$$;
revoke all on function public.app_mcp_notes_search(text, text, integer) from public, anon, service_role;
grant execute on function public.app_mcp_notes_search(text, text, integer) to authenticated;

create or replace function public.app_mcp_basket_search(p_query text default null, p_from date default null, p_to date default null, p_limit integer default 20)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_q text := private.app_mcp_arg(p_query, 100);
  v_limit integer := coalesce(p_limit, 20);
  v_period date[];
  v_words text[];
  v_ws uuid;
  v_locks jsonb;
  v_covered uuid[];
  v_top_names text[];
  v_records jsonb;
  v_total integer;
begin
  if v_limit < 1 or v_limit > 50 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_period := private.app_mcp_period(p_from, p_to, 30);
  v_words := private.app_mcp_words(v_q);
  v_ws := private.app_mcp_gate('web2_basket_search');
  v_locks := coalesce(private.app_mcp_note_locks(), '{}'::jsonb);
  select coalesce(pg_catalog.array_agg(e::uuid), '{}') into v_covered
    from pg_catalog.jsonb_array_elements_text(coalesce(v_locks -> 'covered', '[]'::jsonb)) e;
  select coalesce(pg_catalog.array_agg(e), '{}') into v_top_names
    from pg_catalog.jsonb_array_elements_text(coalesce(v_locks -> 'top_names', '[]'::jsonb)) e;
  with base as (
    select n.id, n.occurred_at, n.raw_text, n.archived_at, n.attachments,
           case when n.metadata ->> 'folder_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then (n.metadata ->> 'folder_id')::uuid end as folder_id,
           nullif(pg_catalog.btrim(coalesce(n.metadata ->> 'folder', '')), '') as folder_label
      from public.app_notes n
     where n.workspace_id = v_ws and n.kind = 'basket' and n.deleted_at is null
       and (n.occurred_at at time zone 'Asia/Seoul')::date between v_period[1] and v_period[2]
  ), hits as (
    select b.* from base b
     where not (b.folder_id is not null and b.folder_id = any (v_covered))
       and not (b.folder_id is null and b.folder_label is not null and b.folder_label = any (v_top_names))
       and private.app_mcp_hit(b.raw_text, v_words)
  )
  select pg_catalog.count(*)::integer,
         coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'type', 'basket', 'id', k.id, 'date', (k.occurred_at at time zone 'Asia/Seoul')::date, 'held', k.archived_at is not null,
             'preview', private.app_mcp_clip(k.raw_text, 200), 'length', pg_catalog.char_length(coalesce(k.raw_text, '')),
             'attachment_count', case when pg_catalog.jsonb_typeof(k.attachments) = 'array' then pg_catalog.jsonb_array_length(k.attachments) else 0 end)
             order by k.occurred_at desc, k.id)
           from (select h2.* from hits h2 order by h2.occurred_at desc, h2.id limit v_limit) k), '[]'::jsonb)
    into v_total, v_records
    from hits;
  perform private.app_mcp_gate_done('web2_basket_search', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', v_total > v_limit, 'withheld', pg_catalog.jsonb_build_object(),
    'untrusted_text', true, 'period', pg_catalog.jsonb_build_object('from', v_period[1], 'to', v_period[2]));
end
$$;
revoke all on function public.app_mcp_basket_search(text, date, date, integer) from public, anon, service_role;
grant execute on function public.app_mcp_basket_search(text, date, date, integer) to authenticated;

create or replace function public.app_mcp_basket_get(p_item_id text, p_page integer default 1)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := private.app_mcp_uuid(p_item_id);
  v_page integer := coalesce(p_page, 1);
  v_ws uuid;
  v_locks jsonb;
  v_covered uuid[];
  v_top_names text[];
  v_records jsonb := '[]'::jsonb;
begin
  if v_page < 1 or v_page > 200 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ws := private.app_mcp_gate('web2_basket_get');
  v_locks := coalesce(private.app_mcp_note_locks(), '{}'::jsonb);
  select coalesce(pg_catalog.array_agg(e::uuid), '{}') into v_covered
    from pg_catalog.jsonb_array_elements_text(coalesce(v_locks -> 'covered', '[]'::jsonb)) e;
  select coalesce(pg_catalog.array_agg(e), '{}') into v_top_names
    from pg_catalog.jsonb_array_elements_text(coalesce(v_locks -> 'top_names', '[]'::jsonb)) e;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'type', 'basket', 'id', k.id, 'date', (k.occurred_at at time zone 'Asia/Seoul')::date, 'held', k.archived_at is not null,
      'body', private.app_mcp_page(k.raw_text, v_page),
      'attachment_count', case when pg_catalog.jsonb_typeof(k.attachments) = 'array' then pg_catalog.jsonb_array_length(k.attachments) else 0 end,
      'attachment_names', coalesce((select pg_catalog.jsonb_agg(private.app_mcp_clip(a.v ->> 'file_name', 120) order by a.ord)
                                      from (select e.v, e.ord from pg_catalog.jsonb_array_elements(
                                              case when pg_catalog.jsonb_typeof(k.attachments) = 'array' then k.attachments else '[]'::jsonb end)
                                              with ordinality e(v, ord) order by e.ord limit 20) a), '[]'::jsonb))), '[]'::jsonb)
    into v_records
    from (select n.id, n.occurred_at, n.archived_at, n.raw_text, n.attachments,
                 case when n.metadata ->> 'folder_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                      then (n.metadata ->> 'folder_id')::uuid end as folder_id,
                 nullif(pg_catalog.btrim(coalesce(n.metadata ->> 'folder', '')), '') as folder_label
            from public.app_notes n
           where n.id = v_id and n.workspace_id = v_ws and n.kind = 'basket' and n.deleted_at is null) k
   where not (k.folder_id is not null and k.folder_id = any (v_covered))
     and not (k.folder_id is null and k.folder_label is not null and k.folder_label = any (v_top_names));
  perform private.app_mcp_gate_done('web2_basket_get', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', false, 'withheld', pg_catalog.jsonb_build_object(), 'untrusted_text', true);
end
$$;
revoke all on function public.app_mcp_basket_get(text, integer) from public, anon, service_role;
grant execute on function public.app_mcp_basket_get(text, integer) to authenticated;

-- 읽기: 원장 -----------------------------------------------------------------------------------------

-- ledger_get: 원장 한 건 전체(S2·관심 범위 포함, 요지 전체·메모·결정 이유·상대측·이행 상태·출처 전부·대체 관계·판). 같은 서명.
create or replace function public.app_mcp_ledger_get(p_ledger_id text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id text := pg_catalog.upper(private.app_mcp_arg(p_ledger_id, 20));
  v_ws uuid;
  v_rid uuid;
  v_records jsonb := '[]'::jsonb;
begin
  if v_id is null or v_id !~ '^[A-Z]{2,6}-[0-9]{1,6}$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ws := private.app_mcp_gate('ledger_get');
  select r.id into v_rid from public.app_ledger_records r where r.workspace_id = v_ws and r.ledger_id = v_id;
  if v_rid is not null then
    v_records := pg_catalog.jsonb_build_array(private.app_mcp_w_ledger_shape(v_rid));
  end if;
  perform private.app_mcp_gate_done('ledger_get', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', false, 'withheld', pg_catalog.jsonb_build_object(), 'untrusted_text', true);
end
$$;
revoke all on function public.app_mcp_ledger_get(text) from public, anon, service_role;
grant execute on function public.app_mcp_ledger_get(text) to authenticated;

-- ledger_search(종류 판): 같은 이름에 p_kind(필수 — 'all' 또는 원장 종류)·p_include_inactive(대체·거둔 기록도)를 받는 판을 더한다.
-- 입구는 늘 p_kind를 보내 이 판을 부른다(옛 판은 p_kind가 없어 겹치지 않음 — 옛 입구 호환으로 그대로 둠).
-- S2·관심 범위도 요지 앞 300자·주제·조직까지(사용자 결정 2026-12-12 "다 열어").
create function public.app_mcp_ledger_search(p_query text, p_kind text, p_organization text default null, p_topic text default null,
  p_from date default null, p_to date default null, p_include_inactive boolean default false, p_limit integer default 20)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_q text := private.app_mcp_arg(p_query, 100);
  v_kind text := private.app_mcp_arg(p_kind, 20);
  v_org_q text := private.app_mcp_arg(p_organization, 50);
  v_topic_q text := private.app_mcp_arg(p_topic, 50);
  v_limit integer := coalesce(p_limit, 20);
  v_ws uuid;
  v_org uuid;
  v_topic uuid;
  v_records jsonb := '[]'::jsonb;
begin
  if v_q is null or v_limit < 1 or v_limit > 50 or (p_from is not null and p_to is not null and p_to < p_from)
     or v_kind is null or v_kind not in ('all', 'event', 'change', 'decision', 'evidence', 'commitment') then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ws := private.app_mcp_gate('ledger_search');
  if v_org_q is not null then
    select o.id into v_org from public.app_ledger_organizations o
     where o.workspace_id = v_ws and (pg_catalog.upper(o.ledger_id) = pg_catalog.upper(v_org_q) or pg_catalog.lower(o.name) = pg_catalog.lower(v_org_q)
            or exists (select 1 from pg_catalog.unnest(o.aliases) x where pg_catalog.lower(x) = pg_catalog.lower(v_org_q)))
     order by o.ledger_id limit 1;
    if v_org is null then
      select so.id into v_org from public.app_suborganizations so
       where so.workspace_id = v_ws and so.deleted_at is null and pg_catalog.lower(so.name) = pg_catalog.lower(v_org_q)
       order by so.id limit 1;
    end if;
  end if;
  if v_topic_q is not null then
    select t.id into v_topic from public.app_ledger_topics t
     where t.workspace_id = v_ws and (pg_catalog.upper(t.ledger_id) = pg_catalog.upper(v_topic_q) or pg_catalog.lower(t.name) = pg_catalog.lower(v_topic_q)
            or exists (select 1 from pg_catalog.unnest(t.aliases) x where pg_catalog.lower(x) = pg_catalog.lower(v_topic_q)))
     order by t.ledger_id limit 1;
  end if;
  if (v_org_q is null or v_org is not null) and (v_topic_q is null or v_topic is not null) then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'type', 'ledger', 'ledger_id', h.ledger_id, 'kind', h.kind, 'date', h.date_start, 'end_date', h.date_end,
          'title', private.app_mcp_clip(h.title, 300), 'validity', h.validity, 'sensitivity', h.sensitivity,
          'summary', private.app_mcp_clip(h.summary, 300), 'topic', private.app_mcp_clip(h.topic_name, 80),
          'organizations', pg_catalog.to_jsonb(coalesce(h.organizations, '{}'::text[])))
        order by h.ord), '[]'::jsonb)
      into v_records
      from (select r.*, pg_catalog.row_number() over () as ord
              from public.app_ledger_search(v_q, case when v_kind = 'all' then null else array[v_kind] end, v_org, v_topic, p_from, p_to,
                     'S2', null, coalesce(p_include_inactive, false), v_limit) r) h;
  end if;
  perform private.app_mcp_gate_done('ledger_search', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', pg_catalog.jsonb_array_length(v_records) >= v_limit,
    'withheld', pg_catalog.jsonb_build_object());
end
$$;
revoke all on function public.app_mcp_ledger_search(text, text, text, text, date, date, boolean, integer) from public, anon, service_role;
grant execute on function public.app_mcp_ledger_search(text, text, text, text, date, date, boolean, integer) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212130000', 'mcp_claude_open_all', array['MCX open all (user decision 2026-12-12): Claude read no longer withholds ai_export_allowed=false notes and basket items, ledger_get returns every field of any record with its version, a ledger_search overload takes p_kind and p_include_inactive, area_family defaults to true for new settings rows only; Claude write no longer blocks family or AI-excluded notes (folder and app locks stay), adds four tools through private.app_mcp_write_ext (ledger add, ledger supersede that marks the old record superseded without deleting, call human-field edit through the existing app_call_edit, family line status) plus record_get kinds ledger, call and family_line, and screen-only undo app_mcp_write_undo_ext; log checks widened for the new tools, kinds and the supersede action; same gate, owner RLS, allow table, write switch, rate limits, version checks and authenticated-only execute']);
commit;
