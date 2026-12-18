begin;
-- LEDGER 1단계 ⓑ 함수·확인일 트리거 (요청 #4696, 설계 docs/design/ledger-commitment-auto.md 4·5·6·7·8절, 부록 A2.3·A3·A4.1). 20261218110000_ledger_commitment_cols 바로 뒤.
-- 옛 Edge(ai-assist)가 보내는 묶음 모양을 그대로 받는다. 새 길(대체·주제·할 일·정리)은 2·3번 PR의 Edge가 쓰기 전까지 아무도 부르지 않는다.
--
-- 바로 달라지는 것은 둘뿐이다:
--   · 확인일 트리거: 기다리는 약속에 확인일이 비어 있으면 생긴 날 + 14일을 넣고 follow_up_basis='auto'. 말한 기한은 'stated'. (기존 줄은 건드리지 않음)
--   · Claude 연결의 원장 고치기(ledger_supersede): 근거 줄·확인일 종류·사건 결과를 새 기록으로 옮겨 적는다(그동안 근거 줄이 빠졌음).
-- 같은 서명으로 다시 만드는 함수 5개: app_auto_ledger_insert·begin·record·undo, app_mcp_w_ledger_supersede.
-- 새 함수: public 3(app_auto_ledger_undo_change 약속 하나 되돌리기, app_ledger_tidy_begin·app_ledger_tidy 한 번 정리) + private 8(도우미·트리거).
-- 권한: 모두 SECURITY INVOKER·search_path 빈칸·authenticated만 실행(트리거 함수는 아무도 직접 실행 못 함). 표 권한·정책·RLS 변경 없음. 지우는 것은 되돌리기에서
--   그 실행이 더한 근거 줄·연결 줄뿐(앞 판과 같음). 한 번 정리는 허용 표 ledger_tidy_dry·ledger_tidy가 켜진 작업공간만 — 이 파일은 켜지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261218110100')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261218110000' and name = 'ledger_commitment_cols') <> 1
     or to_regclass('public.app_ledger_task_outbox') is null
     or to_regclass('public.app_mcp_write_log') is null
     or to_regprocedure('private.app_workspace_has_feature(uuid,text)') is null
     or to_regprocedure('public.app_auto_ledger_undo_change(uuid)') is not null
     or to_regprocedure('public.app_ledger_tidy_begin(uuid,boolean)') is not null
     or to_regprocedure('public.app_ledger_tidy(uuid,jsonb)') is not null
     or to_regprocedure('private.app_ledger_follow_up_default()') is not null
     or exists (select 1 from pg_trigger where tgrelid = to_regclass('public.app_ledger_records') and tgname = 'app_ledger_records_follow_up')
     -- 다시 만들 함수 다섯이 저장소의 앞 판 본문 그대로다(다른 판이 끼어 있으면 멈춤). undo의 둘째 값은 짝 rollback이 되살린 판.
     or (select count(*) from pg_proc where not prosecdef and proconfig = array['search_path=""']
          and coalesce(proacl::text, '') !~ '(^|[{,])(anon|service_role)?=' and has_function_privilege('authenticated', oid, 'execute') and (
            (oid = to_regprocedure('private.app_auto_ledger_insert(uuid,text,text,text,jsonb)') and md5(prosrc) = '79dfe8356864a05dae8faace58448130')
            or (oid = to_regprocedure('public.app_auto_ledger_begin(uuid)') and md5(prosrc) = '60e59c5c210d3b1e10bcee93d0525b73')
            or (oid = to_regprocedure('public.app_auto_ledger_record(uuid,jsonb)') and md5(prosrc) = '49bceed3815e02d13e302497797a5f1d')
            or (oid = to_regprocedure('public.app_auto_ledger_undo(uuid)') and md5(prosrc) in ('87b27a5c153348c4d9203cfeb2bf4a62', '0fb6065809e65d5a0c221b58c9582bdd'))
            or (oid = to_regprocedure('private.app_mcp_w_ledger_supersede(jsonb)') and md5(prosrc) = 'c3025720d7e9342f91ccd5bd7fc17687'))) <> 5 then
    raise exception 'LEDGER_COMMITMENT_FNS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 확인일 트리거(설계 A4.1): 자동 기록·Claude 연결·수정 요청이 모두 이 한 곳을 지난다.
-- 생긴 날 = 끝난 날(date_end) → 약속한 날(date_start) → 원장에 들어온 날. 그 날 + 14일이 이미 지났으면 들어온 날 + 14일.
create function private.app_ledger_follow_up_default()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_today date := (pg_catalog.now() at time zone 'Asia/Seoul')::date;
begin
  if new.kind = 'commitment' then
    if new.follow_up_on is not null then
      new.follow_up_basis := coalesce(new.follow_up_basis, 'stated');
    elsif new.commitment_status = 'waiting' then
      new.follow_up_on := coalesce(new.date_end, new.date_start, v_today) + 14;
      if new.follow_up_on < v_today then
        new.follow_up_on := v_today + 14;
      end if;
      new.follow_up_basis := 'auto';
    else
      new.follow_up_basis := null;
    end if;
  end if;
  return new;
end
$$;

-- 사용자가 이 기록(또는 이 기록이 대체한 앞 기록)을 마지막으로 직접 넣거나 고치거나 되돌린 때. 없으면 빈 값.
create function private.app_ledger_user_touched_at(p_record_id uuid)
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  with recursive chain(id, n) as (
    select p_record_id, 0
    union
    select x.id, c.n + 1 from public.app_ledger_records x join chain c on x.superseded_by = c.id where c.n < 50
  )
  select pg_catalog.max(t.at) from (
    select ch.created_at as at from public.app_ledger_record_changes ch join chain c on ch.record_id = c.id
      where ch.route = 'correction' or ch.action = 'restored'
    union all
    select l.called_at from public.app_mcp_write_log l join chain c on l.target_id = c.id
      where l.kind = 'ledger' and l.action <> 'read' and l.undone_at is null) t
$$;

-- 이 실행이 끝난 뒤 다른 손이 이 기록을 바꿨나. 이미 되돌린 실행이 남긴 자국은 세지 않는다(최근 것부터 차례로 되돌릴 수 있게).
create function private.app_ledger_touched_after(p_record_id uuid, p_run_id uuid, p_since timestamptz)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  with later as (
    select coalesce(a.status = 'undone', false) or coalesce(f.status = 'undone', false) as gone
      from public.app_ledger_record_changes c
      left join public.app_ledger_auto_runs a on a.id = c.run_id
      left join public.app_ledger_fix_requests f on f.id = c.fix_request_id
     where c.record_id = p_record_id and c.created_at > p_since and c.run_id is distinct from p_run_id
       and not (c.action = 'classified' and c.detail ? 'tidy') -- 한 번 정리가 '봤음'만 표시한 줄
  )
  select exists (select 1 from later where not gone)
    or exists (select 1 from public.app_mcp_write_log l
         where l.kind = 'ledger' and l.target_id = p_record_id and l.action <> 'read' and l.undone_at is null and l.called_at > p_since)
    or (not exists (select 1 from later where gone)
      and exists (select 1 from public.app_ledger_audit a
         where a.target_table = 'records' and a.target_id = p_record_id and a.event = 'row_update' and a.created_at > p_since))
$$;

-- 근거 줄 하나: 언제·누가·어디서·그때 한 말(locator). 개인정보 모양이 든 칸은 비운다(한 줄 때문에 실행 전체가 취소되지 않게). 이미 있으면 빈 값.
create function private.app_ledger_add_line(p_workspace_id uuid, p_record_id uuid, p_source_id uuid, p_item jsonb)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_line uuid;
  v_locator text := coalesce(p_item ->> 'locator', '');
  v_by text := nullif(pg_catalog.btrim(coalesce(p_item ->> 'said_by', '')), '');
  v_where text := nullif(pg_catalog.btrim(coalesce(p_item ->> 'said_where', '')), '');
begin
  if private.app_auto_ledger_personal(v_locator) then v_locator := ''; end if;
  if private.app_auto_ledger_personal(v_by) then v_by := null; end if;
  if private.app_auto_ledger_personal(v_where) then v_where := null; end if;
  insert into public.app_ledger_record_sources (workspace_id, record_id, source_id, locator, said_on, said_by, said_where)
  values (p_workspace_id, p_record_id, p_source_id, v_locator, nullif(p_item ->> 'said_on', '')::date, v_by, v_where)
  on conflict on constraint app_ledger_record_sources_key do nothing
  returning id into v_line;
  return v_line;
end
$$;

-- 옛 기록의 근거 줄을 새 기록으로 옮겨 적는다(옛 줄은 그대로). 새로 생긴 줄 번호를 돌려준다.
create function private.app_ledger_copy_lines(p_workspace_id uuid, p_from uuid, p_to uuid)
returns setof uuid
language sql
volatile
security invoker
set search_path = ''
as $$
  insert into public.app_ledger_record_sources (workspace_id, record_id, source_id, locator, note, said_on, said_by, said_where)
  select s.workspace_id, p_to, s.source_id, s.locator, s.note, s.said_on, s.said_by, s.said_where
    from public.app_ledger_record_sources s
   where s.workspace_id = p_workspace_id and s.record_id = p_from
  on conflict on constraint app_ledger_record_sources_key do nothing
  returning id
$$;

-- 할 일로 보낼 줄 하나. 결과: added / exists(이미 보낼 줄이 있거나 보냄) / cancelled(사용자가 취소한 줄이라 다시 만들지 않음) / dropped(재료가 아님·개인정보) / capped(하루 5건 넘음).
create function private.app_ledger_task_add(p_workspace_id uuid, p_run_id uuid, p_record_id uuid, p_item jsonb)
returns text
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_kind text := p_item -> 'source' ->> 'kind';
  v_title text := pg_catalog.btrim(coalesce(p_item ->> 'title', ''));
  v_quote text := pg_catalog.btrim(coalesce(p_item ->> 'quote', ''));
  v_party text := nullif(pg_catalog.btrim(coalesce(p_item ->> 'counterparty', '')), '');
  v_key text := pg_catalog.lower(pg_catalog.regexp_replace(v_title, '[[:space:]]+', ' ', 'g'));
  v_sid uuid := (p_item -> 'source' ->> 'id')::uuid;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date::timestamp at time zone 'Asia/Seoul');
  v_status text;
begin
  if v_sid is null or v_kind is null or v_kind not in ('basket', 'note', 'work', 'meeting', 'org_update', 'project_update')
     or pg_catalog.char_length(v_title) not between 1 and 300 or pg_catalog.char_length(v_quote) not between 1 and 300
     or pg_catalog.char_length(coalesce(v_party, '')) > 200
     or pg_catalog.concat(v_title, v_quote, v_party) ~ '[[:cntrl:]]'
     or private.app_auto_ledger_personal(pg_catalog.concat_ws(' ', v_title, v_quote, v_party)) then
    return 'dropped';
  end if;
  select o.status into v_status from public.app_ledger_task_outbox o
    where o.workspace_id = p_workspace_id and o.source_kind = v_kind and o.source_id = v_sid and o.title_key = v_key;
  if v_status is not null then
    return case when v_status = 'cancelled' then 'cancelled' else 'exists' end;
  end if;
  if (select pg_catalog.count(*) from public.app_ledger_task_outbox o where o.workspace_id = p_workspace_id and o.created_at >= v_day_start) >= 5 then
    return 'capped';
  end if;
  insert into public.app_ledger_task_outbox (workspace_id, run_id, record_id, source_kind, source_id, title, title_key, counterparty, due_on, quote)
  values (p_workspace_id, p_run_id, p_record_id, v_kind, v_sid, v_title, v_key, v_party, nullif(p_item ->> 'due_on', '')::date, v_quote);
  return 'added';
