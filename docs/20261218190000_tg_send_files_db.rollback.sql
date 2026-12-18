begin;
-- 20261218190000_tg_send_files_db의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 함수 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 먼저 Edge tg-send·mcp-read를 첨부 전 판으로 되돌린 뒤 실행한다. 되돌리는 것: 함수 여섯을 앞 원문으로, 새 함수 여섯 삭제, 첨부 칸을 다시 '늘 빈 목록'으로, 기록 1행.
-- 멈추는 때: 첨부가 든 일이 하나라도 있으면(보낸 기록 보존 — 되돌리기 대신 Edge만 앞 판으로 되돌려 첨부를 끈다). 이미 보낸 파일은 되돌릴 수 없다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261218190000' and name = 'tg_send_files_db') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_tg_send_prepare_core(uuid,text,jsonb)') and md5(prosrc) = '577c649e0c83cdddb39c4af24a318e87') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_tg_send_confirm_core(uuid,uuid,text,text)') and md5(prosrc) = '55b96db70d31b63ae9a3261ca973b600') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_tg_send_preview_text(uuid)') and md5(prosrc) = 'ed93212dcfdcb766dbf13121ec47ea0f') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_w_tg_send_prepare(jsonb)') and md5(prosrc) = '13684be39d2fb6b54bf262c621fde49d') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_tg_send_claim(uuid)') and md5(prosrc) = '54e7b79bea001f0505b8fe2a79283f20') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_w_tg_sends_list(jsonb)') and md5(prosrc) = '004d1758b402c11901e03eb8a9035817') <> 1 then
    raise exception 'TG_SEND_FILES_DB_ROLLBACK_BLOCKED: migration record or function differs';
  end if;
  if exists (select 1 from public.app_tg_sends where files <> '[]'::jsonb) then
    raise exception 'TG_SEND_FILES_DB_ROLLBACK_BLOCKED: sends with files exist, roll back the Edge function instead';
  end if;
end
$$;

