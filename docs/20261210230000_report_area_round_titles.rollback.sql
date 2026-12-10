begin;
-- 20261210230000_report_area_round_titles의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 표·함수·트리거 지우기를 받지 않는다).
-- 하는 일: ① 자동으로 채운 사업 영역·차수 중 지금도 그 값 그대로인 보고만 다시 비운다(사람이 그 뒤 다른 값·'없음'을 고른 보고는 그대로) — 노트는 거울이 '사업 보고' 바로 아래로 옮긴다.
--   ② 저장 때 채우기 트리거 둘·소급 실행 표·채운 기록 표 둘·새 함수를 지운다. ③ 거울·노트 저장 두 함수를 앞 원문(DB-1 거울·NTR4 저장)으로 되돌린다.
--   ④ 노트가 있는 보고 노트를 모두 다시 맞춰 제목·raw_text를 앞 모양(보고 제목·본문 글만)으로. ⑤ 기록 1행을 지운다.
-- 보고 노트 안 사람 글·사진은 그대로다. 보고 기록 내용은 바뀌지 않았다(사업 영역·차수 칸만).
set local lock_timeout = '5s';
set local statement_timeout = '300s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261210230000' and name = 'report_area_round_titles') <> 1
     or to_regclass('public.app_report_area_fills') is null or to_regclass('public.app_report_round_fills') is null then
    raise exception 'REPORT_AREA_ROUND_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop trigger if exists app_meetings_area_fill on public.app_meetings;
drop trigger if exists app_meetings_round_fill on public.app_meetings;

-- ① 자동으로 채운 값 그대로인 보고만 비운다(거울 트리거가 노트를 옮김).
update public.app_meetings m
   set business_area_id = null
  from public.app_report_area_fills f
 where f.meeting_id = m.id and f.workspace_id = m.workspace_id and m.business_area_id = f.area_id
   and m.project_id is null and not m.business_area_none;
update public.app_meetings m
   set round_no = null
  from public.app_report_round_fills f
 where f.meeting_id = m.id and f.workspace_id = m.workspace_id and m.round_no = f.round_no;

drop trigger if exists app_report_area_fill_run on public.app_report_area_fill_runs;
drop function if exists private.app_report_area_fill_run();
drop table if exists public.app_report_area_fill_runs;
drop table if exists public.app_report_area_fills;
drop table if exists public.app_report_round_fills;

