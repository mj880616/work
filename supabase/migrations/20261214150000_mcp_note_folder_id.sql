begin;
-- WORKNOTE PR-5(요청 #4393, 설계 docs/design/work-notes-library.md 3절 사실 8·7절 PR-5): Claude 연결 노트 쓰기의 폴더를 id로도 받는다.
--
-- 무엇: public.app_mcp_write(text, jsonb) 하나를 같은 이름·같은 서명·SECURITY INVOKER·search_path ''·같은 실행권(authenticated만)으로 다시 만든다.
--   바뀌는 곳은 세 군데뿐이다 — web2_note_create·web2_note_edit의 folder가 폴더 id(UUID 모양)면 이 작업공간 폴더 중 그 id 하나를 고르고
--   (없으면 지금처럼 이름으로 찾음 → 남의 폴더 id는 NOT_FOUND, 이름 겹침은 여전히 AMBIGUOUS), web2_record_get 노트 결과에 folder_id 한 칸을 더한다
--   (지금 들어 있는 폴더의 id — 같은 폴더로 다른 노트를 옮길 때 쓴다). 업무 메모 거울(work_root·work) 폴더도 다른 폴더와 똑같이 id로 받는다.
--   잠긴 폴더 LOCKED, 작업공간(열쇠로 정함), 주인만(RLS·INVOKER), 문지기(허용 표·쓰기 스위치·1분 10번·하루 100번), 판 확인, 상한, 기록 1행은 그대로다.
--   노트 폴더 표에는 휴지통 칸이 없다(지운 폴더는 행이 없어 NOT_FOUND). 표·칸·정책·권한·다른 함수·자료는 바꾸지 않는다.
-- 안전: 지금 운영 함수 원문 해시가 저장소 원문(20261212130000)과 다르면 멈춘다(그사이 다른 손이 고쳤으면 덮지 않음).
-- 짝: docs/20261214150000_mcp_note_folder_id.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261214150000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261212130000' and name = 'mcp_claude_open_all') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_write(text,jsonb)')
           and not prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '110d07f9ffa893b211414f8273a203e2') <> 1
     or to_regclass('public.app_note_folders') is null then
    raise exception 'MCP_NOTE_FOLDER_ID_PREREQUISITE_CHANGED: schema differs; stop';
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
        'folder_id', case when v_note.metadata ->> 'folder_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_note.metadata ->> 'folder_id' end,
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
      -- WN-5: 폴더 id(이 작업공간 폴더)면 정확히 그 폴더, 아니면 지금처럼 이름(겹치면 AMBIGUOUS). 남의 폴더 id는 이름 찾기로 넘어가 NOT_FOUND.
      v_n := 0;
      if v_folder ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select pg_catalog.count(*)::integer, (pg_catalog.array_agg(f.id))[1] into v_n, v_folder_id
          from public.app_note_folders f where f.workspace_id = v_ws and f.id = pg_catalog.lower(v_folder)::uuid;
      end if;
      if v_n = 0 then
        select pg_catalog.count(*)::integer, (pg_catalog.array_agg(f.id))[1] into v_n, v_folder_id
          from public.app_note_folders f where f.workspace_id = v_ws and pg_catalog.lower(f.name) = pg_catalog.lower(v_folder);
      end if;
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
      -- WN-5: 폴더 id(이 작업공간 폴더)면 정확히 그 폴더, 아니면 지금처럼 이름(겹치면 AMBIGUOUS). 남의 폴더 id는 이름 찾기로 넘어가 NOT_FOUND.
      v_n := 0;
      if v_folder ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select pg_catalog.count(*)::integer, (pg_catalog.array_agg(f.id))[1] into v_n, v_folder_id
          from public.app_note_folders f where f.workspace_id = v_ws and f.id = pg_catalog.lower(v_folder)::uuid;
      end if;
      if v_n = 0 then
        select pg_catalog.count(*)::integer, (pg_catalog.array_agg(f.id))[1] into v_n, v_folder_id
          from public.app_note_folders f where f.workspace_id = v_ws and pg_catalog.lower(f.name) = pg_catalog.lower(v_folder);
      end if;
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

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261214150000', 'mcp_note_folder_id', array['WORKNOTE PR-5: public.app_mcp_write(text, jsonb) recreated with the same name, signature, SECURITY INVOKER, empty search_path and authenticated-only execute; web2_note_create and web2_note_edit folder now also takes a folder id of the caller workspace (otherwise the name lookup as before, so ambiguous names still fail and another workspace id is not found), and web2_record_get for a note returns folder_id; locks, gate, rate limits, version checks and logs unchanged; no table, column, policy, grant or other function change']);
commit;