create or replace function private.app_tg_send_prepare_core(p_ws uuid, p_text text, p_to jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ready text;
  v_n integer := coalesce(pg_catalog.jsonb_array_length(p_to), 0);
  v_pick jsonb;
  v_missing text;
  v_groups integer;
  v_strict boolean;
  v_hash text;
  v_new integer;
  v_today integer;
  v_gtoday integer;
  v_job uuid;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if coalesce((select auth.jwt()) ->> 'client_id', '') = '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ready := private.app_tg_send_ready(p_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_text is null or pg_catalog.char_length(p_text) not between 1 and 4096 or pg_catalog.jsonb_typeof(p_to) is distinct from 'array' or v_n not between 1 and 20
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_to) je(e)
                 where pg_catalog.jsonb_typeof(e) <> 'object'
                    or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(e)) <> 1
                    or not (   (e ? 'contact_id' and pg_catalog.jsonb_typeof(e -> 'contact_id') = 'string'
                                and (e ->> 'contact_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
                            or (e ? 'candidate_user_id' and pg_catalog.jsonb_typeof(e -> 'candidate_user_id') = 'string'
                                and (e ->> 'candidate_user_id') ~ '^[1-9][0-9]{0,15}$'))) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  delete from public.app_tg_send_candidates c where c.workspace_id = p_ws and c.found_at < pg_catalog.now() - interval '60 minutes';
  -- 받는 곳 풀기: 주소록 줄(지우지 않음·아이디 있음) / 후보(같은 사람이 주소록에 있으면 그 줄로).
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('o', x.o, 'ok', r.peer_id is not null, 'raw', coalesce(x.e ->> 'contact_id', x.e ->> 'candidate_user_id'),
           'kind', r.peer_kind, 'peer', r.peer_id, 'name', r.name, 'username', r.username, 'contact', r.contact_id, 'trusted', coalesce(r.trusted, false)) order by x.o)
    into v_pick
    from pg_catalog.jsonb_array_elements(p_to) with ordinality x(e, o)
    left join lateral (
      select c.peer_kind, c.peer_id, c.name, c.tg_username username, c.id contact_id, c.trusted_at <= pg_catalog.now() trusted
        from public.app_tg_contacts c
       where x.e ? 'contact_id' and c.id::text = (x.e ->> 'contact_id') and c.workspace_id = p_ws and c.deleted_at is null and c.peer_id is not null
      union all
      select 'user', d.tg_user_id, coalesce(k.name, pg_catalog.left(d.name, 128)), d.username, k.id, coalesce(k.trusted_at <= pg_catalog.now(), false)
        from (select c.* from public.app_tg_send_candidates c
               where x.e ? 'candidate_user_id' and c.workspace_id = p_ws and c.tg_user_id::text = (x.e ->> 'candidate_user_id')
                 and c.found_at > pg_catalog.now() - interval '60 minutes'
               order by c.found_at desc limit 1) d
        left join public.app_tg_contacts k on k.workspace_id = p_ws and k.peer_kind = 'user' and k.peer_id = d.tg_user_id and k.deleted_at is null
    ) r on true;
  select pg_catalog.string_agg(e ->> 'raw', ',' order by (e ->> 'o')::integer) into v_missing
    from pg_catalog.jsonb_array_elements(v_pick) je(e) where not (e ->> 'ok')::boolean;
  if v_missing is not null then
    raise exception using errcode = 'PT403', message = 'NOT_CONFIRMED', detail = v_missing;
  end if;
  if (select pg_catalog.count(distinct (e ->> 'kind') || ':' || (e ->> 'peer')) from pg_catalog.jsonb_array_elements(v_pick) je(e)) <> v_n then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select pg_catalog.count(*) filter (where e ->> 'kind' <> 'user'),
         bool_or(e ->> 'kind' <> 'user' or not (e ->> 'trusted')::boolean)
    into v_groups, v_strict
    from pg_catalog.jsonb_array_elements(v_pick) je(e);
  -- 단체방은 한 초안에 하나만, 사람과 섞지 않음(설계 4절).
  if v_groups > 0 and v_n <> 1 then
    raise exception using errcode = '22023', message = 'BAD_INPUT', detail = 'GROUP_ALONE';
  end if;
  v_strict := v_strict or v_n > 5 or private.app_tg_send_always(p_ws);
  -- 열린 초안은 하나: 옛 초안은 안 보냄(cancelled). 지난 초안은 expired.
  perform private.app_tg_send_drafts_expire(p_ws);
  update public.app_tg_send_items i set status = 'skipped', reason = 'CANCELLED'
    from public.app_tg_sends s where i.job_id = s.id and s.workspace_id = p_ws and s.status = 'draft' and i.status = 'draft';
  update public.app_tg_sends s set status = 'cancelled', stop_reason = 'CANCELLED', finished_at = pg_catalog.now()
   where s.workspace_id = p_ws and s.status = 'draft';
  -- 같은 글·같은 곳 10분 안(줄 섬·보냄)은 미리 뺀다. 모두 겹치면 초안을 만들지 않는다.
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_text, 'UTF8')), 'hex');
  select pg_catalog.jsonb_agg(e || pg_catalog.jsonb_build_object('dup', exists (
           select 1 from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
            where s.workspace_id = p_ws and s.text_hash = v_hash and i.tg_user_id = (e ->> 'peer')::bigint and i.peer_kind = e ->> 'kind'
              and i.status in ('queued', 'sent') and s.created_at > pg_catalog.now() - interval '10 minutes')) order by (e ->> 'o')::integer)
    into v_pick from pg_catalog.jsonb_array_elements(v_pick) je(e);
  select pg_catalog.count(*) filter (where not (e ->> 'dup')::boolean) into v_new from pg_catalog.jsonb_array_elements(v_pick) je(e);
  if v_new = 0 then
    raise exception using errcode = 'PT409', message = 'DUPLICATE';
  end if;
  -- 하루(서울 날짜) 50통·단체방 10통을 미리 셈(확인 때 다시 셈).
  select pg_catalog.count(*), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_today, v_gtoday
    from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
   where s.workspace_id = p_ws and s.created_at >= v_day_start and i.status in ('queued', 'sent', 'failed');
  if v_today + v_new > 50 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT';
  end if;
  if v_groups > 0 and v_gtoday + v_groups > 10 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT', detail = 'GROUP';
  end if;
  insert into public.app_tg_sends(workspace_id, text, text_hash, recipient_count, status, drafted_at, draft_expires_at, content_hash, confirm_level)
  values (p_ws, p_text, v_hash, v_n, 'draft', pg_catalog.now(), pg_catalog.now() + interval '10 minutes', pg_catalog.repeat('0', 64),
          case when v_strict then 'strict' else 'normal' end)
  returning id into v_job;
  begin
    insert into public.app_tg_send_items(job_id, workspace_id, position, tg_user_id, peer_kind, contact_id, name, username, status, reason)
    select v_job, p_ws, (e ->> 'o')::integer, (e ->> 'peer')::bigint, e ->> 'kind', (e ->> 'contact')::uuid, pg_catalog.left(e ->> 'name', 128),
           case when (e ->> 'username') ~ '^[A-Za-z0-9_]{4,32}$' then e ->> 'username' end,
           case when (e ->> 'dup')::boolean then 'skipped' else 'draft' end, case when (e ->> 'dup')::boolean then 'DUPLICATE' end
      from pg_catalog.jsonb_array_elements(v_pick) je(e);
  exception when check_violation then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end;
  update public.app_tg_sends s set content_hash = private.app_tg_send_hash(v_job) where s.id = v_job;
  return (select pg_catalog.jsonb_build_object('draft_id', s.id, 'content_hash', s.content_hash, 'confirm_level', s.confirm_level,
            'expires_at', s.draft_expires_at, 'preview_text', private.app_tg_send_preview_text(s.id),
            'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'peer_kind', i.peer_kind, 'id_tail', pg_catalog.right(i.tg_user_id::text, 4),
                             'name', i.name, 'contact_id', i.contact_id, 'status', i.status, 'reason', i.reason) order by i.position)
                             from public.app_tg_send_items i where i.job_id = s.id))
            from public.app_tg_sends s where s.id = v_job);
