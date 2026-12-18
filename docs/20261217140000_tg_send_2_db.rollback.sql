begin;
-- 20261217140000_tg_send_2_db의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표·칸·함수 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 주소록 표·새 함수 서른, 묶음 도구 목록·묶음 갈래·일 잡기 함수를 앞 원문으로, 보낸 일·사람마다 줄·세션 표의 새 칸과 검사 값, 새 도구 호출 기록 줄(내용 없음), 기록 1행.
-- 초안 줄: 열린 초안·안 보냄 초안은 'expired'(사람마다 EXPIRED)로 바꾼 뒤 칸을 지운다(보낸 기록은 그대로 남는다).
-- 멈추는 때: 주소록에 줄이 하나라도 있으면(사용자 자료 — 되돌리기 대신 tg_send 허용 행을 지워 기능을 끈다), 단체방으로 간 줄이 있으면.
-- 이미 보낸 텔레그램 글은 되돌릴 수 없다. 다른 표·다른 허용 행·다른 쓰기 기록은 그대로.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261217140000' and name = 'tg_send_2_db') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_ext(text,jsonb)') and md5(prosrc) = 'a3afe815030992b1fd2412a0f3bd7355') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_write_ext_tools()') and md5(prosrc) = 'a77a7e4ed38f9c0f20064154f531ce47') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_tg_send_claim(uuid)') and md5(prosrc) = 'b30d1a494a6b5e042388a68da0fb2943') <> 1 then
    raise exception 'TG_SEND_2_DB_ROLLBACK_BLOCKED: migration record or function differs';
  end if;
  if exists (select 1 from public.app_tg_contacts) then
    raise exception 'TG_SEND_2_DB_ROLLBACK_BLOCKED: contacts exist, turn the feature off instead';
  end if;
  if exists (select 1 from public.app_tg_send_items where peer_kind <> 'user') then
    raise exception 'TG_SEND_2_DB_ROLLBACK_BLOCKED: group send records exist, turn the feature off instead';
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
  select array['web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set',
               'web2_tg_recipients_find', 'web2_tg_send', 'web2_tg_sends_list']::text[]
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
  elsif p_tool = 'web2_tg_recipients_find' then
    return private.app_mcp_w_tg_find(p_args);
  elsif p_tool = 'web2_tg_send' then
    return private.app_mcp_w_tg_send(p_args);
  elsif p_tool = 'web2_tg_sends_list' then
    return private.app_mcp_w_tg_sends_list(p_args);
  end if;
  raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
end
$$;
revoke all on function private.app_mcp_write_ext(text, jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_write_ext(text, jsonb) to authenticated;

create or replace function public.app_tg_send_claim(p_job uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.app_tg_sends%rowtype;
  v_ct text;
  v_why text;
begin
  select s.* into v_s from public.app_tg_sends s where s.id = p_job for update;
  if v_s.id is null or v_s.status <> 'queued' or v_s.created_at <= pg_catalog.now() - interval '2 minutes' then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if not exists (select 1 from public.app_operator_features f where f.workspace_id = v_s.workspace_id and f.feature = 'tg_send') then
    v_why := 'NOT_ALLOWED';
  else
    select ss.session_ct into v_ct from public.app_tg_send_sessions ss where ss.workspace_id = v_s.workspace_id and ss.status = 'connected';
    if v_ct is null then
      v_why := 'TG_NOT_CONNECTED';
    end if;
  end if;
  if v_why is not null then
    update public.app_tg_send_items i set status = 'skipped', reason = 'TG_NOT_CONNECTED' where i.job_id = v_s.id and i.status = 'queued';
    update public.app_tg_sends s set status = 'stopped', stop_reason = 'TG_NOT_CONNECTED', finished_at = pg_catalog.now() where s.id = v_s.id;
    return pg_catalog.jsonb_build_object('ok', false, 'reason', v_why);
  end if;
  update public.app_tg_sends s set status = 'sending', claimed_at = pg_catalog.now() where s.id = v_s.id;
  return pg_catalog.jsonb_build_object('ok', true, 'job_id', v_s.id, 'workspace_id', v_s.workspace_id, 'text', v_s.text, 'session_ct', v_ct,
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'user_id', i.tg_user_id::text, 'name', i.name,
               'access_hash', (select c.access_hash::text from public.app_tg_send_candidates c
                                where c.workspace_id = v_s.workspace_id and c.tg_user_id = i.tg_user_id order by c.found_at desc limit 1))
               order by i.position)
               from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'queued'), '[]'::jsonb));