end
$$;

-- 약속 하나를 '대체됨 + 고친 새 기록'으로(설계 A3). 항목: {op:'replace', target, effect: changed|fulfilled|cancelled, set?: {title, summary, follow_up_on},
--   source, locator(근거 문장, 꼭), said_on, said_by, said_where, sensitivity?, needs_check?: 참거짓}. p_written = 그 글을 쓴 때.
-- 조건에 안 맞으면 바꾸지 않고 근거 줄만 더한다(held). 대상이 없거나 약속이 아니거나 이미 끝난 기록이면 건너뛴다(skipped). 반환 {result, id}.
create function private.app_auto_ledger_replace(p_workspace_id uuid, p_run_id uuid, p_item jsonb, p_written timestamptz)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  old public.app_ledger_records%rowtype;
  v_effect text := p_item ->> 'effect';
  v_set jsonb := coalesce(p_item -> 'set', '{}'::jsonb);
  v_src jsonb := p_item -> 'source';
  v_source uuid;
  v_line uuid;
  v_day date;
  v_last date;
  v_user timestamptz;
  v_hold boolean;
  v_title text;
  v_summary text;
  v_follow date;
  v_basis text;
  v_rec jsonb;
  v_new jsonb;
  v_new_id uuid;
  v_today date := (pg_catalog.now() at time zone 'Asia/Seoul')::date;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date::timestamp at time zone 'Asia/Seoul');
begin
  if exists (select 1 from pg_catalog.jsonb_object_keys(p_item) k where k not in (
       'op', 'target', 'effect', 'set', 'source', 'locator', 'said_on', 'said_by', 'said_where', 'sensitivity', 'needs_check'))
     or v_effect is null or v_effect not in ('changed', 'fulfilled', 'cancelled')
     or pg_catalog.jsonb_typeof(v_set) <> 'object'
     or exists (select 1 from pg_catalog.jsonb_object_keys(v_set) k where k not in ('title', 'summary', 'follow_up_on'))
     or (v_effect <> 'changed' and v_set <> '{}'::jsonb)
     or coalesce(p_item ->> 'sensitivity', 'S1') not in ('S0', 'S1', 'S2')
     or pg_catalog.jsonb_typeof(coalesce(p_item -> 'needs_check', 'false'::jsonb)) <> 'boolean' then
    raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: replace';
  end if;
  select * into old from public.app_ledger_records x
    where x.workspace_id = p_workspace_id and x.ledger_id = (p_item ->> 'target') for update;
  -- 이번 실행이 방금 고친 약속을 또 가리키면 새 기록에 근거만 더한다(한 실행에서 한 약속은 한 번만).
  if old.id is not null and old.validity = 'superseded' and exists (select 1 from public.app_ledger_record_changes c
       where c.record_id = old.id and c.run_id = p_run_id and c.action = 'replaced') then
    select * into old from public.app_ledger_records x where x.workspace_id = p_workspace_id and x.id = old.superseded_by for update;
    v_hold := true;
  end if;
  if old.id is null or old.kind <> 'commitment' or old.validity not in ('current', 'needs_check') then
    return pg_catalog.jsonb_build_object('result', 'skipped');
  end if;

  v_source := private.app_auto_ledger_source(p_workspace_id, v_src);
  select coalesce((v_src ->> 'source_date')::date, s.source_date) into v_day from public.app_ledger_sources s where s.id = v_source;
  select pg_catalog.max(s.source_date) into v_last
    from public.app_ledger_record_sources l join public.app_ledger_sources s on s.id = l.source_id where l.record_id = old.id;
  v_user := private.app_ledger_user_touched_at(old.id);

  v_title := old.title;
  v_summary := old.summary;
  v_follow := old.follow_up_on;
  v_basis := old.follow_up_basis;
  if v_effect = 'changed' then
    v_title := coalesce(nullif(pg_catalog.btrim(coalesce(v_set ->> 'title', '')), ''), v_title);
    v_summary := coalesce(nullif(v_set ->> 'summary', ''), v_summary);
    if v_set ? 'follow_up_on' then
      if coalesce(v_set ->> 'follow_up_on', '') <> '' then
        v_follow := (v_set ->> 'follow_up_on')::date;
        v_basis := 'stated';
      else
        -- 미뤘지만 새 기한이 없음: 글 날짜 + 14일(이미 지났으면 오늘 + 14일), 저절로 붙인 것으로.
        v_follow := case when v_day + 14 < v_today then v_today + 14 else v_day + 14 end;
        v_basis := 'auto';
      end if;
    end if;
  end if;

  v_hold := coalesce(v_hold, false)
    or old.commitment_status <> 'waiting'
    or coalesce(pg_catalog.btrim(p_item ->> 'locator'), '') = ''
    or coalesce(v_src ->> 'kind', '') = 'calendar_ref'
    or v_day is null
    or coalesce(v_day < v_last, false)
    or (v_user is not null and (p_written is null or p_written <= v_user))
    or (v_effect = 'changed' and (v_title, v_summary, v_follow) is not distinct from (old.title, old.summary, old.follow_up_on))
    or private.app_auto_ledger_personal(pg_catalog.concat_ws(' ', v_title, v_summary, old.counterparty, old.note, old.date_note))
    or (select pg_catalog.count(*) from public.app_ledger_record_changes c
          where c.workspace_id = p_workspace_id and c.run_id = p_run_id and c.action = 'replaced') >= 5
    or (select pg_catalog.count(*) from public.app_ledger_record_changes c
          where c.workspace_id = p_workspace_id and c.route = 'auto' and c.action = 'replaced' and c.detail ? 'effect' and c.created_at >= v_day_start) >= 10;
  if v_hold then
    v_line := private.app_ledger_add_line(p_workspace_id, old.id, v_source, p_item);
    if v_line is not null then
      perform private.app_auto_ledger_log(p_workspace_id, old.id, 'source_added', 'auto', p_run_id, null, 'record_sources', v_line, '', '{}'::jsonb, null);
    end if;
    return pg_catalog.jsonb_build_object('result', 'held', 'id', old.id, 'added', v_line is not null);
  end if;

  select pg_catalog.jsonb_object_agg(k.key, k.value) into v_rec from pg_catalog.jsonb_each(pg_catalog.to_jsonb(old)) k
    where k.key in ('scope', 'topic_id', 'importance', 'confidence', 'verification', 'date_start', 'date_end', 'date_precision', 'date_note',
      'counterparty', 'note');
  v_rec := v_rec || pg_catalog.jsonb_build_object('summary', v_summary, 'follow_up_on', v_follow, 'follow_up_basis', v_basis,
    'commitment_status', case when v_effect = 'changed' then 'waiting' else v_effect end,
    'validity', case when coalesce(v_src ->> 'kind', '') = 'call' or coalesce((p_item ->> 'needs_check')::boolean, false) then 'needs_check' else 'current' end);
  v_new := private.app_auto_ledger_insert(p_workspace_id, 'commitment', v_title,
    greatest(old.sensitivity, coalesce(p_item ->> 'sensitivity', old.sensitivity)), v_rec);
  v_new_id := (v_new ->> 'id')::uuid;
  perform private.app_ledger_copy_lines(p_workspace_id, old.id, v_new_id);
  perform private.app_ledger_add_line(p_workspace_id, v_new_id, v_source, p_item);
  insert into public.app_ledger_links (workspace_id, record_id, target_record_id, target_organization_id, target_project_id, target_meeting_id, relation, note)
    select l.workspace_id, v_new_id, l.target_record_id, l.target_organization_id, l.target_project_id, l.target_meeting_id, l.relation, l.note
      from public.app_ledger_links l where l.record_id = old.id and l.workspace_id = p_workspace_id;
  update public.app_ledger_records
    set validity = 'superseded', superseded_by = v_new_id,
        supersede_reason = case v_effect when 'changed' then '새 기록에서 내용·기한이 바뀜' when 'fulfilled' then '새 기록에서 지켜짐' else '새 기록에서 하지 않기로 함' end
    where id = old.id and workspace_id = p_workspace_id and validity in ('current', 'needs_check');
  perform private.app_auto_ledger_log(p_workspace_id, v_new_id, 'created', 'auto', p_run_id, null, null, null, '',
    pg_catalog.jsonb_build_object('replaces', old.ledger_id, 'replaces_id', old.id, 'effect', v_effect), null);
  perform private.app_auto_ledger_log(p_workspace_id, old.id, 'replaced', 'auto', p_run_id, null, null, null, '',
    pg_catalog.jsonb_build_object('prev_validity', old.validity, 'prev_supersede_reason', old.supersede_reason,
      'replaced_by', v_new ->> 'ledger_id', 'replaced_by_id', v_new_id, 'effect', v_effect), null);
  return pg_catalog.jsonb_build_object('result', 'replaced', 'id', v_new_id);
end
$$;