end
$$;
revoke all on function private.app_tg_send_prepare_core(uuid, text, jsonb) from public, anon, service_role;
grant execute on function private.app_tg_send_prepare_core(uuid, text, jsonb) to authenticated;

create or replace function private.app_mcp_w_tg_send_prepare(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_text text;
  v_r jsonb;
begin
  perform private.app_mcp_w_keys(p_args, array['text', 'to']);
  v_ws := private.app_mcp_write_gate('web2_tg_send_prepare');
  v_text := private.app_mcp_w_text(p_args, 'text', 4096, true);
  if v_text is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_r := private.app_tg_send_prepare_core(v_ws, v_text, p_args -> 'to');
  perform private.app_mcp_write_note(v_ws, 'web2_tg_send_prepare', 'tg_send', (v_r ->> 'draft_id')::uuid, null, 'prepare', null,
    pg_catalog.jsonb_array_length(v_r -> 'recipients'), pg_catalog.char_length(v_text), null);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_send', 'action', 'prepare') || v_r);
end
$$;
revoke all on function private.app_mcp_w_tg_send_prepare(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_send_prepare(jsonb) to authenticated;

create or replace function private.app_tg_send_confirm_core(p_ws uuid, p_job uuid, p_hash text, p_via text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delegated boolean := coalesce((select auth.jwt()) ->> 'client_id', '') <> '';
  v_s public.app_tg_sends%rowtype;
  v_ready text;
  v_new integer;
  v_today integer;
  v_gtoday integer;
  v_groups integer;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if (select auth.uid()) is null or p_via is null or (p_via = 'chat') <> v_delegated or p_via not in ('chat', 'app') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ready := private.app_tg_send_ready(p_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_job is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select s.* into v_s from public.app_tg_sends s where s.id = p_job and s.workspace_id = p_ws for update;
  if v_s.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_s.status <> 'draft' then
    raise exception using errcode = 'PT409', message = case when v_s.status = 'expired' and v_s.drafted_at is not null then 'DRAFT_EXPIRED'
                                                             when v_s.status = 'cancelled' then 'DRAFT_CANCELLED' else 'DRAFT_USED' end;
  end if;
  if v_s.draft_expires_at <= pg_catalog.now() then
    perform private.app_tg_send_drafts_expire(p_ws);
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'DRAFT_EXPIRED');
  end if;
  if p_hash <> v_s.content_hash or private.app_tg_send_hash(v_s.id) <> v_s.content_hash then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  if p_via = 'chat' and (v_s.confirm_level <> 'normal' or private.app_tg_send_always(p_ws)) then
    raise exception using errcode = 'PT403', message = 'NEEDS_APP_CONFIRM';
  end if;
  -- 오래된 일 정리(1단계 줄 세우기와 같은 규칙) 뒤 보내는 중 하나.
  update public.app_tg_send_items i
     set status = 'skipped', reason = case s.status when 'queued' then 'EXPIRED' else 'INTERRUPTED' end
    from public.app_tg_sends s
   where i.job_id = s.id and s.workspace_id = p_ws and i.status = 'queued'
     and ((s.status = 'queued' and s.created_at < pg_catalog.now() - interval '2 minutes')
       or (s.status = 'sending' and s.claimed_at < pg_catalog.now() - interval '10 minutes'));
  update public.app_tg_sends s
     set status = case s.status when 'queued' then 'expired' else 'stopped' end,
         stop_reason = case s.status when 'queued' then 'EXPIRED' else 'INTERRUPTED' end,
         finished_at = pg_catalog.now()
   where s.workspace_id = p_ws
     and ((s.status = 'queued' and s.created_at < pg_catalog.now() - interval '2 minutes')
       or (s.status = 'sending' and s.claimed_at < pg_catalog.now() - interval '10 minutes'));
  if exists (select 1 from public.app_tg_sends s where s.workspace_id = p_ws and s.status in ('queued', 'sending')) then
    raise exception using errcode = 'PT409', message = 'BUSY';
  end if;
  -- 초안 뒤에 같은 글이 나간 곳은 뺀다.
  update public.app_tg_send_items i set status = 'skipped', reason = 'DUPLICATE'
   where i.job_id = v_s.id and i.status = 'draft'
     and exists (select 1 from public.app_tg_send_items j join public.app_tg_sends s on s.id = j.job_id
                  where s.workspace_id = p_ws and s.id <> v_s.id and s.text_hash = v_s.text_hash and j.tg_user_id = i.tg_user_id and j.peer_kind = i.peer_kind
                    and j.status in ('queued', 'sent') and s.created_at > pg_catalog.now() - interval '10 minutes');
  select pg_catalog.count(*), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_new, v_groups
    from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'draft';
  if v_new = 0 then
    raise exception using errcode = 'PT409', message = 'DUPLICATE';
  end if;
  select pg_catalog.count(*), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_today, v_gtoday
    from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
   where s.workspace_id = p_ws and s.created_at >= v_day_start and i.status in ('queued', 'sent', 'failed');
  if v_today + v_new > 50 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT';
  end if;
  if v_groups > 0 and v_gtoday + v_groups > 10 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT', detail = 'GROUP';
  end if;
  -- 줄 세움: created_at은 '줄 선 시각'(1단계 잡기 2분 규칙이 그대로 돈다), 초안 시각은 drafted_at.
  update public.app_tg_send_items i set status = 'queued' where i.job_id = v_s.id and i.status = 'draft';
  update public.app_tg_sends s
     set status = 'queued', created_at = pg_catalog.now(), confirmed_at = pg_catalog.now(), confirm_via = p_via
   where s.id = v_s.id;
  update public.app_tg_contacts c set send_count = c.send_count + 1, last_sent_at = pg_catalog.now()
   where c.workspace_id = p_ws and c.id in (select i.contact_id from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'queued' and i.contact_id is not null);
  return pg_catalog.jsonb_build_object('ok', true, 'job_id', v_s.id, 'confirm_via', p_via,
    'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'peer_kind', i.peer_kind, 'name', i.name, 'username', i.username,
                     'status', case i.status when 'queued' then 'sending' else i.status end, 'reason', i.reason) order by i.position)
                     from public.app_tg_send_items i where i.job_id = v_s.id));
