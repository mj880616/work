begin;
-- 20261212130000_mcp_claude_open_all의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 함수 원문 되돌리기라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 바꾼 함수 7개를 앞 원문 그대로 다시 만들고, 더한 함수 15개를 지우고, 새 도구·새 종류·대체 동작의 Claude 호출 기록 줄(내용 없음)을 지운 뒤
--   기록 표 검사 3개를 앞 목록으로, 가족 영역 기본값을 꺼짐으로 돌리고, 기록 1행을 지운다.
-- 자료는 되돌리지 않는다: Claude가 이미 더한 원장 기록·대체 표시, 통화 사용자 값, 가족 줄 상태는 그대로 남는다(필요하면 먼저 화면 'Claude가 수정한 것'에서 되돌린다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261212130000' and name = 'mcp_claude_open_all') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_write(text,jsonb)') and not prosecdef and md5(prosrc) = '110d07f9ffa893b211414f8273a203e2') <> 1 then
    raise exception 'MCP_CLAUDE_OPEN_ALL_ROLLBACK_BLOCKED: migration record or function differs';
  end if;
end
$$;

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
  v_allowed := case p_tool
    when 'web2_record_get' then array['kind', 'id', 'day', 'page']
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
    if v_page < 1 or v_page > 200 then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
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
  if p_tool is null or p_tool not in ('web2_record_get', 'web2_note_create', 'web2_note_edit', 'web2_update_create', 'web2_update_edit',
      'web2_trash', 'web2_work_line_add', 'web2_org_record_add', 'web2_org_record_edit', 'web2_business_record_add', 'web2_business_record_edit',
      'web2_attach_file', 'web2_attach_drive_file') then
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

create or replace function private.app_mcp_w_note_blocked(p_meta jsonb, p_ai boolean, p_locks jsonb)
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select p_ai is not true
      or coalesce(p_meta ->> 'family_list', '') = 'true' or coalesce(p_meta ->> 'family_past', '') = 'true'
      or (coalesce(p_meta ->> 'folder_id', '') <> '' and coalesce(p_locks -> 'covered', '[]'::jsonb) ? (p_meta ->> 'folder_id'))
      or (coalesce(p_meta ->> 'folder_id', '') = '' and pg_catalog.btrim(coalesce(p_meta ->> 'folder', '')) <> ''
          and coalesce(p_locks -> 'top_names', '[]'::jsonb) ? pg_catalog.btrim(p_meta ->> 'folder'))