-- 기록 하나 만들기(앞 판 + follow_up_basis·event_turn 두 칸).
create or replace function private.app_auto_ledger_insert(p_workspace_id uuid, p_kind text, p_title text, p_sensitivity text, p_rec jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_topic uuid;
  v_id uuid;
  v_ledger text;
begin
  if p_kind is null or p_kind not in ('event', 'change', 'decision', 'evidence', 'commitment')
     or p_sensitivity is null or p_sensitivity not in ('S0', 'S1', 'S2')
     or coalesce(pg_catalog.btrim(p_title), '') = ''
     or p_rec is null or pg_catalog.jsonb_typeof(p_rec) <> 'object'
     or exists (select 1 from pg_catalog.jsonb_object_keys(p_rec) k where k not in (
       'summary', 'scope', 'topic', 'topic_id', 'importance', 'validity', 'confidence', 'verification', 'date_start', 'date_end',
       'date_precision', 'date_note', 'event_status', 'decision_type', 'decision_reason', 'evidence_type', 'counterparty',
       'commitment_status', 'follow_up_on', 'follow_up_basis', 'event_turn', 'note'))
     or coalesce(p_rec ->> 'validity', 'current') not in ('current', 'needs_check', 'fulfilled') then
    raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: record';
  end if;
  if private.app_auto_ledger_personal(pg_catalog.concat_ws(' ', p_title, p_rec ->> 'summary', p_rec ->> 'decision_reason',
       p_rec ->> 'counterparty', p_rec ->> 'note', p_rec ->> 'date_note')) then
    raise exception using errcode = '22023', message = 'LEDGER_AUTO_PERSONAL: record';
  end if;
  if (p_rec ->> 'topic') is not null then
    select t.id into v_topic from public.app_ledger_topics t
      where t.workspace_id = p_workspace_id and t.ledger_id = (p_rec ->> 'topic');
    if v_topic is null then
      raise exception using errcode = '23503', message = 'LEDGER_AUTO_BROKEN_REF: topic ' || (p_rec ->> 'topic');
    end if;
  elsif (p_rec ->> 'topic_id') is not null then
    select t.id into v_topic from public.app_ledger_topics t
      where t.workspace_id = p_workspace_id and t.id = (p_rec ->> 'topic_id')::uuid;
    if v_topic is null then
      raise exception using errcode = '23503', message = 'LEDGER_AUTO_BROKEN_REF: topic';
    end if;
  end if;
  insert into public.app_ledger_records (workspace_id, kind, title, summary, scope, topic_id, sensitivity, importance, validity,
    confidence, verification, date_start, date_end, date_precision, date_note, event_status, decision_type, decision_reason,
    evidence_type, counterparty, commitment_status, follow_up_on, follow_up_basis, event_turn, note)
  values (p_workspace_id, p_kind, p_title, coalesce(p_rec ->> 'summary', ''), coalesce(p_rec ->> 'scope', 'work'), v_topic,
    p_sensitivity, coalesce(p_rec ->> 'importance', 'normal'), coalesce(p_rec ->> 'validity', 'current'),
    p_rec ->> 'confidence', p_rec ->> 'verification', (p_rec ->> 'date_start')::date, (p_rec ->> 'date_end')::date,
    coalesce(p_rec ->> 'date_precision', case when (p_rec ->> 'date_start') is null then 'unknown' else 'day' end),
    coalesce(p_rec ->> 'date_note', ''),
    case when p_kind = 'event' then coalesce(p_rec ->> 'event_status', 'tracking') else p_rec ->> 'event_status' end,
    p_rec ->> 'decision_type', p_rec ->> 'decision_reason', p_rec ->> 'evidence_type', p_rec ->> 'counterparty',
    case when p_kind = 'commitment' then coalesce(p_rec ->> 'commitment_status', 'waiting') else p_rec ->> 'commitment_status' end,
    nullif(p_rec ->> 'follow_up_on', '')::date, nullif(p_rec ->> 'follow_up_basis', ''), nullif(p_rec ->> 'event_turn', ''), coalesce(p_rec ->> 'note', ''))
  returning id, ledger_id into v_id, v_ledger;
  return pg_catalog.jsonb_build_object('id', v_id, 'ledger_id', v_ledger);
end
$$;

-- 자동 기록 시작(앞 판 그대로, 하루 16회·처음 실행 판정에서 한 번 정리 실행을 세지 않음).
create or replace function public.app_auto_ledger_begin(p_workspace_id uuid)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date::timestamp at time zone 'Asia/Seoul');
  v_runs integer;
  v_run uuid;
  v_last timestamptz;
  v_any boolean;
begin
  if p_workspace_id is null or not private.app_is_workspace_owner(p_workspace_id) then
    raise exception using errcode = '42501', message = 'LEDGER_AUTO_NOT_OWNER';
  end if;
  update public.app_ledger_auto_runs
    set status = 'failed', finished_at = pg_catalog.now(), fail_code = 'LEDGER_AUTO_STALE'
    where workspace_id = p_workspace_id and status = 'running' and started_at < pg_catalog.now() - interval '2 minutes';
  select pg_catalog.count(*) into v_runs from public.app_ledger_auto_runs r
    where r.workspace_id = p_workspace_id and r.run_kind = 'record' and r.started_at >= v_day_start
      and not (r.status = 'failed' and r.tokens_in = 0 and r.tokens_out = 0);
  if v_runs >= 16 then
    raise exception using errcode = '54000', message = 'LEDGER_AUTO_DAILY_LIMIT';
  end if;
  begin
    insert into public.app_ledger_auto_runs (workspace_id) values (p_workspace_id) returning id into v_run;
  exception
    when unique_violation then
      raise exception using errcode = '55006', message = 'LEDGER_AUTO_BUSY';
  end;
  select pg_catalog.max(r.finished_at) filter (where r.status = 'done'), pg_catalog.bool_or(r.status in ('done', 'undone'))
    into v_last, v_any from public.app_ledger_auto_runs r where r.workspace_id = p_workspace_id and r.run_kind = 'record' and r.id <> v_run;
  return pg_catalog.jsonb_build_object('run_id', v_run, 'started_at', pg_catalog.now(), 'first_run', not coalesce(v_any, false),
    'last_done_at', v_last);
end
$$;