end
$$;
revoke all on function private.app_tg_send_confirm_core(uuid, uuid, text, text) from public, anon, service_role;
grant execute on function private.app_tg_send_confirm_core(uuid, uuid, text, text) to authenticated;

create or replace function private.app_tg_send_preview_text(p_job uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select '텔레그램에서는 이렇게 보입니다' || pg_catalog.chr(10)
      || '받는 곳(' || (select pg_catalog.count(*) from public.app_tg_send_items i where i.job_id = s.id and i.status = 'draft') || '):' || pg_catalog.chr(10)
      || coalesce((select pg_catalog.string_agg('- ' || case when i.peer_kind = 'user' then '' else '[단체방] ' end || i.name
                     || coalesce(' · ' || (select pg_catalog.string_agg(coalesce(o.name || ' ', '') || coalesce(e ->> 'title', ''), ', ')
                                             from public.app_tg_contacts c cross join lateral pg_catalog.jsonb_array_elements(c.roles) je(e)
                                             left join public.app_suborganizations o on o.workspace_id = c.workspace_id and o.id::text = (e ->> 'org_id')
                                            where c.id = i.contact_id and (e ->> 'until') is null), '')
                     || coalesce(' · ' || (p.e ->> 'member_count') || '명', '')
                     || ' (텔레그램: ' || pg_catalog.regexp_replace(coalesce(p.e ->> 'tg_name', i.name), '[\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]', '', 'g')
                     || ' · …' || pg_catalog.right(i.tg_user_id::text, 4) || ')'
                     || case when c2.id is null then ' — 주소록에 없음' when c2.trusted_at > pg_catalog.now() then ' — 주소록 새 줄(24시간 안)' else '' end,
                     pg_catalog.chr(10) order by i.position)
                     from public.app_tg_send_items i
                     left join public.app_tg_contacts c2 on c2.id = i.contact_id and c2.workspace_id = i.workspace_id and c2.deleted_at is null
                     left join lateral (select e from pg_catalog.jsonb_array_elements(coalesce(s.preview -> 'recipients', '[]'::jsonb)) je(e)
                                         where e ->> 'item_id' = i.id::text limit 1) p on true
                    where i.job_id = s.id and i.status = 'draft'), '')
      || coalesce(pg_catalog.chr(10) || '(10분 안에 같은 글을 받은 ' || nullif((select pg_catalog.count(*) from public.app_tg_send_items i
                    where i.job_id = s.id and i.status = 'skipped' and i.reason = 'DUPLICATE'), 0) || '명은 뺍니다)', '')
      || pg_catalog.chr(10) || '────────' || pg_catalog.chr(10) || s.text || pg_catalog.chr(10) || '────────' || pg_catalog.chr(10)
      || case s.confirm_level when 'strict' then '확인: WORK ON+ → 텔레그램 보내기 → 보낼 글 확인에서 [보내기]를 눌러야 보내집니다(대화의 "예"로는 보내지 않음).'
                              else '확인: 사용자가 "예"라고 하면 보냅니다(10분 안, 한 번만).' end
    from public.app_tg_sends s
   where s.id = p_job
$$;
revoke all on function private.app_tg_send_preview_text(uuid) from public, anon, service_role;
grant execute on function private.app_tg_send_preview_text(uuid) to authenticated;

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
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'user_id', i.tg_user_id::text, 'peer_kind', i.peer_kind, 'name', i.name,
               'access_hash', coalesce((select c.access_hash::text from public.app_tg_contacts c where c.id = i.contact_id and c.workspace_id = v_s.workspace_id),
                                       (select c.access_hash::text from public.app_tg_send_candidates c
                                         where c.workspace_id = v_s.workspace_id and c.tg_user_id = i.tg_user_id order by c.found_at desc limit 1)))
               order by i.position)
               from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'queued'), '[]'::jsonb));