end
$$;
revoke all on function public.app_tg_send_claim(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_claim(uuid) to service_role;

drop function if exists public.app_tg_send_preview_put(uuid, jsonb);
drop function if exists public.app_tg_send_draft_open(uuid);
drop function if exists public.app_tg_send_always_set(boolean);
drop function if exists public.app_tg_send_drafts_open();
drop function if exists public.app_tg_send_app_cancel(uuid);
drop function if exists public.app_tg_send_app_confirm(uuid, text);
drop function if exists private.app_tg_send_always_put(uuid, boolean);
drop function if exists private.app_mcp_w_tg_send_cancel(jsonb);
drop function if exists private.app_mcp_w_tg_send_confirm(jsonb);
drop function if exists private.app_mcp_w_tg_send_prepare(jsonb);
drop function if exists private.app_tg_send_cancel_core(uuid, uuid);
drop function if exists private.app_tg_send_confirm_core(uuid, uuid, text, text);
drop function if exists private.app_tg_send_prepare_core(uuid, text, jsonb);
drop function if exists private.app_tg_send_always(uuid);
drop function if exists private.app_tg_send_preview_text(uuid);
drop function if exists private.app_tg_send_drafts_expire(uuid);
drop function if exists private.app_tg_send_hash(uuid);
drop function if exists private.app_mcp_w_tg_contact_trash(jsonb);
drop function if exists private.app_mcp_w_tg_contact_save(jsonb);
drop function if exists private.app_tg_contact_save_core(uuid, jsonb);
drop function if exists private.app_tg_version(text);
drop function if exists private.app_tg_aliases_in(jsonb);
drop function if exists private.app_tg_roles_in(uuid, jsonb);
drop function if exists private.app_mcp_w_tg_contacts_resolve(jsonb);
drop function if exists private.app_tg_contacts_match(uuid, text);
drop function if exists private.app_tg_contact_view(uuid);
drop function if exists private.app_tg_norm(text);
drop table if exists public.app_tg_contacts;
drop function if exists private.app_tg_contacts_touch();
drop function if exists private.app_tg_roles_ok(jsonb);
drop function if exists private.app_tg_aliases_ok(text[]);

update public.app_tg_send_items i set status = 'skipped', reason = 'EXPIRED' where i.status = 'draft' or i.reason = 'CANCELLED';
update public.app_tg_sends s set status = 'expired', stop_reason = 'EXPIRED', finished_at = coalesce(s.finished_at, now()) where s.status in ('draft', 'cancelled');
alter table public.app_tg_sends drop constraint app_tg_sends_draft_check;
alter table public.app_tg_sends drop constraint app_tg_sends_status_check;
alter table public.app_tg_sends add constraint app_tg_sends_status_check check (status in ('queued', 'sending', 'done', 'stopped', 'expired'));
alter table public.app_tg_sends drop constraint app_tg_sends_reason_check;
alter table public.app_tg_sends add constraint app_tg_sends_reason_check check (stop_reason is null or stop_reason in ('TG_BLOCKED', 'TG_NOT_CONNECTED', 'INTERRUPTED', 'EXPIRED', 'STOPPED', 'ERROR'));
alter table public.app_tg_sends drop constraint app_tg_sends_source_check;
alter table public.app_tg_sends add constraint app_tg_sends_source_check check (source = 'claude');
alter table public.app_tg_sends drop column drafted_at, drop column draft_expires_at, drop column content_hash, drop column confirm_level,
  drop column confirm_via, drop column confirmed_at, drop column preview, drop column files;
alter table public.app_tg_send_items drop constraint app_tg_send_items_peer_check;
alter table public.app_tg_send_items drop constraint app_tg_send_items_status_check;
alter table public.app_tg_send_items add constraint app_tg_send_items_status_check check (status in ('queued', 'sent', 'failed', 'skipped'));
alter table public.app_tg_send_items drop constraint app_tg_send_items_reason_check;
alter table public.app_tg_send_items add constraint app_tg_send_items_reason_check check (case status
    when 'queued' then reason is null and sent_at is null and tg_message_id is null
    when 'sent' then reason is null and sent_at is not null and tg_message_id is not null
    when 'failed' then reason in ('PRIVACY', 'GONE', 'CHANGED', 'TG_BLOCKED', 'ERROR') and sent_at is null
    else reason in ('STOPPED', 'DUPLICATE', 'INTERRUPTED', 'EXPIRED', 'TG_NOT_CONNECTED') and sent_at is null end);
alter table public.app_tg_send_items drop column peer_kind, drop column contact_id;
alter table public.app_tg_send_sessions drop column always_app;

delete from public.app_mcp_write_log where kind = 'tg_contact'
   or tool in ('web2_tg_contacts_resolve', 'web2_tg_contact_save', 'web2_tg_contact_trash', 'web2_tg_send_prepare', 'web2_tg_send_confirm', 'web2_tg_send_cancel')
   or action in ('prepare', 'confirm', 'cancel');
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_tool_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_tool_check check (tool in ('web2_record_get', 'web2_note_create', 'web2_note_edit', 'web2_update_create', 'web2_update_edit',
    'web2_trash', 'web2_work_line_add', 'web2_org_record_add', 'web2_org_record_edit', 'web2_business_record_add', 'web2_business_record_edit',
    'web2_attach_file', 'web2_attach_drive_file',
    'web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set',
    'web2_tg_recipients_find', 'web2_tg_send', 'web2_tg_sends_list'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_kind_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_kind_check check (kind in ('note', 'update', 'work', 'org_record', 'business_record',
    'ledger', 'call', 'family_line', 'tg_send'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_action_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_action_check check (action in ('read', 'create', 'edit', 'trash', 'append', 'attach', 'supersede', 'find', 'send'));
delete from supabase_migrations.schema_migrations where version = '20261217140000' and name = 'tg_send_2_db';
commit;