-- 자동 기록 넣기(앞 판을 넓힘, 옛 묶음 모양 그대로 받음). 새로 받는 것:
--   sources[].written_at(글을 쓴 때, 없어도 됨) / 새 기록 종류 evidence / 결정·약속·근거의 belongs_to·belongs_to_item(사건·변화) / said_on·said_by·said_where
--   {op:'add_source', target_item: 앞 항목 번호} / {op:'replace', ...}(private.app_auto_ledger_replace 주석) / our_tasks[{title, counterparty, due_on, quote, source}]
--   counts{이름: 숫자}(Edge가 세는 잘린 수 등). 주제는 앞 판부터 record.topic(주제 ID)으로 받는다.
create or replace function public.app_auto_ledger_record(p_run_id uuid, p_batch jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  r public.app_ledger_auto_runs%rowtype;
  v_item jsonb;
  v_idx integer;
  v_src jsonb;
  v_op text;
  v_kind text;
  v_keys text[] := '{}';
  v_by_item uuid[] := '{}';
  v_kinds text[] := '{}';
  v_rec jsonb;
  v_rid uuid;
  v_target uuid;
  v_target_kind text;
  v_source uuid;
  v_line uuid;
  v_link jsonb;
  v_t_org uuid;
  v_t_project uuid;
  v_t_meeting uuid;
  v_dedup text;
  v_n integer;
  v_today text := pg_catalog.to_char((pg_catalog.now() at time zone 'Asia/Seoul')::date, 'YYYY-MM-DD');
  v_new integer := 0;
  v_changes integer := 0;
  v_added integer := 0;
  v_flag integer := 0;
  v_skip integer := 0;
  v_seen integer := 0;
  v_excluded integer;
  v_tin integer;
  v_tout integer;
  v_msg text;
  v_state text;
  v_constraint text;
  v_code text;
  v_written timestamptz;
  v_res jsonb;
  v_task text;
  v_replaced integer := 0;
  v_held integer := 0;
  v_attached integer := 0;
  v_unlinked integer := 0;
  v_tasks integer := 0;
  v_tasks_dropped integer := 0;
  v_counts jsonb;
begin
  select * into r from public.app_ledger_auto_runs where id = p_run_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'LEDGER_AUTO_RUN_NOT_FOUND';
  end if;
  if not private.app_is_workspace_owner(r.workspace_id) then
    raise exception using errcode = '42501', message = 'LEDGER_AUTO_NOT_OWNER';
  end if;
  if r.status <> 'running' or r.run_kind <> 'record' then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_RUN_NOT_RUNNING';
  end if;

  begin
    if p_batch is null or pg_catalog.jsonb_typeof(p_batch) <> 'object' or octet_length(p_batch::text) > 400000
       or exists (select 1 from pg_catalog.jsonb_object_keys(p_batch) k
         where k not in ('sources', 'items', 'needs_check', 'our_tasks', 'counts', 'excluded', 'tokens_in', 'tokens_out'))
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'sources', '[]'::jsonb)) <> 'array'
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'items', '[]'::jsonb)) <> 'array'
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'needs_check', '[]'::jsonb)) <> 'array'
       or pg_catalog.jsonb_array_length(coalesce(p_batch -> 'sources', '[]'::jsonb)) > 200
       or pg_catalog.jsonb_array_length(coalesce(p_batch -> 'items', '[]'::jsonb)) > 100
       or pg_catalog.jsonb_array_length(coalesce(p_batch -> 'needs_check', '[]'::jsonb)) > 50
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'our_tasks', '[]'::jsonb)) <> 'array'
       or pg_catalog.jsonb_array_length(coalesce(p_batch -> 'our_tasks', '[]'::jsonb)) > 20
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'counts', '{}'::jsonb)) <> 'object' then
      raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_BATCH: shape';
    end if;
    v_excluded := coalesce((p_batch ->> 'excluded')::integer, 0);
    v_tin := coalesce((p_batch ->> 'tokens_in')::integer, 0);
    v_tout := coalesce((p_batch ->> 'tokens_out')::integer, 0);

    -- 본 원문 목록(같은 원문이 두 번 있으면 거절).
    for v_src in select e from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'sources', '[]'::jsonb)) e loop
      if pg_catalog.jsonb_typeof(v_src) <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(v_src) k where k not in ('kind', 'id', 'updated_at', 'written_at'))
         or (v_src ->> 'kind') is null or not private.app_auto_ledger_source_kind_ok(v_src ->> 'kind')
         or (v_src ->> 'id') is null or (v_src ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or (v_src ->> 'updated_at') is null
         or (v_src ->> 'kind') || ':' || pg_catalog.lower(v_src ->> 'id') = any (v_keys) then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_BATCH: sources';
      end if;
      v_keys := v_keys || ((v_src ->> 'kind') || ':' || pg_catalog.lower(v_src ->> 'id'));
      perform (v_src ->> 'updated_at')::timestamptz, (v_src ->> 'written_at')::timestamptz;
    end loop;

    -- 항목: 새 기록 / 근거 추가 / 약속 고치기(대체됨 + 새 기록).
    for v_item, v_idx in select e, o::integer from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'items', '[]'::jsonb))
      with ordinality as t(e, o) order by o loop
      v_by_item[v_idx] := null;
      v_kinds[v_idx] := null;
      if pg_catalog.jsonb_typeof(v_item) <> 'object' then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: shape';
      end if;
      v_op := v_item ->> 'op';
      v_src := v_item -> 'source';
      if v_op is null or v_op not in ('new', 'add_source', 'replace') or v_src is null or pg_catalog.jsonb_typeof(v_src) <> 'object'
         or ((v_src ? 'ledger_id') is false and ((v_src ->> 'kind') || ':' || pg_catalog.lower(coalesce(v_src ->> 'id', ''))) <> all (v_keys)) then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: source not in this batch';
      end if;

      if v_op = 'replace' then
        if v_src ? 'ledger_id' then
          raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: replace source';
        end if;
        -- 그 글을 쓴 때: 보낸 written_at과 고친 때 가운데 이른 쪽(옛 글을 손봤다고 새 글이 되지 않게).
        select least((e ->> 'written_at')::timestamptz, (e ->> 'updated_at')::timestamptz) into v_written
          from pg_catalog.jsonb_array_elements(p_batch -> 'sources') e
          where (e ->> 'kind') = (v_src ->> 'kind') and pg_catalog.lower(e ->> 'id') = pg_catalog.lower(v_src ->> 'id');
        v_res := private.app_auto_ledger_replace(r.workspace_id, r.id, v_item, v_written);
        if v_res ->> 'result' = 'skipped' then
          v_skip := v_skip + 1;
        else
          v_by_item[v_idx] := (v_res ->> 'id')::uuid;
          v_kinds[v_idx] := 'commitment';
          if v_res ->> 'result' = 'replaced' then
            v_replaced := v_replaced + 1;
          else
            v_held := v_held + 1;
            if (v_res ->> 'added')::boolean then
              v_added := v_added + 1;
            end if;
          end if;
        end if;
        continue;
      end if;

      if v_op = 'add_source' then
        if exists (select 1 from pg_catalog.jsonb_object_keys(v_item) k where k not in (
             'op', 'target', 'target_item', 'source', 'locator', 'said_on', 'said_by', 'said_where'))
           or ((v_item ? 'target') and (v_item ? 'target_item')) then
          raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: add_source keys';
        end if;
        v_target := null;
        if v_item ? 'target_item' then
          -- 같은 묶음 앞 항목이 만든(또는 고친) 기록에 붙인다. 앞 항목이 건너뛰어졌으면 이 항목도 건너뛴다.
          v_n := (v_item ->> 'target_item')::integer;
          if v_n is null or v_n < 1 or v_n >= v_idx then
            raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: target_item';
          end if;
          v_target := v_by_item[v_n];
          if v_target is null then
            v_skip := v_skip + 1;
            continue;
          end if;
        else
          select x.id into v_target from public.app_ledger_records x
            where x.workspace_id = r.workspace_id and x.ledger_id = (v_item ->> 'target') and x.validity in ('current', 'needs_check', 'fulfilled');
        end if;
        if v_target is null then
          raise exception using errcode = '23503', message = 'LEDGER_AUTO_BROKEN_REF: target ' || coalesce(v_item ->> 'target', '?');
        end if;
        v_source := private.app_auto_ledger_source(r.workspace_id, v_src);
        v_line := private.app_ledger_add_line(r.workspace_id, v_target, v_source, v_item);
        if v_line is not null then
          perform private.app_auto_ledger_log(r.workspace_id, v_target, 'source_added', 'auto', r.id, null, 'record_sources', v_line, '', '{}'::jsonb, null);
          v_added := v_added + 1;
        else
          v_skip := v_skip + 1;
        end if;
        v_line := null;
        continue;
      end if;

      -- 새 기록
      if exists (select 1 from pg_catalog.jsonb_object_keys(v_item) k where k not in (
           'op', 'kind', 'title', 'sensitivity', 'dedup_key', 'record', 'source', 'locator', 'said_on', 'said_by', 'said_where',
           'belongs_to', 'belongs_to_item', 'links')) then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: new keys';
      end if;
      v_kind := v_item ->> 'kind';
      v_dedup := v_item ->> 'dedup_key';
      v_rec := coalesce(v_item -> 'record', '{}'::jsonb);
      if v_kind is null or v_kind not in ('event', 'change', 'decision', 'evidence', 'commitment')
         or v_dedup is null or pg_catalog.char_length(v_dedup) not between 1 and 300 or v_dedup ~ '[[:cntrl:]]'
         or ((v_item ? 'belongs_to') and (v_item ? 'belongs_to_item'))
         or ((v_item ? 'belongs_to' or v_item ? 'belongs_to_item') and v_kind = 'event')
         or (v_kind = 'change' and not (v_item ? 'belongs_to' or v_item ? 'belongs_to_item'))
         or pg_catalog.jsonb_typeof(coalesce(v_item -> 'links', '[]'::jsonb)) <> 'array'
         or pg_catalog.jsonb_array_length(coalesce(v_item -> 'links', '[]'::jsonb)) > 10 then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: new';
      end if;
      -- 중복 1겹: 같은 열쇠의 자동 기록이 이미 있으면 건너뜀(DB 유일 색인이 한 번 더 막는다).
      if exists (select 1 from public.app_ledger_record_changes c where c.workspace_id = r.workspace_id and c.dedup_key = v_dedup) then
        v_skip := v_skip + 1;
        -- 뒤 항목이 이 머리·약속을 가리킬 수 있으므로, 이미 있는 기록이 살아 있으면 그것을 가리키게 한다.
        select x.id, x.kind into v_rid, v_target_kind
          from public.app_ledger_record_changes c join public.app_ledger_records x on x.id = c.record_id
          where c.workspace_id = r.workspace_id and c.dedup_key = v_dedup and x.validity in ('current', 'needs_check', 'fulfilled');
        v_by_item[v_idx] := v_rid;
        v_kinds[v_idx] := v_target_kind;
        continue;
      end if;
      -- 매달 머리: 변화는 사건에만(꼭 있어야 함), 결정·약속·근거는 사건·변화에(없으면 매달지 않고 넣는다).
      v_target := null;
      if v_item ? 'belongs_to' then
        select x.id into v_target from public.app_ledger_records x
          where x.workspace_id = r.workspace_id and x.ledger_id = (v_item ->> 'belongs_to')
            and (x.kind = 'event' or (v_kind <> 'change' and x.kind = 'change'))
            and x.validity in ('current', 'needs_check');
      elsif v_item ? 'belongs_to_item' then
        v_n := (v_item ->> 'belongs_to_item')::integer;
        if v_n >= 1 and v_n < v_idx and (v_kinds[v_n] = 'event' or (v_kind <> 'change' and v_kinds[v_n] = 'change')) then
          v_target := v_by_item[v_n];
        end if;
      end if;
      if v_kind = 'change' and v_target is null then
        raise exception using errcode = '23503', message = 'LEDGER_AUTO_BROKEN_REF: belongs_to';
      end if;

      v_rec := private.app_auto_ledger_insert(r.workspace_id, v_kind, v_item ->> 'title', coalesce(v_item ->> 'sensitivity', 'S1'), v_rec);
      v_rid := (v_rec ->> 'id')::uuid;
      v_by_item[v_idx] := v_rid;
      v_kinds[v_idx] := v_kind;
      v_source := private.app_auto_ledger_source(r.workspace_id, v_src);
      perform private.app_ledger_add_line(r.workspace_id, v_rid, v_source, v_item);
      if v_target is not null then
        insert into public.app_ledger_links (workspace_id, record_id, target_record_id, relation)
        values (r.workspace_id, v_rid, v_target, 'belongs_to');
        if v_kind = 'change' then
          v_changes := v_changes + 1;
        else
          v_attached := v_attached + 1;
        end if;
      elsif v_item ? 'belongs_to' or v_item ? 'belongs_to_item' then
        v_unlinked := v_unlinked + 1;
      end if;
      for v_link in select e from pg_catalog.jsonb_array_elements(coalesce(v_item -> 'links', '[]'::jsonb)) e loop
        v_t_org := null; v_t_project := null; v_t_meeting := null;
        if pg_catalog.jsonb_typeof(v_link) <> 'object'
           or exists (select 1 from pg_catalog.jsonb_object_keys(v_link) k where k not in (
             'target_organization', 'target_project_id', 'target_meeting_id', 'relation', 'note'))
           or pg_catalog.num_nonnulls(v_link ->> 'target_organization', v_link ->> 'target_project_id', v_link ->> 'target_meeting_id') <> 1 then
          raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: links';
        end if;
        if v_link ? 'target_organization' then
          select o.id into v_t_org from public.app_ledger_organizations o
            where o.workspace_id = r.workspace_id and o.ledger_id = (v_link ->> 'target_organization');
          if v_t_org is null then
            raise exception using errcode = '23503', message = 'LEDGER_AUTO_BROKEN_REF: organization ' || (v_link ->> 'target_organization');
          end if;
        elsif v_link ? 'target_project_id' then
          v_t_project := (v_link ->> 'target_project_id')::uuid;
        else
          v_t_meeting := (v_link ->> 'target_meeting_id')::uuid;
        end if;
        insert into public.app_ledger_links (workspace_id, record_id, target_organization_id, target_project_id, target_meeting_id, relation, note)
        values (r.workspace_id, v_rid, v_t_org, v_t_project, v_t_meeting,
          coalesce(v_link ->> 'relation', case when v_t_org is not null then 'reference' else 'related' end), coalesce(v_link ->> 'note', ''))
        on conflict on constraint app_ledger_links_unique do nothing;
      end loop;
      perform private.app_auto_ledger_log(r.workspace_id, v_rid, 'created', 'auto', r.id, null, null, null, '', '{}'::jsonb, v_dedup);
      v_new := v_new + 1;
      if coalesce(v_item -> 'record' ->> 'validity', 'current') = 'needs_check' then
        v_flag := v_flag + 1;
      end if;
    end loop;

    -- 원문이 바뀌어 이미 뽑은 내용이 틀려진 기록: 현재유효만 '확인필요'로 바꾼다.
    for v_item in select e from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'needs_check', '[]'::jsonb)) e loop
      if pg_catalog.jsonb_typeof(v_item) <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(v_item) k where k not in ('record')) or (v_item ->> 'record') is null then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: needs_check';
      end if;
      v_rid := null;
      update public.app_ledger_records set validity = 'needs_check'
        where workspace_id = r.workspace_id and ledger_id = (v_item ->> 'record') and validity = 'current'
        returning id into v_rid;
      if v_rid is null then
        v_skip := v_skip + 1;
      else
        perform private.app_auto_ledger_log(r.workspace_id, v_rid, 'needs_check', 'auto', r.id, null, null, null,
          '원문이 바뀌어 확인필요 · ' || v_today, pg_catalog.jsonb_build_object('prev_validity', 'current'), null);
        v_flag := v_flag + 1;
      end if;
    end loop;

    -- 우리 쪽 약속 → 할 일로 보낼 줄(설계 7절). 이번에 본 글에서 나온 것만. 통화·캘린더에서 나온 것·하루 5건 넘는 것은 버리고 수만 남긴다.
    for v_item in select e from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'our_tasks', '[]'::jsonb)) e loop
      if pg_catalog.jsonb_typeof(v_item) <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(v_item) k where k not in ('title', 'counterparty', 'due_on', 'quote', 'source'))
         or pg_catalog.jsonb_typeof(v_item -> 'source') is distinct from 'object'
         or coalesce((v_item -> 'source' ->> 'kind') || ':' || pg_catalog.lower(v_item -> 'source' ->> 'id'), '') <> all (v_keys) then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: our_tasks';
      end if;
      v_task := private.app_ledger_task_add(r.workspace_id, r.id, null, v_item);
      if v_task = 'added' then
        v_tasks := v_tasks + 1;
      elsif v_task = 'exists' then
        v_skip := v_skip + 1;
      else
        v_tasks_dropped := v_tasks_dropped + 1;
      end if;
    end loop;

    -- 원문별 처리 표(본 원문 전부): 새로 보거나 다시 본 때의 updated_at과 이 실행을 적는다.
    for v_src in select e from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'sources', '[]'::jsonb)) e loop
      insert into public.app_ledger_auto_sources (workspace_id, source_kind, source_id, seen_updated_at, last_run_id)
      values (r.workspace_id, v_src ->> 'kind', (v_src ->> 'id')::uuid, (v_src ->> 'updated_at')::timestamptz, r.id)
      on conflict (workspace_id, source_kind, source_id)
      do update set seen_updated_at = excluded.seen_updated_at, last_run_id = excluded.last_run_id, seen_at = pg_catalog.now()
      where public.app_ledger_auto_sources.workspace_id = excluded.workspace_id;
      v_seen := v_seen + 1;
    end loop;

    v_counts := coalesce(p_batch -> 'counts', '{}'::jsonb) || pg_catalog.jsonb_build_object('replaced', v_replaced, 'held', v_held,
      'attached', v_attached, 'unlinked', v_unlinked, 'tasks', v_tasks, 'tasks_dropped', v_tasks_dropped);
    update public.app_ledger_auto_runs
      set status = 'done', counts = v_counts, finished_at = pg_catalog.now(), sources_seen = v_seen, records_new = v_new, changes_linked = v_changes,
          sources_added = v_added, needs_check = v_flag, skipped = v_skip, excluded = v_excluded, tokens_in = v_tin, tokens_out = v_tout
      where id = r.id and status = 'running';
    return pg_catalog.jsonb_build_object('ok', true, 'run_id', r.id, 'sources_seen', v_seen, 'records_new', v_new,
      'changes_linked', v_changes, 'sources_added', v_added, 'needs_check', v_flag, 'skipped', v_skip, 'excluded', v_excluded,
      'replaced', v_replaced, 'held', v_held, 'attached', v_attached, 'tasks', v_tasks, 'tasks_dropped', v_tasks_dropped);
  exception
    when others then
      get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate, v_constraint = constraint_name;
      v_code := coalesce(pg_catalog."substring"(v_msg, '^(LEDGER_[A-Z0-9_]+)'),
        case when v_state like '22%' or v_state like '23%' then 'LEDGER_AUTO_BAD_RECORD' else 'LEDGER_AUTO_ERROR' end);
      update public.app_ledger_auto_runs
        set status = 'failed', finished_at = pg_catalog.now(), fail_code = v_code,
            tokens_in = case when p_batch ->> 'tokens_in' ~ '^[0-9]{1,9}$' then least((p_batch ->> 'tokens_in')::bigint, 100000000)::integer else 0 end,
            tokens_out = case when p_batch ->> 'tokens_out' ~ '^[0-9]{1,9}$' then least((p_batch ->> 'tokens_out')::bigint, 100000000)::integer else 0 end
        where id = p_run_id and status = 'running';
      return pg_catalog.jsonb_build_object('ok', false, 'run_id', p_run_id, 'error', v_code, 'constraint', nullif(v_constraint, ''));
  end;