end
$$;
revoke all on function public.app_tg_send_claim(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_claim(uuid) to service_role;

create or replace function private.app_mcp_w_tg_sends_list(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_ready text;
  v_job uuid;
  v_q text;
  v_from date;
  v_to date;
  v_page integer := 1;
  v_rows jsonb;
  v_more boolean;
begin
  perform private.app_mcp_w_keys(p_args, array['job_id', 'query', 'from', 'to', 'page']);
  v_ws := private.app_mcp_write_gate('web2_tg_sends_list');
  v_ready := private.app_tg_send_ready(v_ws, false);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_args ? 'job_id' then
    v_job := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'job_id', 36, false));
    if v_job is null or p_args ?| array['query', 'from', 'to', 'page'] then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
  end if;
  v_q := private.app_mcp_w_text(p_args, 'query', 64, false);
  v_from := private.app_tg_w_date(p_args, 'from');
  v_to := private.app_tg_w_date(p_args, 'to');
  if p_args ? 'page' then
    if pg_catalog.jsonb_typeof(p_args -> 'page') <> 'number' or (p_args ->> 'page') !~ '^[1-9][0-9]?$' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_page := (p_args ->> 'page')::integer;
  end if;
  if v_from is not null and v_to is not null and v_from > v_to then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  with picked as (
    select s.* from public.app_tg_sends s
     where s.workspace_id = v_ws
       and (v_job is null or s.id = v_job)
       and (v_q is null or pg_catalog.strpos(pg_catalog.lower(s.text), pg_catalog.lower(v_q)) > 0)
       and (v_from is null or (s.created_at at time zone 'Asia/Seoul')::date >= v_from)
       and (v_to is null or (s.created_at at time zone 'Asia/Seoul')::date <= v_to)
     order by s.created_at desc, s.id
     limit 21 offset (v_page - 1) * 20)
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'job_id', p.id, 'created_at', p.created_at, 'status', p.status, 'stop_reason', p.stop_reason,
           'text', case when v_job is null then pg_catalog.left(p.text, 300) else p.text end, 'text_chars', pg_catalog.char_length(p.text),
           'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('user_id', i.tg_user_id::text, 'name', i.name, 'username', i.username,
                            'status', i.status, 'reason', i.reason, 'detail', i.reason_detail, 'sent_at', i.sent_at) order by i.position)
                            from public.app_tg_send_items i where i.job_id = p.id and i.workspace_id = v_ws))
           order by p.created_at desc, p.id) filter (where p.rn <= 20), '[]'::jsonb),
         pg_catalog.count(*) > 20
    into v_rows, v_more
    from (select picked.*, pg_catalog.row_number() over (order by picked.created_at desc, picked.id) rn from picked) p;
  if v_job is not null and pg_catalog.jsonb_array_length(v_rows) = 0 then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  perform private.app_mcp_write_note(v_ws, 'web2_tg_sends_list', 'tg_send', v_job, null, 'read', null, null, null, null);
  return pg_catalog.jsonb_build_object('untrusted_text', true, 'records', v_rows, 'page', v_page, 'has_more', v_more);