-- ③ 두 함수 앞 원문.
create or replace function private.app_record_note_report_apply(p_meeting uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_note record;
  v_area uuid;
  v_root_area uuid;
  v_root_name text;
  v_step integer := 0;
  v_rep_root uuid;
  v_rep_name text;
  v_folder uuid;
  v_folder_name text;
  v_series text;
  v_series_id uuid;
  v_body jsonb := '[]'::jsonb;
  v_free jsonb := '[]'::jsonb;
  v_content jsonb;
  v_props jsonb;
  v_title text;
  s record;
begin
  select x.id, x.workspace_id, x.title, x.series_name, x.meeting_at, x.round_no, x.location, x.project_id, x.business_area_id,
         x.business_area_none, x.transcript_text, x.transcript_doc, x.notes, x.notes_doc, x.next_plan, x.deleted_at
    into m from public.app_meetings x where x.id = p_meeting;
  if not found then
    return;
  end if;
  select n.id, n.doc, n.title, n.record_props, n.metadata, n.parent_note_id, n.deleted_at into v_note from public.app_notes n
   where n.workspace_id = m.workspace_id and n.record_kind = 'report' and n.record_ref = m.id;
  -- 휴지통에 든 보고에 노트가 없으면 만들지 않는다.
  if v_note.id is null and m.deleted_at is not null then
    return;
  end if;
  -- 사업 영역 = 고른 꼬리표(없으면 연결 프로젝트)의 맨 위 프로젝트(같은 작업공간). '사업 영역 없음'이면 '사업 보고' 바로 아래.
  v_area := case when m.business_area_none then null else coalesce(m.business_area_id, m.project_id) end;
  if v_area is not null then
    v_root_area := v_area;
    loop
      select sp.id, sp.parent_id, sp.name into s from public.app_spaces sp where sp.id = v_root_area and sp.workspace_id = m.workspace_id;
      if not found then
        v_root_area := null;
        exit;
      end if;
      v_root_name := s.name;
      exit when s.parent_id is null or v_step >= 10;
      v_root_area := s.parent_id;
      v_step := v_step + 1;
    end loop;
  end if;
  v_rep_name := private.app_record_note_name(private.app_record_note_words(m.workspace_id, 'report_root'), '사업 보고', 40);
  v_rep_root := private.app_record_note_folder(m.workspace_id, 'report_root', null, v_rep_name, null);
  if v_root_area is not null then
    v_folder := private.app_record_note_folder(m.workspace_id, 'area', v_root_area, v_root_name, v_rep_root);
    v_folder_name := private.app_record_note_name(v_root_name, '사업 영역', 40);
  else
    v_folder := v_rep_root;
    v_folder_name := v_rep_name;
  end if;
  -- 묶음 노트(회의 이름이 있으면). 같은 사업 영역·같은 회의 이름의 휴지통 밖 묶음 노트 하나.
  v_series := nullif(private.app_record_note_name(m.series_name, '', 200), '');
  if v_series is not null and m.deleted_at is null then
    select n.id into v_series_id from public.app_notes n
     where n.workspace_id = m.workspace_id and n.record_kind = 'report_series' and n.deleted_at is null
       and coalesce(n.record_props ->> 'area_root_id', '') = coalesce(v_root_area::text, '') and n.record_props ->> 'series' = v_series;
    if v_series_id is null then
      insert into public.app_notes (workspace_id, kind, title, raw_text, doc, metadata, record_kind, record_props)
      values (m.workspace_id, 'note', v_series, '',
              pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', '[]'::jsonb)),
              pg_catalog.jsonb_build_object('folder_id', v_folder::text, 'folder', v_folder_name),
              'report_series', pg_catalog.jsonb_build_object('series', v_series, 'area_root_id', v_root_area::text))
      returning id into v_series_id;
    else
      update public.app_notes
         set metadata = coalesce(metadata, '{}'::jsonb) || pg_catalog.jsonb_build_object('folder_id', v_folder::text, 'folder', v_folder_name)
       where id = v_series_id and ((metadata ->> 'folder_id') is distinct from v_folder::text or (metadata ->> 'folder') is distinct from v_folder_name);
    end if;
  elsif v_series is not null then
    -- 휴지통에 든 보고는 자리를 바꾸지 않는다.
    v_series_id := v_note.parent_note_id;
  end if;
  -- 결과 블록: 결과 원문 + 특이사항 + 다음 할 일(비면 뺌).
  v_body := private.app_record_note_blocks(m.transcript_doc, m.transcript_text);
  if pg_catalog.btrim(coalesce(m.notes, '')) <> '' then
    v_body := v_body || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'heading', 'attrs', pg_catalog.jsonb_build_object('level', 3),
                'content', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'text', 'text', '특이사항'))))
              || private.app_record_note_blocks(m.notes_doc, m.notes);
  end if;
  if pg_catalog.btrim(coalesce(m.next_plan, '')) <> '' then
    v_body := v_body || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'heading', 'attrs', pg_catalog.jsonb_build_object('level', 3),
                'content', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'text', 'text', '다음 할 일'))))
              || private.app_record_note_paragraphs(m.next_plan);
  end if;
  if v_note.id is not null then
    select coalesce(pg_catalog.jsonb_agg(x.node order by x.i), '[]'::jsonb) into v_free
      from pg_catalog.jsonb_array_elements(
             case when pg_catalog.jsonb_typeof(v_note.doc -> 'doc' -> 'content') = 'array' then v_note.doc -> 'doc' -> 'content' else '[]'::jsonb end
           ) with ordinality x(node, i)
     where coalesce(x.node ->> 'type', '') not in ('record_body', 'record_line', 'record_detail');
  end if;
  v_content := pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'record_body', 'attrs', pg_catalog.jsonb_build_object('rid', m.id::text))
                 || case when pg_catalog.jsonb_array_length(v_body) > 0 then pg_catalog.jsonb_build_object('content', v_body) else '{}'::jsonb end) || v_free;
  v_title := private.app_record_note_name(m.title, '사업 보고', 200);
  v_props := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'meeting_id', m.id::text,
    'date', pg_catalog.to_char(m.meeting_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
    'at', pg_catalog.to_char(m.meeting_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'title', m.title, 'series', v_series, 'round', pg_catalog.to_jsonb(m.round_no), 'location', nullif(pg_catalog.btrim(coalesce(m.location, '')), ''),
    'area_id', v_area::text, 'area_root_id', v_root_area::text));
  if v_note.id is null then
    insert into public.app_notes (workspace_id, kind, title, raw_text, doc, metadata, parent_note_id, record_kind, record_ref, record_props, occurred_at)
    values (m.workspace_id, 'note', v_title, private.app_record_note_text(v_content),
            pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_content)),
            pg_catalog.jsonb_build_object('folder_id', v_folder::text, 'folder', v_folder_name),
            v_series_id, 'report', m.id, v_props, coalesce(m.meeting_at, pg_catalog.now()));
  else
    update public.app_notes
       set title = v_title,
           raw_text = private.app_record_note_text(v_content),
           doc = pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_content)),
           metadata = coalesce(metadata, '{}'::jsonb) || pg_catalog.jsonb_build_object('folder_id', v_folder::text, 'folder', v_folder_name),
           parent_note_id = v_series_id,
           record_props = v_props,
           updated_at = pg_catalog.now()
     where id = v_note.id
       and (doc -> 'doc' -> 'content' is distinct from v_content or title is distinct from v_title or record_props is distinct from v_props
            or (metadata ->> 'folder_id') is distinct from v_folder::text or (metadata ->> 'folder') is distinct from v_folder_name
            or parent_note_id is distinct from v_series_id);
    -- 휴지통: 보고를 휴지통에 넣으면 노트도(아래 하위 노트는 노트 휴지통 트리거가 함께), 되살리면 함께 들어간 노트만.
    if m.deleted_at is not null and v_note.deleted_at is null then
      update public.app_notes set deleted_at = m.deleted_at where id = v_note.id;
    elsif m.deleted_at is null and v_note.deleted_at is not null then
      update public.app_notes set deleted_at = null where id = v_note.id;
    end if;
  end if;