end
$$;

-- 자동 실행 하나 되돌리기(앞 판을 넓힘). 만든 기록 폐기 · 대체됨/폐기/확인필요 원래대로 · 더한 근거 줄·연결 줄 떼기 · 붙인 주제 비우기 · 아직 안 보낸 할 일 줄 취소.
-- 기록은 지우지 않는다. 그 실행 뒤에 사용자나 다른 (되돌리지 않은) 실행이 그 기록을 또 바꿨으면 아무것도 바꾸지 않고 거절한다 → 최근 것부터 차례로 되돌린다.
-- 이미 약속 하나 되돌리기(app_auto_ledger_undo_change)로 푼 짝은 건너뛴다.
create or replace function public.app_auto_ledger_undo(p_run_id uuid)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  r public.app_ledger_auto_runs%rowtype;
  v_created uuid[];
  v_back uuid[];
  v_flagged uuid[];
  v_lines uuid[];
  v_links uuid[];
  v_retired integer := 0;
  v_unlinked integer := 0;
  v_links_off integer := 0;
  v_restored integer := 0;
  v_revived integer := 0;
  v_topics integer := 0;
  v_tasks integer := 0;
  v_n integer;
  v_ch record;
  v_today text := pg_catalog.to_char((pg_catalog.now() at time zone 'Asia/Seoul')::date, 'YYYY-MM-DD');
  v_id uuid;
begin
  select * into r from public.app_ledger_auto_runs where id = p_run_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'LEDGER_AUTO_UNDO_NOT_FOUND';
  end if;
  if not private.app_is_workspace_owner(r.workspace_id) then
    raise exception using errcode = '42501', message = 'LEDGER_AUTO_NOT_OWNER';
  end if;
  if r.status <> 'done' then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_NOT_DONE: only a finished run can be undone';
  end if;
  -- 만든 기록(약속 하나 되돌리기로 이미 폐기한 것 제외), 대체됨·폐기로 바꾼 기록(이미 살린 것 제외), 확인필요로 바꾼 기록, 더한 줄.
  select coalesce(pg_catalog.array_agg(c.record_id), '{}') into v_created from public.app_ledger_record_changes c
    where c.workspace_id = r.workspace_id and c.run_id = r.id and c.action = 'created'
      and not exists (select 1 from public.app_ledger_record_changes u where u.record_id = c.record_id and u.run_id = r.id and u.action = 'retired' and u.detail ? 'undo');
  select coalesce(pg_catalog.array_agg(c.record_id), '{}') into v_back from public.app_ledger_record_changes c
    where c.workspace_id = r.workspace_id and c.run_id = r.id and c.action in ('replaced', 'retired') and not c.detail ? 'undo'
      and not exists (select 1 from public.app_ledger_record_changes u where u.record_id = c.record_id and u.run_id = r.id and u.action = 'restored');
  select coalesce(pg_catalog.array_agg(c.record_id), '{}') into v_flagged from public.app_ledger_record_changes c
    where c.workspace_id = r.workspace_id and c.run_id = r.id and c.action = 'needs_check' and c.record_id <> all (v_back);
  select coalesce(pg_catalog.array_agg(c.line_id), '{}') into v_lines from public.app_ledger_record_changes c
    where c.workspace_id = r.workspace_id and c.run_id = r.id and c.line_table = 'record_sources';
  select coalesce(pg_catalog.array_agg(c.line_id), '{}') into v_links from public.app_ledger_record_changes c
    where c.workspace_id = r.workspace_id and c.run_id = r.id and c.line_table = 'links';

  if exists (select 1 from pg_catalog.unnest(v_created || v_back || v_flagged) t(id) where private.app_ledger_touched_after(t.id, r.id, r.finished_at)) then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_CHANGED: a record of this run was changed afterwards';
  end if;
  if exists (select 1 from public.app_ledger_links l join public.app_ledger_records x on x.id = l.record_id
       where l.target_record_id = any (v_created) and l.record_id <> all (v_created) and l.id <> all (v_links) and x.validity in ('current', 'needs_check', 'fulfilled'))
     or exists (select 1 from public.app_ledger_records x where x.superseded_by = any (v_created) and x.id <> all (v_back))
     or exists (select 1 from public.app_ledger_candidates x where x.workspace_id = r.workspace_id
         and (x.target_record_id = any (v_created) or x.result_record_id = any (v_created))) then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_REFERENCED: another record, request or candidate points to a record of this run';
  end if;
  -- 이 실행 뒤에 더한 줄이 고쳐졌거나 지워졌으면 거절(같은 거래에서 남은 감사 기록은 created_at이 실행 끝과 같아 제외).
  if exists (select 1 from public.app_ledger_audit a
       where a.workspace_id = r.workspace_id and a.created_at > r.finished_at
         and ((a.target_table = 'record_sources' and a.target_id = any (v_lines)) or (a.target_table = 'links' and a.target_id = any (v_links)))) then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_CHANGED: a line of this run was edited afterwards';
  end if;

  insert into public.app_ledger_audit (workspace_id, event, target_table, target_id, detail)
  values (r.workspace_id, 'note', 'auto_runs', r.id, pg_catalog.jsonb_build_object('action', 'auto_undo',
    'records', pg_catalog.cardinality(v_created), 'restored', pg_catalog.cardinality(v_back)));

  delete from public.app_ledger_record_sources where id = any (v_lines) and workspace_id = r.workspace_id;
  get diagnostics v_unlinked = row_count;
  delete from public.app_ledger_links where id = any (v_links) and workspace_id = r.workspace_id;
  get diagnostics v_links_off = row_count;

  -- 대체됨·폐기를 먼저 풀고(대체 CHECK가 짝을 요구), 그다음 확인필요·주제, 마지막에 이 실행이 만든 기록을 폐기한다.
  for v_ch in select c.record_id, c.action, c.detail from public.app_ledger_record_changes c
      where c.workspace_id = r.workspace_id and c.run_id = r.id and c.record_id = any (v_back) and c.action in ('replaced', 'retired') loop
    update public.app_ledger_records x
      set validity = v_ch.detail ->> 'prev_validity', superseded_by = null,
          supersede_reason = case when v_ch.action = 'replaced' then v_ch.detail ->> 'prev_supersede_reason' else x.supersede_reason end
      where x.id = v_ch.record_id and x.workspace_id = r.workspace_id
        and ((v_ch.action = 'replaced' and x.validity = 'superseded' and x.superseded_by = (v_ch.detail ->> 'replaced_by_id')::uuid)
          or (v_ch.action = 'retired' and x.validity = 'retired'));
    get diagnostics v_n = row_count;
    if v_n = 1 then
      v_revived := v_revived + 1;
      perform private.app_auto_ledger_log(r.workspace_id, v_ch.record_id, 'restored', 'auto', r.id, null, null, null, '사용자가 취소 · ' || v_today, '{}'::jsonb, null);
    end if;
  end loop;
  update public.app_ledger_records x set validity = c.prev
    from (select ch.record_id, ch.detail ->> 'prev_validity' as prev from public.app_ledger_record_changes ch
            where ch.workspace_id = r.workspace_id and ch.run_id = r.id and ch.action = 'needs_check') c
    where x.id = c.record_id and x.workspace_id = r.workspace_id and x.validity = 'needs_check' and c.prev in ('current', 'fulfilled');
  get diagnostics v_restored = row_count;
  update public.app_ledger_records x set topic_id = null
    from (select ch.record_id, (ch.detail ->> 'topic_id')::uuid as topic from public.app_ledger_record_changes ch
            where ch.workspace_id = r.workspace_id and ch.run_id = r.id and ch.action = 'classified' and ch.detail ? 'topic_id') c
    where x.id = c.record_id and x.workspace_id = r.workspace_id and x.topic_id = c.topic;
  get diagnostics v_topics = row_count;

  for v_id in select unnest(v_created) loop
    update public.app_ledger_records set validity = 'retired'
      where id = v_id and workspace_id = r.workspace_id and validity in ('current', 'needs_check', 'fulfilled');
    get diagnostics v_n = row_count;
    if v_n = 1 then
      v_retired := v_retired + 1;
      perform private.app_auto_ledger_log(r.workspace_id, v_id, 'retired', 'auto', r.id, null, null, null,
        '사용자가 취소 · ' || v_today, pg_catalog.jsonb_build_object('undo', 'run'), null);
    end if;
  end loop;

  -- 아직 안 보낸 할 일 줄만 취소한다(보낸 할 일은 구글에 있어 여기서 지우지 않는다).
  update public.app_ledger_task_outbox set status = 'cancelled', done_at = pg_catalog.now()
    where workspace_id = r.workspace_id and run_id = r.id and status = 'pending';
  get diagnostics v_tasks = row_count;

  update public.app_ledger_auto_runs set status = 'undone', undone_at = pg_catalog.now() where id = r.id and status = 'done';
  return pg_catalog.jsonb_build_object('run_id', r.id, 'status', 'undone', 'records_retired', v_retired,
    'sources_unlinked', v_unlinked, 'needs_check_restored', v_restored, 'records_restored', v_revived, 'links_removed', v_links_off,
    'topics_cleared', v_topics, 'tasks_cancelled', v_tasks);