end
$$;
revoke all on function private.app_mcp_w_tg_sends_list(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_sends_list(jsonb) to authenticated;

alter table public.app_tg_sends drop constraint app_tg_sends_text_check;
alter table public.app_tg_sends add constraint app_tg_sends_text_check check (char_length(text) between 1 and 4096);
alter table public.app_tg_sends drop constraint app_tg_sends_draft_check;
alter table public.app_tg_sends add constraint app_tg_sends_draft_check check (
  (content_hash is null or content_hash ~ '^[0-9a-f]{64}$')
  and (confirm_level is null or confirm_level in ('normal', 'strict'))
  and (confirm_via is null or confirm_via in ('chat', 'app'))
  and (status <> 'draft' or (drafted_at is not null and draft_expires_at is not null and content_hash is not null and confirm_level is not null
                              and confirm_via is null and confirmed_at is null))
  and ((confirm_via is null) = (confirmed_at is null))
  and pg_catalog.jsonb_typeof(files) = 'array' and pg_catalog.jsonb_array_length(files) = 0
  and (preview is null or (pg_catalog.jsonb_typeof(preview) = 'object' and pg_catalog.octet_length(preview::text) <= 20000)));

drop function public.app_tg_send_files_put(uuid,jsonb);
drop function private.app_tg_send_prepare_files(uuid,text,jsonb,integer);
drop function private.app_tg_file_size(jsonb);
drop function private.app_tg_send_units(text,jsonb);
drop function private.app_tg_files_pending(jsonb);
drop function private.app_tg_files_ok(jsonb);
delete from supabase_migrations.schema_migrations where version = '20261218190000' and name = 'tg_send_files_db';
commit;