end
$$;

create or replace function public.app_record_note_save(p_note uuid, p_doc jsonb, p_base timestamptz, p_props jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  n record;
  v_org record;
  v_meet record;
  v_mine boolean;
  v_old jsonb;
  v_new jsonb;
  v_live jsonb := '{}'::jsonb;
  v_old_line jsonb := '{}'::jsonb;
  v_old_detail jsonb := '{}'::jsonb;
  v_new_detail jsonb := '{}'::jsonb;
  v_info jsonb := '{}'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_add jsonb := '[]'::jsonb;
  v_chg jsonb := '[]'::jsonb;
  v_gone uuid[] := '{}';
  v_cur text := null;
  v_rid text;
  v_day date;
  v_text text;
  v_detail text;
  v_changed boolean;
  e record;
  k text;
  v_title text;
  v_series text;
  v_loc text;
  v_round integer;
  v_added integer := 0;
  v_upd integer := 0;
  v_links jsonb := '{}'::jsonb;
  v_link_line jsonb := '{}'::jsonb;
  v_link_detail jsonb := '{}'::jsonb;
  v_link_seen jsonb := '{}'::jsonb;
  v_lcur text := null;
  v_trash integer := 0;
  v_at timestamptz;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'NOT_SIGNED_IN';
  end if;
  if p_note is null or p_base is null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  -- 노트 행으로만 작업공간을 정한다. 남의 노트·휴지통 노트는 '없음'과 같다.
  select x.id, x.workspace_id, x.record_kind, x.record_ref, x.doc, x.updated_at into n
    from public.app_notes x where x.id = p_note and x.deleted_at is null for update;
  if not found or not private.app_is_workspace_owner(n.workspace_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if n.record_kind is null or n.record_kind not in ('org', 'report') then
    raise exception using errcode = '22023', message = 'NOT_RECORD_NOTE';
  end if;
  if n.updated_at is distinct from p_base then
    raise exception using errcode = '40001', message = 'STALE';
  end if;
  -- 거울이 도는 중에는 부르지 않는다(되부름 고리 없음).
  if private.app_record_note_syncing() then
    raise exception using errcode = '55000', message = 'BUSY';
  end if;
  -- 본문 모양: ed1 문서, 1 MiB까지, 기록 블록은 맨 위 단에만.
  if pg_catalog.jsonb_typeof(p_doc) <> 'object' or p_doc ->> 'v' <> 'ed1' or pg_catalog.jsonb_typeof(p_doc -> 'doc') <> 'object'
     or coalesce(p_doc -> 'doc' ->> 'type', '') <> 'doc' or pg_catalog.jsonb_typeof(p_doc -> 'doc' -> 'content') <> 'array'
     or pg_catalog.octet_length(p_doc::text) > 1048576
     or pg_catalog.jsonb_path_exists(p_doc, 'lax $.doc.content[*].content.** ? (@.type == "record_line" || @.type == "record_detail" || @.type == "record_body")') then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_old := case when pg_catalog.jsonb_typeof(n.doc -> 'doc' -> 'content') = 'array' then n.doc -> 'doc' -> 'content' else '[]'::jsonb end;
  v_new := p_doc -> 'doc' -> 'content';

  if n.record_kind = 'report' then
    -- 보고 노트: 결과 블록은 그대로여야 하고(서버만), 날짜 줄·상세는 둘 수 없다. 틀 칸은 p_props로.
    select m.id, m.workspace_id, m.meeting_at, m.deleted_at into v_meet from public.app_meetings m
     where m.id = n.record_ref and m.workspace_id = n.workspace_id;
    if not found or v_meet.deleted_at is not null then
      raise exception using errcode = '55000', message = 'RECORD_PARENT_IN_TRASH';
    end if;
    if pg_catalog.jsonb_path_query_array(v_new, 'lax $[*] ? (@.type == "record_body" || @.type == "record_line" || @.type == "record_detail")')
       is distinct from pg_catalog.jsonb_path_query_array(v_old, 'lax $[*] ? (@.type == "record_body")') then
      raise exception using errcode = '42501', message = 'RECORD_NOTE_SERVER_PART';
    end if;
    if p_props is not null and (pg_catalog.jsonb_typeof(p_props) <> 'object'
       or exists (select 1 from pg_catalog.jsonb_object_keys(p_props) j(key) where j.key not in ('date', 'title', 'series', 'round', 'location'))) then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    if p_props ? 'date' then
      v_day := private.app_record_writeback_day(p_props ->> 'date');
      if v_day is null then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
    end if;
    if p_props ? 'title' then
      v_title := pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_props ->> 'title', ''), '[[:cntrl:]]+', ' ', 'g'));
      if v_title = '' or pg_catalog.char_length(v_title) > 200 then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
    end if;
    if p_props ? 'series' then
      v_series := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_props ->> 'series', ''), '[[:cntrl:]]+', ' ', 'g')), '');
      if pg_catalog.char_length(coalesce(v_series, '')) > 200 then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
    end if;
    if p_props ? 'location' then
      v_loc := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_props ->> 'location', ''), '[[:cntrl:]]+', ' ', 'g')), '');
      if pg_catalog.char_length(coalesce(v_loc, '')) > 200 then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
    end if;
    if p_props ? 'round' and pg_catalog.jsonb_typeof(p_props -> 'round') <> 'null' then
      if pg_catalog.jsonb_typeof(p_props -> 'round') <> 'number' or (p_props ->> 'round') !~ '^[0-9]{1,4}$' or (p_props ->> 'round')::integer < 1 then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
      v_round := (p_props ->> 'round')::integer;
    end if;
    insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
    v_mine := found;
    update public.app_notes
       set doc = p_doc, raw_text = private.app_record_note_text(v_new), updated_at = pg_catalog.now()
     where id = n.id;
    if p_props is not null and (p_props ? 'date' or p_props ? 'title' or p_props ? 'series' or p_props ? 'round' or p_props ? 'location') then
      update public.app_meetings
         set meeting_at = case when p_props ? 'date'
                               then ((v_day + coalesce((meeting_at at time zone 'Asia/Seoul')::time, time '12:00')) at time zone 'Asia/Seoul')
                               else meeting_at end,
             title = case when p_props ? 'title' then v_title else title end,
             series_name = case when p_props ? 'series' then v_series else series_name end,
             round_no = case when p_props ? 'round' then v_round else round_no end,
             location = case when p_props ? 'location' then v_loc else location end
       where id = v_meet.id and workspace_id = n.workspace_id and deleted_at is null;
      get diagnostics v_upd = row_count;
    end if;
    if v_mine then
      delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
    end if;
    select x.updated_at into v_at from public.app_notes x where x.id = n.id;
    return pg_catalog.jsonb_build_object('ok', true, 'updated_at', v_at, 'added', 0, 'changed', v_upd, 'trashed', 0);
  end if;

  -- 조직 노트. 조직은 노트 행의 작업공간 것이고 휴지통 밖이어야 한다.
  if p_props is not null then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select s.id, s.workspace_id, s.deleted_at into v_org from public.app_suborganizations s
   where s.id = n.record_ref and s.workspace_id = n.workspace_id;
  if not found or v_org.deleted_at is not null then
    raise exception using errcode = '55000', message = 'RECORD_PARENT_IN_TRASH';
  end if;
  -- 이 조직의 휴지통 밖 기록 id(휴지통 행은 직접 거른다).
  select coalesce(pg_catalog.jsonb_object_agg(u.id::text, true), '{}'::jsonb) into v_live
    from public.app_suborganization_updates u where u.organization_id = v_org.id and u.deleted_at is null;
  -- 이 조직의 휴지통 밖 연결 기록(연결 줄 id) — 서버만 맞추는 줄.
  select coalesce(pg_catalog.jsonb_object_agg(l.id::text, true), '{}'::jsonb) into v_links
    from public.app_record_links l join public.app_notes b on b.id = l.note_id
   where l.organization_id = v_org.id and l.workspace_id = n.workspace_id and l.status = 'confirmed' and l.google_task_id is null
     and b.workspace_id = n.workspace_id and b.kind = 'basket' and b.deleted_at is null and b.record_kind is null;
  -- 지금 노트(서버가 맞춘 모양)의 날짜 줄·상세.
  v_cur := null;
  for e in select x.node from pg_catalog.jsonb_array_elements(v_old) with ordinality x(node, i) order by x.i loop
    if e.node ->> 'type' = 'record_line' and (e.node -> 'attrs' ->> 'rid') is not null and v_live ? (e.node -> 'attrs' ->> 'rid') then
      v_cur := e.node -> 'attrs' ->> 'rid';
      v_lcur := null;
      v_old_line := v_old_line || pg_catalog.jsonb_build_object(v_cur, e.node);
    elsif e.node ->> 'type' = 'record_line' and (e.node -> 'attrs' ->> 'rid') is not null and v_links ? (e.node -> 'attrs' ->> 'rid') then
      v_cur := null;
      v_lcur := e.node -> 'attrs' ->> 'rid';
      v_link_line := v_link_line || pg_catalog.jsonb_build_object(v_lcur, e.node);
    elsif e.node ->> 'type' = 'record_line' then
      v_cur := null;
      v_lcur := null;
    elsif e.node ->> 'type' = 'record_detail' and v_cur is not null then
      v_old_detail := v_old_detail || pg_catalog.jsonb_build_object(v_cur, coalesce(e.node -> 'content', '[]'::jsonb));
    elsif e.node ->> 'type' = 'record_detail' and v_lcur is not null then
      v_link_detail := v_link_detail || pg_catalog.jsonb_build_object(v_lcur, e.node);
    end if;
  end loop;
  -- 새 본문: 날짜 줄마다 기록 id를 정하고(이 조직의 휴지통 밖 기록이면 그대로, 아니면 서버가 새로), 상세는 바로 위 날짜 줄에 붙인다.
  v_cur := null;
  v_lcur := null;
  for e in select x.node from pg_catalog.jsonb_array_elements(v_new) with ordinality x(node, i) order by x.i loop
    if pg_catalog.jsonb_typeof(e.node) <> 'object' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    -- 연결 기록 줄·상세: 읽은 그대로만(한 번씩), 기록 표에는 쓰지 않는다.
    if e.node ->> 'type' = 'record_line' and v_link_line ? coalesce(e.node -> 'attrs' ->> 'rid', '') then
      v_rid := e.node -> 'attrs' ->> 'rid';
      if e.node is distinct from v_link_line -> v_rid or v_link_seen ? v_rid then
        raise exception using errcode = '42501', message = 'RECORD_NOTE_SERVER_PART';
      end if;
      v_link_seen := v_link_seen || pg_catalog.jsonb_build_object(v_rid, true);
      v_cur := null;
      v_lcur := v_rid;
      v_out := v_out || pg_catalog.jsonb_build_array(e.node);
      continue;
    end if;
    if e.node ->> 'type' = 'record_detail' and v_cur is null and v_lcur is not null then
      if e.node is distinct from v_link_detail -> v_lcur or v_link_seen ? ('detail:' || v_lcur) then
        raise exception using errcode = '42501', message = 'RECORD_NOTE_SERVER_PART';
      end if;
      v_link_seen := v_link_seen || pg_catalog.jsonb_build_object('detail:' || v_lcur, true);
      v_out := v_out || pg_catalog.jsonb_build_array(e.node);
      continue;
    end if;
    if e.node ->> 'type' = 'record_line' then
      v_lcur := null;
      v_rid := e.node -> 'attrs' ->> 'rid';
      if v_rid is null or not (v_old_line ? v_rid) or v_info ? v_rid then
        v_rid := pg_catalog.gen_random_uuid()::text;
      end if;
      v_text := pg_catalog.btrim(private.app_record_writeback_plain(e.node -> 'content'), E' \n\r\t');
      if v_text = '' then
        raise exception using errcode = '22023', message = 'RECORD_LINE_EMPTY';
      end if;
      if pg_catalog.char_length(v_text) > 20000 then
        raise exception using errcode = '22023', message = 'RECORD_LINE_TOO_LONG';
      end if;
      v_day := null;
      if (e.node -> 'attrs' ->> 'date') is not null then
        v_day := private.app_record_writeback_day(e.node -> 'attrs' ->> 'date');
        if v_day is null then
          raise exception using errcode = '22023', message = 'BAD_INPUT';
        end if;
      end if;
      v_info := v_info || pg_catalog.jsonb_build_object(v_rid, pg_catalog.jsonb_build_object(
        'text', v_text, 'day', v_day, 'new', not (v_old_line ? v_rid)));
      v_cur := v_rid;
      v_out := v_out || pg_catalog.jsonb_build_array(pg_catalog.jsonb_set(e.node, '{attrs}',
        coalesce(e.node -> 'attrs', '{}'::jsonb) || pg_catalog.jsonb_build_object('rid', v_rid)));
    elsif e.node ->> 'type' = 'record_detail' then
      if v_cur is null or v_new_detail ? v_cur then
        raise exception using errcode = '22023', message = 'BAD_INPUT';
      end if;
      v_new_detail := v_new_detail || pg_catalog.jsonb_build_object(v_cur,
        case when pg_catalog.jsonb_typeof(e.node -> 'content') = 'array' then e.node -> 'content' else '[]'::jsonb end);
      v_out := v_out || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'record_detail',
        'attrs', pg_catalog.jsonb_build_object('rid', v_cur)) || case when pg_catalog.jsonb_typeof(e.node -> 'content') = 'array'
          then pg_catalog.jsonb_build_object('content', e.node -> 'content') else '{}'::jsonb end);
    elsif e.node ->> 'type' = 'record_body' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    else
      v_out := v_out || pg_catalog.jsonb_build_array(e.node);
    end if;
  end loop;
  -- 연결 기록 줄·상세는 뺄 수 없다(서버만 맞추는 줄 — 연결은 조직 화면·잊지 말기에서 뺀다).
  if exists (select 1 from pg_catalog.jsonb_object_keys(v_link_line) j(key) where not (v_link_seen ? j.key))
     or exists (select 1 from pg_catalog.jsonb_object_keys(v_link_detail) j(key) where not (v_link_seen ? ('detail:' || j.key))) then
    raise exception using errcode = '42501', message = 'RECORD_NOTE_SERVER_PART';
  end if;
  -- 바뀐 것 모으기: 새 줄 / 글·날짜·상세가 바뀐 줄 / 사라진 줄(휴지통).
  for k in select j.key from pg_catalog.jsonb_object_keys(v_info) j(key) loop
    v_detail := nullif(pg_catalog.btrim(private.app_record_note_text(coalesce(v_new_detail -> k, '[]'::jsonb)), E' \n\r\t'), '');
    if pg_catalog.char_length(coalesce(v_detail, '')) > 20000 then
      raise exception using errcode = '22023', message = 'RECORD_LINE_TOO_LONG';
    end if;
    if (v_info -> k ->> 'new')::boolean then
      v_add := v_add || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', k, 'raw_text', v_info -> k ->> 'text',
        'day', v_info -> k ->> 'day', 'detail_text', v_detail));
    else
      v_changed := false;
      if v_info -> k ->> 'text' is distinct from pg_catalog.btrim(private.app_record_writeback_plain(v_old_line -> k -> 'content'), E' \n\r\t') then
        v_changed := true;
      end if;
      if (v_info -> k ->> 'day') is not null and (v_info -> k ->> 'day') is distinct from (v_old_line -> k -> 'attrs' ->> 'date') then
        v_changed := true;
      end if;
      if coalesce(v_new_detail -> k, '[]'::jsonb) is distinct from coalesce(v_old_detail -> k, '[]'::jsonb) then
        v_changed := true;
      end if;
      if v_changed then
        v_chg := v_chg || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', k,
          'raw_text', v_info -> k ->> 'text',
          'text_changed', v_info -> k ->> 'text' is distinct from pg_catalog.btrim(private.app_record_writeback_plain(v_old_line -> k -> 'content'), E' \n\r\t'),
          'day', case when (v_info -> k ->> 'day') is distinct from (v_old_line -> k -> 'attrs' ->> 'date') then v_info -> k ->> 'day' end,
          'detail_changed', coalesce(v_new_detail -> k, '[]'::jsonb) is distinct from coalesce(v_old_detail -> k, '[]'::jsonb),
          'detail_text', v_detail));
      end if;
    end if;
  end loop;
  select coalesce(pg_catalog.array_agg(j.key::uuid), '{}') into v_gone
    from pg_catalog.jsonb_object_keys(v_old_line) j(key) where not (v_info ? j.key);

  insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
  v_mine := found;
  -- ① 노트 본문(새 줄에 서버 id를 붙인 모양)을 먼저 둔다: 아래 문장마다 도는 거울이 사람 글을 그 기록 id 자리에 맞춘다.
  update public.app_notes
     set doc = pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_out)),
         raw_text = private.app_record_note_text(v_out), updated_at = pg_catalog.now()
   where id = n.id;
  -- ② 새 기록(먼저 넣어야 그 아래 사람 글이 새 줄 자리에 남는다).
  if pg_catalog.jsonb_array_length(v_add) > 0 then
    insert into public.app_suborganization_updates (id, organization_id, raw_text, detail_text, occurred_at, created_by, updated_at)
    select a.id, v_org.id, a.raw_text, a.detail_text,
           case when a.day is null then pg_catalog.now() else ((a.day + time '12:00') at time zone 'Asia/Seoul') end,
           v_uid, pg_catalog.now()
      from pg_catalog.jsonb_to_recordset(v_add) a(id uuid, raw_text text, day date, detail_text text);
    get diagnostics v_added = row_count;
  end if;
  -- ③ 고친 기록(글을 고치면 서식 사본 doc은 비운다 — 줄 글은 서식 없는 한 줄로 저장).
  if pg_catalog.jsonb_array_length(v_chg) > 0 then
    update public.app_suborganization_updates
       set raw_text = c.raw_text,
           doc = case when c.text_changed then null else public.app_suborganization_updates.doc end,
           occurred_at = case when c.day is null then public.app_suborganization_updates.occurred_at
                              else ((c.day + (public.app_suborganization_updates.occurred_at at time zone 'Asia/Seoul')::time) at time zone 'Asia/Seoul') end,
           detail_text = case when c.detail_changed then c.detail_text else public.app_suborganization_updates.detail_text end,
           updated_at = pg_catalog.now()
      from pg_catalog.jsonb_to_recordset(v_chg) c(id uuid, raw_text text, text_changed boolean, day date, detail_changed boolean, detail_text text)
     where public.app_suborganization_updates.id = c.id and public.app_suborganization_updates.organization_id = v_org.id
       and public.app_suborganization_updates.deleted_at is null;
    get diagnostics v_upd = row_count;
  end if;
  -- ④ 날짜 줄이 사라진 기록은 휴지통(조직 기록 [삭제]와 같은 표시 칸).
  if pg_catalog.cardinality(v_gone) > 0 then
    update public.app_suborganization_updates
       set deleted_at = pg_catalog.now()
     where id = any (v_gone) and organization_id = v_org.id and deleted_at is null;
    get diagnostics v_trash = row_count;
  end if;
  if v_mine then
    delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
  end if;
  select x.updated_at into v_at from public.app_notes x where x.id = n.id;
  return pg_catalog.jsonb_build_object('ok', true, 'updated_at', v_at, 'added', v_added, 'changed', v_upd, 'trashed', v_trash);