end
$$;

-- 자동으로 고친 약속 하나 되돌리기(설계 A3.4). p_record_id = 새로 생긴 기록. 새 기록은 폐기(지우지 않음), 옛 약속은 이전 상태로.
-- 그 뒤 또 바뀐 약속이면 거절한다(마지막 것부터). 반환 {restored, retired} = 원장 번호.
create function public.app_auto_ledger_undo_change(p_record_id uuid)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  x public.app_ledger_records%rowtype;
  o public.app_ledger_records%rowtype;
  r public.app_ledger_auto_runs%rowtype;
  v_made public.app_ledger_record_changes%rowtype;
  v_prev public.app_ledger_record_changes%rowtype;
  v_n integer;
  v_note text := '사용자가 취소 · ' || pg_catalog.to_char((pg_catalog.now() at time zone 'Asia/Seoul')::date, 'YYYY-MM-DD');
begin
  select * into x from public.app_ledger_records where id = p_record_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'LEDGER_AUTO_UNDO_NOT_FOUND';
  end if;
  if not private.app_is_workspace_owner(x.workspace_id) then
    raise exception using errcode = '42501', message = 'LEDGER_AUTO_NOT_OWNER';
  end if;
  select * into v_made from public.app_ledger_record_changes c
    where c.workspace_id = x.workspace_id and c.record_id = x.id and c.action = 'created' and c.route = 'auto' and c.detail ? 'effect';
  if not found then
    raise exception using errcode = 'P0001', message = 'LEDGER_AUTO_UNDO_NOT_FOUND';
  end if;
  select * into r from public.app_ledger_auto_runs a where a.id = v_made.run_id for update;
  select * into o from public.app_ledger_records y where y.id = (v_made.detail ->> 'replaces_id')::uuid and y.workspace_id = x.workspace_id for update;
  select * into v_prev from public.app_ledger_record_changes c
    where c.workspace_id = x.workspace_id and c.record_id = o.id and c.run_id = r.id and c.action = 'replaced';
  if r.status is distinct from 'done' or v_prev.id is null or o.validity <> 'superseded' or o.superseded_by is distinct from x.id
     or x.validity not in ('current', 'needs_check')
     or private.app_ledger_touched_after(x.id, r.id, r.finished_at)
     or private.app_ledger_touched_after(o.id, r.id, r.finished_at)
     or exists (select 1 from public.app_ledger_records y where y.superseded_by = x.id and y.id <> o.id)
     or exists (select 1 from public.app_ledger_links l join public.app_ledger_records y on y.id = l.record_id
          where l.target_record_id = x.id and y.validity in ('current', 'needs_check', 'fulfilled')) then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_CHANGED: undo the latest change first';
  end if;
  update public.app_ledger_records
    set validity = v_prev.detail ->> 'prev_validity', superseded_by = null, supersede_reason = v_prev.detail ->> 'prev_supersede_reason'
    where id = o.id and workspace_id = x.workspace_id and validity = 'superseded' and superseded_by = x.id;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_CHANGED: undo the latest change first';
  end if;
  update public.app_ledger_records set validity = 'retired' where id = x.id and workspace_id = x.workspace_id;
  perform private.app_auto_ledger_log(x.workspace_id, o.id, 'restored', 'auto', r.id, null, null, null, v_note, '{}'::jsonb, null);
  perform private.app_auto_ledger_log(x.workspace_id, x.id, 'retired', 'auto', r.id, null, null, null, v_note, pg_catalog.jsonb_build_object('undo', 'change'), null);
  return pg_catalog.jsonb_build_object('ok', true, 'restored', o.ledger_id, 'retired', x.ledger_id);
end
$$;

-- 한 번 정리 시작(설계 6절). p_dry = 숫자만(같은 일을 하고 모두 취소). 허용 표에 켜진 작업공간만, 하루 10번(숫자만 포함), 자동 기록과 함께 한 번에 하나만.
-- 폐기가 모두 60건이면 더 시작하지 않는다(CC가 숫자로 보고). 되돌린 실행의 폐기는 세지 않는다.
create function public.app_ledger_tidy_begin(p_workspace_id uuid, p_dry boolean)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date::timestamp at time zone 'Asia/Seoul');
  v_run uuid;
  v_retired integer;
begin
  if p_workspace_id is null or not private.app_is_workspace_owner(p_workspace_id) then
    raise exception using errcode = '42501', message = 'LEDGER_AUTO_NOT_OWNER';
  end if;
  if p_dry is null or not (private.app_workspace_has_feature(p_workspace_id, 'ledger_tidy')
       or (p_dry and private.app_workspace_has_feature(p_workspace_id, 'ledger_tidy_dry'))) then
    raise exception using errcode = '55000', message = 'LEDGER_TIDY_OFF';
  end if;
  v_retired := private.app_ledger_tidy_retired(p_workspace_id);
  if v_retired >= 60 then
    raise exception using errcode = '54000', message = 'LEDGER_TIDY_RETIRE_LIMIT';
  end if;
  update public.app_ledger_auto_runs
    set status = 'failed', finished_at = pg_catalog.now(), fail_code = 'LEDGER_AUTO_STALE'
    where workspace_id = p_workspace_id and status = 'running' and started_at < pg_catalog.now() - interval '2 minutes';
  if (select pg_catalog.count(*) from public.app_ledger_auto_runs r
        where r.workspace_id = p_workspace_id and r.run_kind in ('tidy', 'tidy_dry') and r.started_at >= v_day_start
          and not (r.status = 'failed' and r.tokens_in = 0 and r.tokens_out = 0)) >= 10 then
    raise exception using errcode = '54000', message = 'LEDGER_AUTO_DAILY_LIMIT';
  end if;
  begin
    insert into public.app_ledger_auto_runs (workspace_id, run_kind) values (p_workspace_id, case when p_dry then 'tidy_dry' else 'tidy' end) returning id into v_run;
  exception
    when unique_violation then
      raise exception using errcode = '55006', message = 'LEDGER_AUTO_BUSY';
  end;
  return pg_catalog.jsonb_build_object('run_id', v_run, 'dry', p_dry, 'retired_total', v_retired);
end
$$;

