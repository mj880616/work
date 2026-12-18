begin;
-- 되돌리기(SQL Editor 새 창 전용, 자동 실행 없음). 함수 5개를 앞 판 본문으로, 새 함수 11개와 확인일 트리거를 없앤다. 표·자료·권한은 바꾸지 않는다.
-- 이미 붙은 확인일(auto)과 자동으로 고친 약속은 그대로 남는다. 한 번 정리를 실제로 돌린 실행이 남아 있으면 멈춘다(앞 판 함수는 그 실행을 반쪽만 되돌리므로).
-- 앞 판 app_auto_ledger_undo의 기록 글 한 곳은 사람 이름 대신 '사용자가 취소'로 되살린다(공개 저장소 규칙). 동작은 같다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261218110100' and name = 'ledger_commitment_fns') <> 1 then
    raise exception 'LEDGER_COMMITMENT_FNS_ROLLBACK_BLOCKED: not applied';
  end if;
  if exists (select 1 from public.app_ledger_auto_runs where run_kind = 'tidy' and status in ('running', 'done')) then
    raise exception 'LEDGER_COMMITMENT_FNS_ROLLBACK_BLOCKED: undo tidy runs first';
  end if;
end
$$;
drop trigger app_ledger_records_follow_up on public.app_ledger_records;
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
       'commitment_status', 'follow_up_on', 'note'))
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
    evidence_type, counterparty, commitment_status, follow_up_on, note)
  values (p_workspace_id, p_kind, p_title, coalesce(p_rec ->> 'summary', ''), coalesce(p_rec ->> 'scope', 'work'), v_topic,
    p_sensitivity, coalesce(p_rec ->> 'importance', 'normal'), coalesce(p_rec ->> 'validity', 'current'),
    p_rec ->> 'confidence', p_rec ->> 'verification', (p_rec ->> 'date_start')::date, (p_rec ->> 'date_end')::date,
    coalesce(p_rec ->> 'date_precision', case when (p_rec ->> 'date_start') is null then 'unknown' else 'day' end),
    coalesce(p_rec ->> 'date_note', ''),
    case when p_kind = 'event' then coalesce(p_rec ->> 'event_status', 'tracking') else p_rec ->> 'event_status' end,
    p_rec ->> 'decision_type', p_rec ->> 'decision_reason', p_rec ->> 'evidence_type', p_rec ->> 'counterparty',
    case when p_kind = 'commitment' then coalesce(p_rec ->> 'commitment_status', 'waiting') else p_rec ->> 'commitment_status' end,
    (p_rec ->> 'follow_up_on')::date, coalesce(p_rec ->> 'note', ''))
  returning id, ledger_id into v_id, v_ledger;
  return pg_catalog.jsonb_build_object('id', v_id, 'ledger_id', v_ledger);
end
$$;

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
    where r.workspace_id = p_workspace_id and r.started_at >= v_day_start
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
    into v_last, v_any from public.app_ledger_auto_runs r where r.workspace_id = p_workspace_id and r.id <> v_run;
  return pg_catalog.jsonb_build_object('run_id', v_run, 'started_at', pg_catalog.now(), 'first_run', not coalesce(v_any, false),
    'last_done_at', v_last);
