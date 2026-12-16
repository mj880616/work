begin;
-- 20261215030000_tg_send_db의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표·함수 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 새 표 넷·새 함수 스물하나, 묶음 도구 목록·묶음 갈래·쓰기 도구 목록 함수를 앞 원문으로, 기능 이름 tg_send·기록 표 검사 값, 텔레그램 쓰기 호출 기록 줄(내용 없음), 기록 1행.
-- 멈추는 때: tg_send 허용 행이 있거나(먼저 그 행을 지운다), 연결·로그인 중인 세션이 있거나([끊기]로 텔레그램 쪽도 끊은 뒤), 보낸 기록이 한 줄이라도 있으면
--   (보낸 기록은 사용자 자료 — 되돌리기 대신 허용 행을 지워 기능을 끈다). 이미 보낸 텔레그램 글은 되돌릴 수 없다.
-- 다른 표·다른 허용 행·다른 쓰기 기록은 그대로.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261215030000' and name = 'tg_send_db') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_ext(text,jsonb)') and md5(prosrc) = 'ccc370405e80b48b54737f099fffb115') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_ext_tools()') and md5(prosrc) = '24ca9e7f927f62700a42783be35f1c8a') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_write_tools()') and md5(prosrc) = '0f7d9548e731187df5cd190a74522071') <> 1 then
    raise exception 'TG_SEND_DB_ROLLBACK_BLOCKED: migration record or function differs';
  end if;
  if exists (select 1 from public.app_operator_features where feature = 'tg_send') then
    raise exception 'TG_SEND_DB_ROLLBACK_BLOCKED: tg_send allow row exists, delete it first';
  end if;
  if exists (select 1 from public.app_tg_send_sessions where status <> 'off') then
    raise exception 'TG_SEND_DB_ROLLBACK_BLOCKED: a session is connected or logging in, disconnect first';
  end if;
  if exists (select 1 from public.app_tg_sends) then
    raise exception 'TG_SEND_DB_ROLLBACK_BLOCKED: send records exist, turn the feature off instead';
  end if;
end
$$;

create or replace function private.app_mcp_write_ext_tools()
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

create or replace function private.app_mcp_write_ext(p_tool text, p_args jsonb)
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

create or replace function public.app_mcp_write_tools()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return pg_catalog.jsonb_build_object('allowed', coalesce(private.app_mcp_write_check(false) ->> 'status', '') = 'ok');
end
$$;
revoke all on function public.app_mcp_write_tools() from public, anon, service_role;
grant execute on function public.app_mcp_write_tools() to authenticated;

drop function if exists public.app_tg_send_finish(uuid, text, text);
drop function if exists public.app_tg_send_item_done(uuid, text, text, text, bigint);
drop function if exists public.app_tg_send_claim(uuid);
drop function if exists public.app_tg_send_candidates_put(uuid, jsonb);
drop function if exists public.app_tg_send_find_open(uuid);
drop function if exists private.app_tg_send_find_ws(uuid);
drop function if exists public.app_tg_send_session_lost(uuid);
drop function if exists public.app_tg_send_disconnect(uuid);
drop function if exists public.app_tg_send_connect(uuid, text, bigint, text);
drop function if exists public.app_tg_send_login_pending(uuid, text, text);
drop function if exists public.app_tg_send_login_start(uuid);
drop function if exists public.app_tg_send_session_get(uuid);
drop function if exists private.app_tg_send_user_ws(uuid);
drop function if exists public.app_tg_send_login_check();
drop function if exists private.app_tg_send_my_ws();
drop function if exists private.app_mcp_w_tg_sends_list(jsonb);
drop function if exists private.app_mcp_w_tg_send(jsonb);
drop function if exists private.app_mcp_w_tg_find(jsonb);
drop function if exists private.app_tg_w_date(jsonb, text);
drop function if exists private.app_tg_send_enqueue(uuid, text, bigint[]);
drop function if exists private.app_tg_send_ready(uuid, boolean);

drop table if exists public.app_tg_send_items;
drop table if exists public.app_tg_sends;
drop table if exists public.app_tg_send_candidates;
drop table if exists public.app_tg_send_sessions;

delete from public.app_mcp_write_log where kind = 'tg_send' or tool in ('web2_tg_recipients_find', 'web2_tg_send', 'web2_tg_sends_list') or action in ('find', 'send');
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
alter table public.app_operator_features drop constraint app_operator_features_feature_check;
alter table public.app_operator_features add constraint app_operator_features_feature_check
  check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people', 'bargaining'));
delete from supabase_migrations.schema_migrations where version = '20261215030000' and name = 'tg_send_db';
commit;