-- 한 번 정리로 폐기한 수(되돌린 실행 제외).
create function private.app_ledger_tidy_retired(p_workspace_id uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.count(*)::integer from public.app_ledger_record_changes c
    join public.app_ledger_auto_runs a on a.id = c.run_id
   where c.workspace_id = p_workspace_id and c.action = 'retired' and c.detail ? 'code' and a.run_kind = 'tidy' and a.status in ('running', 'done')
$$;

-- 한 번 정리 한 묶음(한 거래). { records: [기록 ID 40개까지 — 이번에 본 것], items: [...], tokens_in, tokens_out }. 항목(모두 sure 칸을 둘 수 있고 false면 건너뜀):
--   {op:'classify', record, topic?, organizations?: [{target_organization, relation?}] 3곳까지}   빈 주제 채우기·조직 연결 더하기
--   {op:'retire', record, code: notice|promo|office|news|appdev}                                  업무 밖 → 폐기
--   {op:'merge', record, into}   같은 종류의 같은 일 → 대표 기록으로 '대체됨', 근거·연결을 대표로 옮겨 적음
--   {op:'fold', record, into}    쪼개진 회의의 자잘한 조각(사건·변화) → 머리로 '대체됨'
--   {op:'attach', record, into}  결정·약속·근거를 머리(사건·변화)에 매닮
--   {op:'to_task', record, title?} 우리 쪽 약속 → 할 일로 보낼 줄 + 폐기. 기한이 지난 것은 보내지 않고 '확인필요'
-- 건드리지 않는 것: 사용자가 직접 넣거나 고친 기록 / 기다리는 약속의 폐기 / 다른 기록이 가리키는 것의 폐기. 조건에 안 맞으면 그 항목만 건너뛴다.
-- 제목·요지는 바꾸지 않는다. 본 기록마다 변화 기록 classified 한 줄을 남겨 다시 고르지 않게 한다. tidy_dry 실행이면 모두 취소하고 숫자만 남긴다.
create function public.app_ledger_tidy(p_run_id uuid, p_batch jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  r public.app_ledger_auto_runs%rowtype;
  v_records text[];
  v_later text[] := '{}';
  v_item jsonb;
  v_org jsonb;
  v_op text;
  x public.app_ledger_records%rowtype;
  t public.app_ledger_records%rowtype;
  v_topic uuid;
  v_org_id uuid;
  v_line uuid;
  v_child record;
  v_src record;
  v_result text;
  v_total integer;
  v_today date := (pg_catalog.now() at time zone 'Asia/Seoul')::date;
  n_topics integer := 0;
  n_links integer := 0;
  n_retired integer := 0;
  n_merged integer := 0;
  n_folded integer := 0;
  n_attached integer := 0;
  n_tasks integer := 0;
  n_check integer := 0;
  n_kept_user integer := 0;
  n_kept_waiting integer := 0;
  n_kept_linked integer := 0;
  n_kept_cap integer := 0;
  n_skipped integer := 0;
  v_counts jsonb := '{}'::jsonb;
  v_msg text;
  v_state text;
  v_code text;
begin
  select * into r from public.app_ledger_auto_runs where id = p_run_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'LEDGER_AUTO_RUN_NOT_FOUND';
  end if;
  if not private.app_is_workspace_owner(r.workspace_id) then
    raise exception using errcode = '42501', message = 'LEDGER_AUTO_NOT_OWNER';
  end if;
  if r.status <> 'running' or r.run_kind not in ('tidy', 'tidy_dry') then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_RUN_NOT_RUNNING';
  end if;
  -- 시작한 뒤 스위치를 껐으면 쓰지 않는다.
  if not (private.app_workspace_has_feature(r.workspace_id, 'ledger_tidy')
       or (r.run_kind = 'tidy_dry' and private.app_workspace_has_feature(r.workspace_id, 'ledger_tidy_dry'))) then
    raise exception using errcode = '55000', message = 'LEDGER_TIDY_OFF';
  end if;

  begin
    if p_batch is null or pg_catalog.jsonb_typeof(p_batch) <> 'object' or octet_length(p_batch::text) > 200000
       or exists (select 1 from pg_catalog.jsonb_object_keys(p_batch) k where k not in ('records', 'items', 'tokens_in', 'tokens_out'))
       or pg_catalog.jsonb_typeof(p_batch -> 'records') is distinct from 'array'
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'items', '[]'::jsonb)) <> 'array'
       or pg_catalog.jsonb_array_length(p_batch -> 'records') not between 1 and 40
       or pg_catalog.jsonb_array_length(coalesce(p_batch -> 'items', '[]'::jsonb)) > 120 then
      raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_BATCH: shape';
    end if;
    select pg_catalog.array_agg(distinct e) into v_records from pg_catalog.jsonb_array_elements_text(p_batch -> 'records') e;
    if (select pg_catalog.count(*) from public.app_ledger_records y where y.workspace_id = r.workspace_id and y.ledger_id = any (v_records))
         <> pg_catalog.cardinality(v_records) then
      raise exception using errcode = '23503', message = 'LEDGER_AUTO_BROKEN_REF: records';
    end if;
    v_total := private.app_ledger_tidy_retired(r.workspace_id);

    for v_item in select e from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'items', '[]'::jsonb)) with ordinality as i(e, o) order by o loop
      v_op := v_item ->> 'op';
      if pg_catalog.jsonb_typeof(v_item) <> 'object' or v_op is null or v_op not in ('classify', 'retire', 'merge', 'fold', 'attach', 'to_task')
         or exists (select 1 from pg_catalog.jsonb_object_keys(v_item) k where k not in ('op', 'record', 'sure', 'topic', 'organizations', 'code', 'into', 'title'))
         or (v_item ->> 'record') is null or (v_item ->> 'record') <> all (v_records)
         or pg_catalog.jsonb_typeof(coalesce(v_item -> 'sure', 'true'::jsonb)) <> 'boolean'
         or (v_op = 'retire' and coalesce(v_item ->> 'code', '') not in ('notice', 'promo', 'office', 'news', 'appdev'))
         or (v_op in ('merge', 'fold', 'attach') and (v_item ->> 'into') is null)
         or pg_catalog.jsonb_typeof(coalesce(v_item -> 'organizations', '[]'::jsonb)) <> 'array'
         or pg_catalog.jsonb_array_length(coalesce(v_item -> 'organizations', '[]'::jsonb)) > 3 then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: tidy';
      end if;
      if not coalesce((v_item ->> 'sure')::boolean, true) then
        n_skipped := n_skipped + 1;
        continue;
      end if;
      select * into x from public.app_ledger_records y where y.workspace_id = r.workspace_id and y.ledger_id = (v_item ->> 'record') for update;
      if x.validity not in ('current', 'needs_check', 'fulfilled') then
        n_skipped := n_skipped + 1;
        continue;
      end if;
      if private.app_ledger_user_touched_at(x.id) is not null then
        n_kept_user := n_kept_user + 1;
        continue;
      end if;

      if v_op = 'classify' then
        v_topic := null;
        if coalesce(v_item ->> 'topic', '') <> '' and x.topic_id is null then
          select p.id into v_topic from public.app_ledger_topics p
            where p.workspace_id = r.workspace_id and p.ledger_id = (v_item ->> 'topic') and p.status = 'active';
          if v_topic is null then
            n_skipped := n_skipped + 1;
          else
            update public.app_ledger_records set topic_id = v_topic where id = x.id and workspace_id = r.workspace_id and topic_id is null;
            perform private.app_auto_ledger_log(r.workspace_id, x.id, 'classified', 'auto', r.id, null, null, null, '', pg_catalog.jsonb_build_object('topic_id', v_topic), null);
            n_topics := n_topics + 1;
          end if;
        end if;
        for v_org in select e from pg_catalog.jsonb_array_elements(coalesce(v_item -> 'organizations', '[]'::jsonb)) e loop
          v_org_id := null;
          select o.id into v_org_id from public.app_ledger_organizations o
            where o.workspace_id = r.workspace_id and o.ledger_id = (v_org ->> 'target_organization') and o.status = 'active';
          if v_org_id is null or coalesce(v_org ->> 'relation', 'reference') not in ('direct', 'joint', 'counterpart', 'reference', 'other')
             or exists (select 1 from public.app_ledger_links l where l.record_id = x.id and l.target_organization_id = v_org_id) then
            n_skipped := n_skipped + 1;
            continue;
          end if;
          insert into public.app_ledger_links (workspace_id, record_id, target_organization_id, relation)
          values (r.workspace_id, x.id, v_org_id, coalesce(v_org ->> 'relation', 'reference')) returning id into v_line;
          perform private.app_auto_ledger_log(r.workspace_id, x.id, 'classified', 'auto', r.id, null, 'links', v_line, '', '{}'::jsonb, null);
          n_links := n_links + 1;
        end loop;

      elsif v_op in ('retire', 'to_task') then
        -- 다른 (살아 있는) 기록이 가리키면 폐기하지 않는다.
        if exists (select 1 from public.app_ledger_links l join public.app_ledger_records y on y.id = l.record_id
             where l.target_record_id = x.id and y.validity in ('current', 'needs_check', 'fulfilled'))
           or exists (select 1 from public.app_ledger_records y where y.superseded_by = x.id) then
          n_kept_linked := n_kept_linked + 1;
          continue;
        end if;
        if v_op = 'retire' and x.kind = 'commitment' and x.commitment_status = 'waiting' then
          n_kept_waiting := n_kept_waiting + 1;
          continue;
        end if;
        if v_op = 'to_task' then
          if x.kind <> 'commitment' or x.commitment_status <> 'waiting' then
            n_skipped := n_skipped + 1;
            continue;
          end if;
          if x.follow_up_basis is distinct from 'auto' and x.follow_up_on < v_today then
            if x.validity = 'current' then
              update public.app_ledger_records set validity = 'needs_check' where id = x.id and workspace_id = r.workspace_id and validity = 'current';
              perform private.app_auto_ledger_log(r.workspace_id, x.id, 'needs_check', 'auto', r.id, null, null, null, '', pg_catalog.jsonb_build_object('prev_validity', 'current'), null);
              n_check := n_check + 1;
            else
              n_skipped := n_skipped + 1;
            end if;
            continue;
          end if;
        end if;
        if v_total >= 60 then
          n_kept_cap := n_kept_cap + 1;
          v_later := v_later || x.ledger_id;
          continue;
        end if;
        if v_op = 'to_task' then
          -- 원문이 사용자가 쓴 글이고, 바깥에서 들어온 것(통화·텔레그램·메일·캘린더)이 하나도 섞이지 않은 것만 할 일로 보낸다.
          v_src := null;
          if not exists (select 1 from public.app_ledger_record_sources l join public.app_ledger_sources s on s.id = l.source_id
               where l.record_id = x.id and (s.doc_type in ('call_transcript', 'telegram', 'email') or s.location ~ '^web2:(call|calendar_ref):')) then
            select pg_catalog.split_part(s.location, ':', 2) as kind, pg_catalog.split_part(s.location, ':', 3) as sid, l.locator into v_src
              from public.app_ledger_record_sources l join public.app_ledger_sources s on s.id = l.source_id
             where l.record_id = x.id and s.location ~ '^web2:(basket|note|work|meeting|org_update|project_update):[0-9a-f-]{36}$'
             order by s.source_date desc nulls last, l.created_at desc limit 1;
          end if;
          if v_src is null then
            n_skipped := n_skipped + 1;
            continue;
          end if;
          v_result := private.app_ledger_task_add(r.workspace_id, r.id, x.id, pg_catalog.jsonb_build_object(
            'title', coalesce(nullif(v_item ->> 'title', ''), x.title), 'counterparty', x.counterparty,
            'due_on', case when x.follow_up_basis is distinct from 'auto' then x.follow_up_on end,
            'quote', pg_catalog.left(coalesce(nullif(v_src.locator, ''), x.title), 300),
            'source', pg_catalog.jsonb_build_object('kind', v_src.kind, 'id', v_src.sid)));
          if v_result in ('dropped', 'cancelled') then
            n_skipped := n_skipped + 1;
            continue;
          elsif v_result = 'capped' then
            -- 하루 5건이 참: 약속을 그대로 두고 다음 번에 다시 본다.
            n_kept_cap := n_kept_cap + 1;
            v_later := v_later || x.ledger_id;
            continue;
          end if;
          n_tasks := n_tasks + 1;
        end if;
        update public.app_ledger_records set validity = 'retired' where id = x.id and workspace_id = r.workspace_id;
        perform private.app_auto_ledger_log(r.workspace_id, x.id, 'retired', 'auto', r.id, null, null, null, '', pg_catalog.jsonb_build_object(
          'prev_validity', x.validity, 'code', case when v_op = 'to_task' then 'our_task' else v_item ->> 'code' end), null);
        n_retired := n_retired + 1;
        v_total := v_total + 1;

      else
        t := null;
        select * into t from public.app_ledger_records y where y.workspace_id = r.workspace_id and y.ledger_id = (v_item ->> 'into') for update;
        if t.id is null or t.id = x.id or t.validity not in ('current', 'needs_check', 'fulfilled')
           or (v_op = 'merge' and (t.kind <> x.kind or (x.kind = 'commitment' and x.commitment_status is distinct from t.commitment_status)))
           or (v_op = 'fold' and (x.kind not in ('event', 'change') or t.kind not in ('event', 'change')))
           or (v_op = 'attach' and (x.kind not in ('decision', 'commitment', 'evidence') or t.kind not in ('event', 'change')))
           -- 대표·머리가 지금 이 기록에 매달려 있으면 거꾸로 묶지 않는다. 변화가 매달린 사건을 변화로 접지 않는다(변화의 머리는 사건).
           or (v_op <> 'attach' and exists (select 1 from public.app_ledger_links l where l.record_id = t.id and l.target_record_id = x.id))
           or (v_op = 'fold' and x.kind = 'event' and t.kind = 'change' and exists (select 1 from public.app_ledger_links l join public.app_ledger_records y on y.id = l.record_id
                where l.target_record_id = x.id and l.relation = 'belongs_to' and y.kind = 'change' and y.validity in ('current', 'needs_check', 'fulfilled')))
           or (v_op = 'attach' and exists (select 1 from public.app_ledger_links l where l.record_id = x.id and l.relation = 'belongs_to')) then
          n_skipped := n_skipped + 1;
          continue;
        end if;
        if v_op = 'attach' then
          insert into public.app_ledger_links (workspace_id, record_id, target_record_id, relation)
          values (r.workspace_id, x.id, t.id, 'belongs_to') returning id into v_line;
          perform private.app_auto_ledger_log(r.workspace_id, x.id, 'classified', 'auto', r.id, null, 'links', v_line, '', '{}'::jsonb, null);
          n_attached := n_attached + 1;
          continue;
        end if;
        -- 근거 줄·조직/사업/회의 연결을 대표로, 이 기록에 매달린 기록도 대표로 이어 붙인다(옛 줄은 그대로 남음).
        for v_line in select private.app_ledger_copy_lines(r.workspace_id, x.id, t.id) loop
          perform private.app_auto_ledger_log(r.workspace_id, t.id, 'source_added', 'auto', r.id, null, 'record_sources', v_line, '', '{}'::jsonb, null);
        end loop;
        for v_line in insert into public.app_ledger_links (workspace_id, record_id, target_organization_id, target_project_id, target_meeting_id, relation, note)
            select l.workspace_id, t.id, l.target_organization_id, l.target_project_id, l.target_meeting_id, l.relation, l.note
              from public.app_ledger_links l where l.record_id = x.id and l.target_record_id is null
            on conflict on constraint app_ledger_links_unique do nothing returning id loop
          perform private.app_auto_ledger_log(r.workspace_id, t.id, 'classified', 'auto', r.id, null, 'links', v_line, '', '{}'::jsonb, null);
        end loop;
        for v_child in select l.record_id, l.relation, l.note from public.app_ledger_links l join public.app_ledger_records y on y.id = l.record_id
            where l.target_record_id = x.id and l.record_id <> t.id and y.validity in ('current', 'needs_check', 'fulfilled') loop
          v_line := null;
          insert into public.app_ledger_links (workspace_id, record_id, target_record_id, relation, note)
          values (r.workspace_id, v_child.record_id, t.id, v_child.relation, v_child.note)
          on conflict on constraint app_ledger_links_unique do nothing returning id into v_line;
          if v_line is not null then
            perform private.app_auto_ledger_log(r.workspace_id, v_child.record_id, 'classified', 'auto', r.id, null, 'links', v_line, '', '{}'::jsonb, null);
          end if;
        end loop;
        update public.app_ledger_records
          set validity = 'superseded', superseded_by = t.id, supersede_reason = case when v_op = 'merge' then '같은 일을 대표 기록으로 묶음' else '한 회의의 조각을 머리 기록으로 묶음' end
          where id = x.id and workspace_id = r.workspace_id;
        perform private.app_auto_ledger_log(r.workspace_id, x.id, 'replaced', 'auto', r.id, null, null, null, '', pg_catalog.jsonb_build_object(
          'prev_validity', x.validity, 'prev_supersede_reason', x.supersede_reason, 'replaced_by', t.ledger_id, 'replaced_by_id', t.id, 'tidy', v_op), null);
        if v_op = 'merge' then n_merged := n_merged + 1; else n_folded := n_folded + 1; end if;
      end if;
    end loop;

    -- 본 기록 표시(다음 묶음에서 다시 고르지 않게). 상한 때문에 미룬 것은 표시하지 않는다.
    perform private.app_auto_ledger_log(r.workspace_id, y.id, 'classified', 'auto', r.id, null, null, null, '', pg_catalog.jsonb_build_object('tidy', true), null)
      from public.app_ledger_records y where y.workspace_id = r.workspace_id and y.ledger_id = any (v_records) and y.ledger_id <> all (v_later);

    v_counts := pg_catalog.jsonb_build_object('looked', pg_catalog.cardinality(v_records), 'topics', n_topics, 'links', n_links, 'retired', n_retired,
      'merged', n_merged, 'folded', n_folded, 'attached', n_attached, 'tasks', n_tasks, 'needs_check', n_check, 'kept_user', n_kept_user,
      'kept_waiting', n_kept_waiting, 'kept_linked', n_kept_linked, 'kept_cap', n_kept_cap, 'skipped', n_skipped, 'retired_total', v_total);
    if r.run_kind = 'tidy_dry' then
      raise exception using errcode = 'LDRY3', message = 'LEDGER_TIDY_DRY_RUN';
    end if;
  exception
    when sqlstate 'LDRY3' then
      null;
    when others then
      get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate;
      v_code := coalesce(pg_catalog."substring"(v_msg, '^(LEDGER_[A-Z0-9_]+)'),
        case when v_state like '22%' or v_state like '23%' then 'LEDGER_AUTO_BAD_RECORD' else 'LEDGER_AUTO_ERROR' end);
  end;
  update public.app_ledger_auto_runs
    set status = case when v_code is null then 'done' else 'failed' end, finished_at = pg_catalog.now(), fail_code = v_code,
        counts = case when v_code is null then v_counts else '{}'::jsonb end,
        tokens_in = case when p_batch ->> 'tokens_in' ~ '^[0-9]{1,9}$' then least((p_batch ->> 'tokens_in')::bigint, 100000000)::integer else 0 end,
        tokens_out = case when p_batch ->> 'tokens_out' ~ '^[0-9]{1,9}$' then least((p_batch ->> 'tokens_out')::bigint, 100000000)::integer else 0 end
    where id = r.id and status = 'running';
  if v_code is not null then
    return pg_catalog.jsonb_build_object('ok', false, 'run_id', r.id, 'error', v_code);
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'run_id', r.id, 'dry', r.run_kind = 'tidy_dry') || v_counts;
end
$$;