$$;
revoke all on function private.app_mcp_w_note_blocked(jsonb, boolean, jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_note_blocked(jsonb, boolean, jsonb) to authenticated;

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
     where n.workspace_id = v_ws and n.kind = 'note' and n.deleted_at is null and n.ai_export_allowed is true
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
    'withheld', pg_catalog.jsonb_build_object('excluded_kinds', pg_catalog.jsonb_build_array('diary', 'basket', 'work', 'call', 'transcript', 'family')));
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
     where n.workspace_id = v_ws and n.kind = 'basket' and n.deleted_at is null and n.ai_export_allowed is true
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
           where n.id = v_id and n.workspace_id = v_ws and n.kind = 'basket' and n.deleted_at is null and n.ai_export_allowed is true) k
   where not (k.folder_id is not null and k.folder_id = any (v_covered))
     and not (k.folder_id is null and k.folder_label is not null and k.folder_label = any (v_top_names));
  perform private.app_mcp_gate_done('web2_basket_get', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', false, 'withheld', pg_catalog.jsonb_build_object(), 'untrusted_text', true);
end
$$;
revoke all on function public.app_mcp_basket_get(text, integer) from public, anon, service_role;
grant execute on function public.app_mcp_basket_get(text, integer) to authenticated;

create or replace function public.app_mcp_ledger_get(p_ledger_id text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id text := private.app_mcp_arg(p_ledger_id, 20);
  v_ws uuid;
  v_r public.app_ledger_records%rowtype;
  v_records jsonb := '[]'::jsonb;
  v_withheld integer := 0;
  v_hidden_sources integer := 0;
begin
  if v_id is null or v_id !~ '^[A-Z]{2,5}-[0-9]{1,6}$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_ws := private.app_mcp_gate('ledger_get');
  select r.* into v_r from public.app_ledger_records r
   where r.workspace_id = v_ws and r.ledger_id = v_id and r.scope = 'work';
  if found then
    if v_r.sensitivity = 'S2' then
      v_withheld := 1;
      v_records := pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', 'ledger', 'ledger_id', v_r.ledger_id, 'kind', v_r.kind, 'date', v_r.date_start,
        'title', private.app_mcp_clip(v_r.title, 300), 'validity', v_r.validity, 'sensitivity', 'S2'));
    else
      select pg_catalog.count(*)::integer into v_hidden_sources
        from public.app_ledger_record_sources rs join public.app_ledger_sources s on s.id = rs.source_id
       where rs.record_id = v_r.id and (s.sensitivity = 'S2' or s.status <> 'active');
      v_withheld := v_hidden_sources;
      v_records := pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', 'ledger', 'ledger_id', v_r.ledger_id, 'kind', v_r.kind, 'date', v_r.date_start, 'end_date', v_r.date_end,
        'date_precision', v_r.date_precision, 'title', private.app_mcp_clip(v_r.title, 300), 'validity', v_r.validity,
        'sensitivity', v_r.sensitivity, 'importance', v_r.importance, 'summary', private.app_mcp_clip(v_r.summary, 300),
        'topic', (select private.app_mcp_clip(t.name, 80) from public.app_ledger_topics t where t.id = v_r.topic_id),
        'superseded_by', (select x.ledger_id from public.app_ledger_records x where x.id = v_r.superseded_by),
        'organizations', coalesce((select pg_catalog.jsonb_agg(distinct private.app_mcp_clip(o.name, 120))
                                     from public.app_ledger_links l join public.app_ledger_organizations o on o.id = l.target_organization_id
                                    where l.record_id = v_r.id), '[]'::jsonb),
        'projects', coalesce((select pg_catalog.jsonb_agg(distinct private.app_mcp_clip(s.name, 100))
                                from public.app_ledger_links l join public.app_spaces s on s.id = l.target_project_id
                               where l.record_id = v_r.id), '[]'::jsonb),
        'sources', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                'ledger_id', s.ledger_id, 'title', private.app_mcp_clip(s.title, 300), 'doc_type', s.doc_type, 'date', s.source_date)
                                order by s.source_date desc nulls last, s.ledger_id)
                               from public.app_ledger_record_sources rs join public.app_ledger_sources s on s.id = rs.source_id
                              where rs.record_id = v_r.id and s.sensitivity <> 'S2' and s.status = 'active'), '[]'::jsonb),
        'links', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                              'ledger_id', x.ledger_id, 'title', private.app_mcp_clip(x.title, 300), 'relation', l.relation,
                              'direction', case when l.record_id = v_r.id then 'to' else 'from' end)
                              order by x.ledger_id)
                             from public.app_ledger_links l
                             join public.app_ledger_records x
                               on x.id = case when l.record_id = v_r.id then l.target_record_id else l.record_id end
                            where (l.record_id = v_r.id and l.target_record_id is not null) or l.target_record_id = v_r.id), '[]'::jsonb)));
    end if;
  end if;
  perform private.app_mcp_gate_done('ledger_get', pg_catalog.jsonb_array_length(v_records), v_withheld);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', false,
    'withheld', pg_catalog.jsonb_build_object('s2_summaries', case when v_r.sensitivity = 'S2' then 1 else 0 end,
      's2_sources', v_hidden_sources));
end
$$;
revoke all on function public.app_mcp_ledger_get(text) from public, anon, service_role;
grant execute on function public.app_mcp_ledger_get(text) to authenticated;

drop function public.app_mcp_ledger_search(text, text, text, text, date, date, boolean, integer);
drop function public.app_mcp_write_undo_ext(uuid);
drop function private.app_mcp_write_ext(text, jsonb);
drop function private.app_mcp_w_record_get_more(uuid, text, jsonb, integer);
drop function private.app_mcp_w_family_line_set(jsonb);
drop function private.app_mcp_w_call_edit(jsonb);
drop function private.app_mcp_w_ledger_supersede(jsonb);
drop function private.app_mcp_w_ledger_add(jsonb);
drop function private.app_mcp_w_ledger_fields(jsonb, text);
drop function private.app_mcp_w_ledger_pick(uuid, text, text);
drop function private.app_mcp_w_ledger_shape(uuid);
drop function private.app_mcp_w_area_open(text);
drop function private.app_mcp_w_pick(jsonb, text, text[]);
drop function private.app_mcp_w_keys(jsonb, text[]);
drop function private.app_mcp_write_ext_tools();

delete from public.app_mcp_write_log where tool in ('web2_ledger_add', 'web2_ledger_supersede', 'web2_call_edit', 'web2_family_line_set')
   or kind in ('ledger', 'call', 'family_line') or action = 'supersede';
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_action_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_action_check check (action in ('read', 'create', 'edit', 'trash', 'append', 'attach'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_kind_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_kind_check check (kind in ('note', 'update', 'work', 'org_record', 'business_record'));
alter table public.app_mcp_write_log drop constraint app_mcp_write_log_tool_check;
alter table public.app_mcp_write_log add constraint app_mcp_write_log_tool_check check (tool in ('web2_record_get', 'web2_note_create', 'web2_note_edit', 'web2_update_create', 'web2_update_edit',
    'web2_trash', 'web2_work_line_add', 'web2_org_record_add', 'web2_org_record_edit', 'web2_business_record_add', 'web2_business_record_edit',
    'web2_attach_file', 'web2_attach_drive_file'));
alter table public.app_mcp_settings alter column area_family set default false;

delete from supabase_migrations.schema_migrations where version = '20261212130000' and name = 'mcp_claude_open_all';
commit;