end
$$;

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
begin
  select * into r from public.app_ledger_auto_runs where id = p_run_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'LEDGER_AUTO_RUN_NOT_FOUND';
  end if;
  if not private.app_is_workspace_owner(r.workspace_id) then
    raise exception using errcode = '42501', message = 'LEDGER_AUTO_NOT_OWNER';
  end if;
  if r.status <> 'running' then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_RUN_NOT_RUNNING';
  end if;

  begin
    if p_batch is null or pg_catalog.jsonb_typeof(p_batch) <> 'object' or octet_length(p_batch::text) > 400000
       or exists (select 1 from pg_catalog.jsonb_object_keys(p_batch) k
         where k not in ('sources', 'items', 'needs_check', 'excluded', 'tokens_in', 'tokens_out'))
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'sources', '[]'::jsonb)) <> 'array'
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'items', '[]'::jsonb)) <> 'array'
       or pg_catalog.jsonb_typeof(coalesce(p_batch -> 'needs_check', '[]'::jsonb)) <> 'array'
       or pg_catalog.jsonb_array_length(coalesce(p_batch -> 'sources', '[]'::jsonb)) > 200
       or pg_catalog.jsonb_array_length(coalesce(p_batch -> 'items', '[]'::jsonb)) > 100
       or pg_catalog.jsonb_array_length(coalesce(p_batch -> 'needs_check', '[]'::jsonb)) > 50 then
      raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_BATCH: shape';
    end if;
    v_excluded := coalesce((p_batch ->> 'excluded')::integer, 0);
    v_tin := coalesce((p_batch ->> 'tokens_in')::integer, 0);
    v_tout := coalesce((p_batch ->> 'tokens_out')::integer, 0);

    -- 본 원문 목록(같은 원문이 두 번 있으면 거절).
    for v_src in select e from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'sources', '[]'::jsonb)) e loop
      if pg_catalog.jsonb_typeof(v_src) <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(v_src) k where k not in ('kind', 'id', 'updated_at'))
         or (v_src ->> 'kind') is null or not private.app_auto_ledger_source_kind_ok(v_src ->> 'kind')
         or (v_src ->> 'id') is null or (v_src ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or (v_src ->> 'updated_at') is null
         or (v_src ->> 'kind') || ':' || pg_catalog.lower(v_src ->> 'id') = any (v_keys) then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_BATCH: sources';
      end if;
      v_keys := v_keys || ((v_src ->> 'kind') || ':' || pg_catalog.lower(v_src ->> 'id'));
      perform (v_src ->> 'updated_at')::timestamptz;
    end loop;

    -- 항목: 새 기록 / 근거 추가.
    for v_item, v_idx in select e, o::integer from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'items', '[]'::jsonb))
      with ordinality as t(e, o) order by o loop
      v_by_item[v_idx] := null;
      v_kinds[v_idx] := null;
      if pg_catalog.jsonb_typeof(v_item) <> 'object' then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: shape';
      end if;
      v_op := v_item ->> 'op';
      v_src := v_item -> 'source';
      if v_op not in ('new', 'add_source') or v_src is null or pg_catalog.jsonb_typeof(v_src) <> 'object'
         or ((v_src ? 'ledger_id') is false and ((v_src ->> 'kind') || ':' || pg_catalog.lower(coalesce(v_src ->> 'id', ''))) <> all (v_keys)) then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: source not in this batch';
      end if;

      if v_op = 'add_source' then
        if exists (select 1 from pg_catalog.jsonb_object_keys(v_item) k where k not in ('op', 'target', 'source', 'locator')) then
          raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: add_source keys';
        end if;
        select x.id into v_target from public.app_ledger_records x
          where x.workspace_id = r.workspace_id and x.ledger_id = (v_item ->> 'target') and x.validity in ('current', 'needs_check', 'fulfilled');
        if v_target is null then
          raise exception using errcode = '23503', message = 'LEDGER_AUTO_BROKEN_REF: target ' || coalesce(v_item ->> 'target', '?');
        end if;
        v_source := private.app_auto_ledger_source(r.workspace_id, v_src);
        insert into public.app_ledger_record_sources (workspace_id, record_id, source_id, locator)
        values (r.workspace_id, v_target, v_source, coalesce(v_item ->> 'locator', ''))
        on conflict on constraint app_ledger_record_sources_key do nothing
        returning id into v_line;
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
           'op', 'kind', 'title', 'sensitivity', 'dedup_key', 'record', 'source', 'locator', 'belongs_to', 'belongs_to_item', 'links')) then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: new keys';
      end if;
      v_kind := v_item ->> 'kind';
      v_dedup := v_item ->> 'dedup_key';
      v_rec := coalesce(v_item -> 'record', '{}'::jsonb);
      if v_kind is null or v_kind not in ('event', 'change', 'decision', 'commitment')
         or v_dedup is null or pg_catalog.char_length(v_dedup) not between 1 and 300 or v_dedup ~ '[[:cntrl:]]'
         or ((v_item ? 'belongs_to') and (v_item ? 'belongs_to_item'))
         or ((v_item ? 'belongs_to' or v_item ? 'belongs_to_item') and v_kind <> 'change')
         or (v_kind = 'change' and not (v_item ? 'belongs_to' or v_item ? 'belongs_to_item'))
         or pg_catalog.jsonb_typeof(coalesce(v_item -> 'links', '[]'::jsonb)) <> 'array'
         or pg_catalog.jsonb_array_length(coalesce(v_item -> 'links', '[]'::jsonb)) > 10 then
        raise exception using errcode = '22023', message = 'LEDGER_AUTO_BAD_ITEM: new';
      end if;
      -- 중복 1겹: 같은 열쇠의 자동 기록이 이미 있으면 건너뜀(DB 유일 색인이 한 번 더 막는다).
      if exists (select 1 from public.app_ledger_record_changes c where c.workspace_id = r.workspace_id and c.dedup_key = v_dedup) then
        v_skip := v_skip + 1;
        continue;
      end if;
      -- 이어 붙일 사건(변화기록): 이미 있는 현재유효 사건 또는 이 묶음 앞 항목의 사건.
      v_target := null;
      if v_item ? 'belongs_to' then
        select x.id into v_target from public.app_ledger_records x
          where x.workspace_id = r.workspace_id and x.ledger_id = (v_item ->> 'belongs_to') and x.kind = 'event'
            and x.validity in ('current', 'needs_check');
      elsif v_item ? 'belongs_to_item' then
        v_n := (v_item ->> 'belongs_to_item')::integer;
        if v_n >= 1 and v_n < v_idx and v_kinds[v_n] = 'event' then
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
      insert into public.app_ledger_record_sources (workspace_id, record_id, source_id, locator)
      values (r.workspace_id, v_rid, v_source, coalesce(v_item ->> 'locator', ''));
      if v_target is not null then
        insert into public.app_ledger_links (workspace_id, record_id, target_record_id, relation)
        values (r.workspace_id, v_rid, v_target, 'belongs_to');
        v_changes := v_changes + 1;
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

    -- 원문이 바뀌어 이미 뽑은 내용이 틀려진 기록: 현재유효만 '확인필요'로 바꾼다. 자동 기록이 기존 기록에 하는 유일한 변경이다.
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

    -- 원문별 처리 표(본 원문 전부): 새로 보거나 다시 본 때의 updated_at과 이 실행을 적는다.
    for v_src in select e from pg_catalog.jsonb_array_elements(coalesce(p_batch -> 'sources', '[]'::jsonb)) e loop
      insert into public.app_ledger_auto_sources (workspace_id, source_kind, source_id, seen_updated_at, last_run_id)
      values (r.workspace_id, v_src ->> 'kind', (v_src ->> 'id')::uuid, (v_src ->> 'updated_at')::timestamptz, r.id)
      on conflict (workspace_id, source_kind, source_id)
      do update set seen_updated_at = excluded.seen_updated_at, last_run_id = excluded.last_run_id, seen_at = pg_catalog.now()
      where public.app_ledger_auto_sources.workspace_id = excluded.workspace_id;
      v_seen := v_seen + 1;
    end loop;

    update public.app_ledger_auto_runs
      set status = 'done', finished_at = pg_catalog.now(), sources_seen = v_seen, records_new = v_new, changes_linked = v_changes,
          sources_added = v_added, needs_check = v_flag, skipped = v_skip, excluded = v_excluded, tokens_in = v_tin, tokens_out = v_tout
      where id = r.id and status = 'running';
    return pg_catalog.jsonb_build_object('ok', true, 'run_id', r.id, 'sources_seen', v_seen, 'records_new', v_new,
      'changes_linked', v_changes, 'sources_added', v_added, 'needs_check', v_flag, 'skipped', v_skip, 'excluded', v_excluded);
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
  v_lines uuid[];
  v_flagged uuid[];
  v_retired integer := 0;
  v_unlinked integer := 0;
  v_restored integer := 0;
  v_n integer;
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
  select coalesce(pg_catalog.array_agg(c.record_id), '{}') into v_created from public.app_ledger_record_changes c
    where c.workspace_id = r.workspace_id and c.run_id = r.id and c.action = 'created';
  select coalesce(pg_catalog.array_agg(c.line_id), '{}') into v_lines from public.app_ledger_record_changes c
    where c.workspace_id = r.workspace_id and c.run_id = r.id and c.action = 'source_added';
  select coalesce(pg_catalog.array_agg(c.record_id), '{}') into v_flagged from public.app_ledger_record_changes c
    where c.workspace_id = r.workspace_id and c.run_id = r.id and c.action = 'needs_check';

  if exists (select 1 from public.app_ledger_records x where x.id = any (v_created) and x.updated_at <> x.created_at) then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_CHANGED: a record of this run was edited afterwards';
  end if;
  if exists (select 1 from public.app_ledger_links l where l.target_record_id = any (v_created) and l.record_id <> all (v_created))
     or exists (select 1 from public.app_ledger_records x where x.superseded_by = any (v_created))
     or exists (select 1 from public.app_ledger_record_changes c where c.record_id = any (v_created) and c.run_id is distinct from r.id)
     or exists (select 1 from public.app_ledger_candidates x where x.workspace_id = r.workspace_id
         and (x.target_record_id = any (v_created) or x.result_record_id = any (v_created))) then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_REFERENCED: another record, request or candidate points to a record of this run';
  end if;
  -- 이 실행 뒤에 근거 줄·표시한 기록이 고쳐졌거나 지워졌으면 거절(같은 거래에서 남은 감사 기록은 created_at이 실행 끝과 같아 제외).
  if exists (select 1 from public.app_ledger_audit a
       where a.workspace_id = r.workspace_id and a.created_at > r.finished_at
         and ((a.target_table = 'record_sources' and a.target_id = any (v_lines))
           or (a.target_table = 'records' and a.target_id = any (v_flagged)))) then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_CHANGED: a line or record of this run was edited afterwards';
  end if;
  if exists (select 1 from public.app_ledger_record_changes c where c.record_id = any (v_flagged) and c.created_at > r.finished_at) then
    raise exception using errcode = '55000', message = 'LEDGER_AUTO_UNDO_CHANGED: a marked record was changed afterwards';
  end if;

  insert into public.app_ledger_audit (workspace_id, event, target_table, target_id, detail)
  values (r.workspace_id, 'note', 'auto_runs', r.id, pg_catalog.jsonb_build_object('action', 'auto_undo', 'records', pg_catalog.cardinality(v_created)));

  delete from public.app_ledger_record_sources where id = any (v_lines) and workspace_id = r.workspace_id;
  get diagnostics v_unlinked = row_count;

  update public.app_ledger_records x set validity = c.prev
    from (select ch.record_id, ch.detail ->> 'prev_validity' as prev from public.app_ledger_record_changes ch
            where ch.workspace_id = r.workspace_id and ch.run_id = r.id and ch.action = 'needs_check') c
    where x.id = c.record_id and x.workspace_id = r.workspace_id and x.validity = 'needs_check' and c.prev in ('current', 'fulfilled');
  get diagnostics v_restored = row_count;

  for v_id in select unnest(v_created) loop
    update public.app_ledger_records set validity = 'retired'
      where id = v_id and workspace_id = r.workspace_id and validity in ('current', 'needs_check', 'fulfilled');
    get diagnostics v_n = row_count;
    if v_n = 1 then
      v_retired := v_retired + 1;
      perform private.app_auto_ledger_log(r.workspace_id, v_id, 'retired', 'auto', r.id, null, null, null,
        '사용자가 취소 · ' || v_today, '{}'::jsonb, null);
    end if;
  end loop;

  update public.app_ledger_auto_runs set status = 'undone', undone_at = pg_catalog.now() where id = r.id and status = 'done';
  return pg_catalog.jsonb_build_object('run_id', r.id, 'status', 'undone', 'records_retired', v_retired,
    'sources_unlinked', v_unlinked, 'needs_check_restored', v_restored);
end
$$;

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

drop function public.app_ledger_tidy(uuid,jsonb);
drop function public.app_ledger_tidy_begin(uuid,boolean);
drop function public.app_auto_ledger_undo_change(uuid);
drop function private.app_ledger_tidy_retired(uuid);
drop function private.app_auto_ledger_replace(uuid,uuid,jsonb,timestamptz);
drop function private.app_ledger_task_add(uuid,uuid,uuid,jsonb);
drop function private.app_ledger_copy_lines(uuid,uuid,uuid);
drop function private.app_ledger_add_line(uuid,uuid,uuid,jsonb);
drop function private.app_ledger_touched_after(uuid,uuid,timestamptz);
drop function private.app_ledger_user_touched_at(uuid);
drop function private.app_ledger_follow_up_default();

delete from supabase_migrations.schema_migrations where version = '20261218110100' and name = 'ledger_commitment_fns';
commit;