-- Claude 연결의 원장 고치기(앞 판 + 근거 줄·확인일 종류·사건 결과 이어받기).
create or replace function private.app_mcp_w_ledger_supersede(p_args jsonb)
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
    follow_up_on, follow_up_basis, event_turn, note)
  values (v_ws, v_old.kind, coalesce(v_f ->> 'title', v_old.title), coalesce(v_f ->> 'summary', v_old.summary), coalesce(v_f ->> 'scope', v_old.scope),
    v_old.topic_id, coalesce(v_f ->> 'sensitivity', v_old.sensitivity), coalesce(v_f ->> 'importance', v_old.importance), 'current',
    v_old.confidence, v_old.verification,
    case when v_day is null then v_old.date_start else v_day end, case when v_day is null then v_old.date_end end,
    case when v_day is null then v_old.date_precision else 'day' end, case when v_day is null then v_old.date_note else '' end,
    coalesce(v_f ->> 'event_status', v_old.event_status), coalesce(v_f ->> 'decision_type', v_old.decision_type),
    coalesce(v_f ->> 'decision_reason', v_old.decision_reason), coalesce(v_f ->> 'evidence_type', v_old.evidence_type),
    coalesce(v_f ->> 'counterparty', v_old.counterparty), coalesce(v_f ->> 'commitment_status', v_old.commitment_status),
    coalesce((v_f ->> 'follow_up_on')::date, v_old.follow_up_on),
    case when v_f ->> 'follow_up_on' is not null then 'stated' else v_old.follow_up_basis end, v_old.event_turn, coalesce(v_f ->> 'note', v_old.note))
  returning id, ledger_id, updated_at into v_new, v_new_lid, v_after;
  -- 근거 줄을 옮겨 적는다(설계 8절: 옮기지 않으면 약속 이력의 횟수가 줄어든다).
  perform private.app_ledger_copy_lines(v_ws, v_old.id, v_new);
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

revoke all on function private.app_auto_ledger_insert(uuid,text,text,text,jsonb) from public, anon, service_role;
revoke all on function public.app_auto_ledger_begin(uuid) from public, anon, service_role;
revoke all on function public.app_auto_ledger_record(uuid,jsonb) from public, anon, service_role;
revoke all on function public.app_auto_ledger_undo(uuid) from public, anon, service_role;
revoke all on function private.app_mcp_w_ledger_supersede(jsonb) from public, anon, service_role;
revoke all on function private.app_ledger_follow_up_default() from public, anon, authenticated, service_role;
revoke all on function private.app_ledger_user_touched_at(uuid) from public, anon, service_role;
revoke all on function private.app_ledger_touched_after(uuid,uuid,timestamptz) from public, anon, service_role;
revoke all on function private.app_ledger_add_line(uuid,uuid,uuid,jsonb) from public, anon, service_role;
revoke all on function private.app_ledger_copy_lines(uuid,uuid,uuid) from public, anon, service_role;
revoke all on function private.app_ledger_task_add(uuid,uuid,uuid,jsonb) from public, anon, service_role;
revoke all on function private.app_auto_ledger_replace(uuid,uuid,jsonb,timestamptz) from public, anon, service_role;
revoke all on function private.app_ledger_tidy_retired(uuid) from public, anon, service_role;
revoke all on function public.app_auto_ledger_undo_change(uuid) from public, anon, service_role;
revoke all on function public.app_ledger_tidy_begin(uuid,boolean) from public, anon, service_role;
revoke all on function public.app_ledger_tidy(uuid,jsonb) from public, anon, service_role;
grant execute on function private.app_auto_ledger_insert(uuid,text,text,text,jsonb) to authenticated;
grant execute on function public.app_auto_ledger_begin(uuid) to authenticated;
grant execute on function public.app_auto_ledger_record(uuid,jsonb) to authenticated;
grant execute on function public.app_auto_ledger_undo(uuid) to authenticated;
grant execute on function private.app_mcp_w_ledger_supersede(jsonb) to authenticated;
grant execute on function private.app_ledger_user_touched_at(uuid) to authenticated;
grant execute on function private.app_ledger_touched_after(uuid,uuid,timestamptz) to authenticated;
grant execute on function private.app_ledger_add_line(uuid,uuid,uuid,jsonb) to authenticated;
grant execute on function private.app_ledger_copy_lines(uuid,uuid,uuid) to authenticated;
grant execute on function private.app_ledger_task_add(uuid,uuid,uuid,jsonb) to authenticated;
grant execute on function private.app_auto_ledger_replace(uuid,uuid,jsonb,timestamptz) to authenticated;
grant execute on function private.app_ledger_tidy_retired(uuid) to authenticated;
grant execute on function public.app_auto_ledger_undo_change(uuid) to authenticated;
grant execute on function public.app_ledger_tidy_begin(uuid,boolean) to authenticated;
grant execute on function public.app_ledger_tidy(uuid,jsonb) to authenticated;

create trigger app_ledger_records_follow_up before insert on public.app_ledger_records
  for each row execute function private.app_ledger_follow_up_default();

-- 사후 확인: 어긋나면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc where not prosecdef and proconfig = array['search_path=""'] and proacl is not null
          and proacl::text !~ '(^|[{,])(anon|service_role)?=' and oid in (
          to_regprocedure('private.app_auto_ledger_insert(uuid,text,text,text,jsonb)'),
          to_regprocedure('public.app_auto_ledger_begin(uuid)'),
          to_regprocedure('public.app_auto_ledger_record(uuid,jsonb)'),
          to_regprocedure('public.app_auto_ledger_undo(uuid)'),
          to_regprocedure('private.app_mcp_w_ledger_supersede(jsonb)'),
          to_regprocedure('private.app_ledger_follow_up_default()'),
          to_regprocedure('private.app_ledger_user_touched_at(uuid)'),
          to_regprocedure('private.app_ledger_touched_after(uuid,uuid,timestamptz)'),
          to_regprocedure('private.app_ledger_add_line(uuid,uuid,uuid,jsonb)'),
          to_regprocedure('private.app_ledger_copy_lines(uuid,uuid,uuid)'),
          to_regprocedure('private.app_ledger_task_add(uuid,uuid,uuid,jsonb)'),
          to_regprocedure('private.app_auto_ledger_replace(uuid,uuid,jsonb,timestamptz)'),
          to_regprocedure('private.app_ledger_tidy_retired(uuid)'),
          to_regprocedure('public.app_auto_ledger_undo_change(uuid)'),
          to_regprocedure('public.app_ledger_tidy_begin(uuid,boolean)'),
          to_regprocedure('public.app_ledger_tidy(uuid,jsonb)'))) <> 16
     or has_function_privilege('authenticated', 'private.app_ledger_follow_up_default()', 'execute')
     or (select count(*) from pg_trigger where tgrelid = 'public.app_ledger_records'::regclass and tgname = 'app_ledger_records_follow_up' and tgenabled = 'O') <> 1
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_mcp_w_ledger_supersede(jsonb)') and prosrc like '%app_ledger_copy_lines%') then
    raise exception 'LEDGER_COMMITMENT_FNS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261218110100', 'ledger_commitment_fns', array['LEDGER stage 1b: follow-up date trigger (+14 days, basis auto/stated), auto record accepts evidence/belongs_to/replace/target_item/our_tasks, run undo widened, app_auto_ledger_undo_change, app_ledger_tidy_begin/app_ledger_tidy (feature switch, off), MCP supersede copies source lines. SECURITY INVOKER, authenticated only']);
commit;