end
$$;

revoke all on function private.app_record_note_report_apply(uuid) from public, anon, authenticated, service_role;
revoke all on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) to authenticated;

drop function if exists private.app_report_area_fill();
drop function if exists private.app_report_round_next();
drop function if exists private.app_report_round_backfill(uuid);
drop function if exists private.app_report_area_by_name(uuid, text, text);
drop function if exists private.app_report_area_guess(uuid, uuid, text, text);
drop function if exists private.app_report_area_root(uuid, uuid);
drop function if exists private.app_record_note_report_raw(text, text, jsonb);
drop function if exists private.app_report_area_head(text);
drop function if exists private.app_report_area_key(text);

-- ④ 노트가 있는 보고 노트를 모두 앞 모양으로 다시 맞춘다(같은 거울 함수, 실패하면 다시 맞출 일에 남음).
do $$
declare
  v_id uuid;
begin
  for v_id in
    select m.id from public.app_meetings m
     where exists (select 1 from public.app_notes n where n.workspace_id = m.workspace_id and n.record_kind = 'report' and n.record_ref = m.id)
     order by m.workspace_id, m.meeting_at nulls last, m.id
  loop
    perform private.app_record_note_sync('report', v_id);
  end loop;
  if (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_report_apply(uuid)') and md5(prosrc) = '229c54b014bc98731c9bd6df4876493a') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)') and md5(prosrc) = '199c3a1421cf5cce8fd541f981804537') <> 1
     or exists (select 1 from public.app_record_note_sync_marks) then
    raise exception 'REPORT_AREA_ROUND_ROLLBACK_CHECK_FAILED; stop';
  end if;
end
$$;

delete from supabase_migrations.schema_migrations where version = '20261210230000' and name = 'report_area_round_titles';
commit;
