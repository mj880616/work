begin;
-- 20261211030000_record_notes_top_blank의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 함수 지우기를 받지 않는다).
-- 하는 일: ① 거울 함수 셋을 앞 원문(회차 NTR6·묶음 NTR6·조직 NTR4)으로 되돌린다. ② 서버가 더한 맨 위 빈 줄(빈 문단 모양 그대로이고
--   바로 아래가 서버 블록이거나 본문에 그것 하나뿐인 것)을 휴지통 밖 기록 노트에서 뺀다 — 사람이 거기 글을 썼으면 그대로.
--   ③ 소급 실행 표·트리거·함수, 도움 함수 둘과 migration 기록을 지운다. 결과 블록 위에 사람이 쓴 글은 옛 규칙대로 다음 맞추기 때 결과 블록 아래로 내려간다.
set local lock_timeout = '5s';
set local statement_timeout = '300s';
lock table public.app_notes, public.app_note_folders, public.app_meetings, public.app_spaces in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211030000' and name = 'record_notes_top_blank') <> 1
     or to_regprocedure('private.app_record_note_top_blank(jsonb)') is null then
    raise exception 'RECORD_NOTES_TOP_BLANK_ROLLBACK_PREREQUISITE; stop';
  end if;
end
$$;

-- ① 거울 함수 셋을 앞 원문으로.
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
  v_raw text;
  s record;
  v_series_root uuid;
  v_series_folder uuid;
  v_series_folder_name text;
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
  -- 묶음 노트(회의 이름이 있으면). NTR6: 한 작업공간·한 회의 이름에 묶음 노트는 하나(사업 영역은 열쇠가 아니다).
  -- 묶음 노트의 자리 = 그 회의 이름의 가장 최근 보고 중 사업 영역(또는 '없음')을 정한 보고의 사업 영역(private.app_report_series_place).
  -- 영역이 바뀌면 같은 묶음 노트를 옮기고(새로 만들지 않음), 둘 이상이면 하나로 합친다(private.app_report_series_note). 회차 노트는 묶음 노트와 같은 폴더.
  v_series := nullif(private.app_record_note_name(m.series_name, '', 200), '');
  if v_series is not null and m.deleted_at is null then
    v_series_root := private.app_report_series_place(m.workspace_id, v_series);
    if v_series_root is not distinct from v_root_area then
      v_series_folder := v_folder;
      v_series_folder_name := v_folder_name;
    elsif v_series_root is not null then
      select sp.name into v_series_folder_name from public.app_spaces sp where sp.id = v_series_root and sp.workspace_id = m.workspace_id;
      v_series_folder := private.app_record_note_folder(m.workspace_id, 'area', v_series_root, v_series_folder_name, v_rep_root);
      v_series_folder_name := private.app_record_note_name(v_series_folder_name, '사업 영역', 40);
    else
      v_series_folder := v_rep_root;
      v_series_folder_name := v_rep_name;
    end if;
    v_series_id := private.app_report_series_note(m.workspace_id, v_series, v_series_root, v_series_folder, v_series_folder_name);
    v_folder := v_series_folder;
    v_folder_name := v_series_folder_name;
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
  -- NTR5(사용자 추가 요청 ③): 보고 노트(회차·혼자인 보고 모두) 제목 = 'YYMMDD_제N차_이름'(서울 날짜 6자리, 차수 없으면 'YYMMDD_이름',
  -- 회의 일시가 없으면 날짜 부분 없이). 이름 = 회의 이름(없으면 보고 제목). 묶음 노트 제목은 회의 이름 그대로.
  v_title := pg_catalog.concat(
    case when m.meeting_at is not null then pg_catalog.to_char(m.meeting_at at time zone 'Asia/Seoul', 'YYMMDD') || '_' end,
    case when m.round_no is not null then '제' || m.round_no::text || '차_' end);
  v_title := v_title || private.app_record_note_name(coalesce(v_series, m.title), '사업 보고', 200 - pg_catalog.char_length(v_title));
  -- NTR5: 찾기용 사본 첫 줄에 회의 이름(제목이 다르면 다음 줄에 제목) — 날짜 제목이어도 회의 이름으로 찾힌다.
  v_raw := private.app_record_note_report_raw(m.series_name, m.title, v_content);
  v_props := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'meeting_id', m.id::text,
    'date', pg_catalog.to_char(m.meeting_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
    'at', pg_catalog.to_char(m.meeting_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'title', m.title, 'series', v_series, 'round', pg_catalog.to_jsonb(m.round_no), 'location', nullif(pg_catalog.btrim(coalesce(m.location, '')), ''),
    'area_id', v_area::text, 'area_root_id', v_root_area::text));
  if v_note.id is null then
    insert into public.app_notes (workspace_id, kind, title, raw_text, doc, metadata, parent_note_id, record_kind, record_ref, record_props, occurred_at)
    values (m.workspace_id, 'note', v_title, v_raw,
            pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_content)),
            pg_catalog.jsonb_build_object('folder_id', v_folder::text, 'folder', v_folder_name),
            v_series_id, 'report', m.id, v_props, coalesce(m.meeting_at, pg_catalog.now()));
  else
    update public.app_notes
       set title = v_title,
           raw_text = v_raw,
           doc = pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_content)),
           metadata = coalesce(metadata, '{}'::jsonb) || pg_catalog.jsonb_build_object('folder_id', v_folder::text, 'folder', v_folder_name),
           parent_note_id = v_series_id,
           record_props = v_props,
           updated_at = pg_catalog.now()
     where id = v_note.id
       and (doc -> 'doc' -> 'content' is distinct from v_content or title is distinct from v_title or record_props is distinct from v_props
            or raw_text is distinct from v_raw
            or (metadata ->> 'folder_id') is distinct from v_folder::text or (metadata ->> 'folder') is distinct from v_folder_name
            or parent_note_id is distinct from v_series_id);
    -- NTR6: 이 회차가 떠난 옛 묶음 노트(영역·회의 이름이 바뀜)가 비었으면 휴지통으로(사람 글이 있으면 그대로).
    if m.deleted_at is null and v_note.parent_note_id is not null and v_note.parent_note_id is distinct from v_series_id then
      perform private.app_report_series_tidy(m.workspace_id, v_note.parent_note_id);
    end if;
    -- 휴지통: 보고를 휴지통에 넣으면 노트도(아래 하위 노트는 노트 휴지통 트리거가 함께), 되살리면 함께 들어간 노트만.
    if m.deleted_at is not null and v_note.deleted_at is null then
      update public.app_notes set deleted_at = m.deleted_at where id = v_note.id;
    elsif m.deleted_at is null and v_note.deleted_at is not null then
      update public.app_notes set deleted_at = null where id = v_note.id;
    end if;
  end if;
end
$$;

create or replace function private.app_report_series_note(p_ws uuid, p_series text, p_root uuid, p_folder uuid, p_folder_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  k record;
  o record;
  v_props jsonb := pg_catalog.jsonb_build_object('series', p_series, 'area_root_id', p_root::text);
  v_meta jsonb := pg_catalog.jsonb_build_object('folder_id', p_folder::text, 'folder', p_folder_name);
begin
  select n.id, n.doc, n.raw_text, n.attachments, n.record_props, n.metadata into k from public.app_notes n
   where n.workspace_id = p_ws and n.record_kind = 'report_series' and n.deleted_at is null and n.record_props ->> 'series' = p_series
   order by private.app_report_series_has_text(n.doc, n.raw_text) desc,
            (n.record_props ->> 'area_root_id') is not distinct from p_root::text desc, n.occurred_at, n.id
   limit 1;
  if k.id is null then
    insert into public.app_notes (workspace_id, kind, title, raw_text, doc, metadata, record_kind, record_props)
    values (p_ws, 'note', p_series, '',
            pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', '[]'::jsonb)),
            v_meta, 'report_series', v_props)
    returning id into k.id;
    return k.id;
  end if;
  -- 남길 묶음 노트를 처음 바꾸기 전 행을 백업 표에 한 번(되돌리기용).
  if not exists (select 1 from public.app_report_series_backup x where x.note_id = k.id)
     and (k.record_props is distinct from v_props or (k.metadata ->> 'folder_id') is distinct from p_folder::text
          or (k.metadata ->> 'folder') is distinct from p_folder_name
          or exists (select 1 from public.app_notes n where n.workspace_id = p_ws and n.record_kind = 'report_series' and n.deleted_at is null
                       and n.record_props ->> 'series' = p_series and n.id <> k.id)) then
    insert into public.app_report_series_backup (note_id, workspace_id, how, row_before)
    select n.id, n.workspace_id, 'keep', pg_catalog.to_jsonb(n) from public.app_notes n where n.id = k.id;
  end if;
  -- 두 벌 합치기: 나머지의 하위 노트를 남길 것 아래로, 사람 글은 남길 것 끝에 붙이고, 나머지는 휴지통(백업 표에 바꾸기 전 행).
  for o in
    select n.* from public.app_notes n
     where n.workspace_id = p_ws and n.record_kind = 'report_series' and n.deleted_at is null and n.record_props ->> 'series' = p_series
       and n.id <> k.id
     order by n.occurred_at, n.id
  loop
    update public.app_notes c set parent_note_id = k.id where c.parent_note_id = o.id and c.workspace_id = p_ws and c.id <> k.id;
    if private.app_report_series_has_text(o.doc, o.raw_text) then
      select n.doc, n.raw_text, n.attachments into k.doc, k.raw_text, k.attachments from public.app_notes n where n.id = k.id;
      update public.app_notes n
         set doc = pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content',
                     (case when pg_catalog.jsonb_typeof(k.doc -> 'doc' -> 'content') = 'array' then k.doc -> 'doc' -> 'content' else '[]'::jsonb end)
                     || (case when pg_catalog.jsonb_typeof(o.doc -> 'doc' -> 'content') = 'array' then o.doc -> 'doc' -> 'content' else '[]'::jsonb end))),
             raw_text = pg_catalog.left(pg_catalog.concat_ws(E'\n', nullif(pg_catalog.btrim(coalesce(k.raw_text, '')), ''),
                                                             nullif(pg_catalog.btrim(coalesce(o.raw_text, '')), '')), 100000),
             attachments = (select coalesce(pg_catalog.jsonb_agg(a.x order by a.i), '[]'::jsonb) from (
                              select distinct on (coalesce(z.x ->> 'drive_file_id', z.i::text)) z.x, z.i
                                from pg_catalog.jsonb_array_elements(coalesce(k.attachments, '[]'::jsonb) || coalesce(o.attachments, '[]'::jsonb))
                                     with ordinality z(x, i)
                               order by coalesce(z.x ->> 'drive_file_id', z.i::text), z.i
                               limit 1000) a),
             updated_at = pg_catalog.now()
       where n.id = k.id;
    end if;
    insert into public.app_report_series_backup (note_id, workspace_id, how, row_before) values (o.id, p_ws, 'trash', pg_catalog.to_jsonb(o));
    update public.app_notes set deleted_at = pg_catalog.now() where id = o.id;
  end loop;
  -- 자리·틀 칸(영역이 바뀌면 옮긴다).
  update public.app_notes
     set record_props = v_props, metadata = coalesce(metadata, '{}'::jsonb) || v_meta
   where id = k.id and (record_props is distinct from v_props or (metadata ->> 'folder_id') is distinct from p_folder::text
                        or (metadata ->> 'folder') is distinct from p_folder_name);
  -- 하위 노트(회차·사람이 만든 하위 노트)는 묶음 노트와 같은 폴더.
  update public.app_notes c
     set metadata = coalesce(c.metadata, '{}'::jsonb) || v_meta
   where c.parent_note_id = k.id and c.workspace_id = p_ws and c.id <> k.id
     and ((c.metadata ->> 'folder_id') is distinct from p_folder::text or (c.metadata ->> 'folder') is distinct from p_folder_name);
  return k.id;
end
$$;

create or replace function private.app_record_note_org_apply(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o record;
  v_note record;
  v_root uuid;
  v_root_name text;
  v_content jsonb := '[]'::jsonb;
  v_head jsonb := '[]'::jsonb;
  v_free jsonb := '{}'::jsonb;
  v_cur text := null;
  v_prev text := null;
  v_live jsonb;
  e record;
  r record;
  v_out jsonb;
  v_props jsonb;
  v_title text;
  v_files jsonb := '[]'::jsonb;
  v_fseen jsonb := '{}'::jsonb;
  v_server jsonb := '{}'::jsonb;
  v_mine jsonb := '{}'::jsonb;
  v_att jsonb;
  v_media jsonb;
  f record;
begin
  select s.id, s.workspace_id, s.name, s.deleted_at into o from public.app_suborganizations s where s.id = p_org;
  if not found then
    return;
  end if;
  select n.id, n.doc, n.title, n.record_props, n.metadata, n.deleted_at, n.attachments into v_note from public.app_notes n
   where n.workspace_id = o.workspace_id and n.record_kind = 'org' and n.record_ref = o.id;
  -- 휴지통 밖 기록 id 목록(이 조직, 같은 작업공간 조직이므로 같은 작업공간) + 휴지통 밖 연결 기록(연결 줄 id).
  select coalesce(pg_catalog.jsonb_object_agg(x.id::text, x.src), '{}'::jsonb) into v_live from (
    select u.id, 'u' as src from public.app_suborganization_updates u where u.organization_id = o.id and u.deleted_at is null
    union all
    select l.id, 'l' from public.app_record_links l join public.app_notes b on b.id = l.note_id
     where l.organization_id = o.id and l.workspace_id = o.workspace_id and l.status = 'confirmed' and l.google_task_id is null
       and b.workspace_id = o.workspace_id and b.kind = 'basket' and b.deleted_at is null and b.record_kind is null) x;
  if v_note.id is null and v_live = '{}'::jsonb then
    return;
  end if;
  v_root_name := private.app_record_note_name(private.app_record_note_words(o.workspace_id, 'org_root'), '조직 기록', 40);
  v_root := private.app_record_note_folder(o.workspace_id, 'org_root', null, v_root_name, null);
  -- 지금 본문을 기록 id별 사람 글로 나눈다(record_line은 새로 만들고, record_detail은 버리고 다시 만든다).
  if v_note.id is not null then
    for e in select x.node from pg_catalog.jsonb_array_elements(
               case when pg_catalog.jsonb_typeof(v_note.doc -> 'doc' -> 'content') = 'array' then v_note.doc -> 'doc' -> 'content' else '[]'::jsonb end
             ) with ordinality x(node, i) order by x.i loop
      if e.node ->> 'type' = 'record_line' then
        v_cur := e.node -> 'attrs' ->> 'rid';
        if v_cur is null or not (v_live ? v_cur) then
          -- 빠진 기록: 그 아래 사람 글은 바로 위 기록(없으면 맨 위)에 붙인다.
          v_cur := v_prev;
        else
          v_prev := v_cur;
          v_free := v_free || pg_catalog.jsonb_build_object(v_cur, coalesce(v_free -> v_cur, '[]'::jsonb));
        end if;
      elsif e.node ->> 'type' in ('record_detail', 'record_body') then
        null;
      elsif v_cur is null then
        v_head := v_head || pg_catalog.jsonb_build_array(e.node);
      else
        v_free := v_free || pg_catalog.jsonb_build_object(v_cur, coalesce(v_free -> v_cur, '[]'::jsonb) || pg_catalog.jsonb_build_array(e.node));
      end if;
    end loop;
    -- 지금 노트의 Drive ID: 서버가 둔 것(조직 기록 표 줄이 아닌 기록 블록 안에만 있는 것)과 사람 글에 있는 것.
    select coalesce(pg_catalog.jsonb_object_agg(s.id, true) filter (where s.server), '{}'::jsonb),
           coalesce(pg_catalog.jsonb_object_agg(s.id, true) filter (where not s.server), '{}'::jsonb)
      into v_server, v_mine
      from (select pg_catalog.substr(d #>> '{}', 7) as id,
                   pg_catalog.bool_and(x.node ->> 'type' in ('record_line', 'record_detail', 'record_body')
                                       and coalesce(v_live ->> (x.node -> 'attrs' ->> 'rid'), '') <> 'u') as server
              from pg_catalog.jsonb_array_elements(
                     case when pg_catalog.jsonb_typeof(v_note.doc -> 'doc' -> 'content') = 'array' then v_note.doc -> 'doc' -> 'content' else '[]'::jsonb end) x(node)
             cross join lateral pg_catalog.jsonb_path_query(x.node, 'lax $.**.attrs.src ? (@.type() == "string" && @ starts with "drive:")') d
             group by 1) s;
  end if;
  v_content := v_head;
  for r in select u.id, u.occurred_at, u.raw_text, u.detail_text, u.doc, null::jsonb as files
             from public.app_suborganization_updates u
            where u.organization_id = o.id and u.deleted_at is null
           union all
           select l.id, b.occurred_at,
                  coalesce(nullif(pg_catalog.btrim(coalesce(l.summary, '')), ''), b.raw_text),
                  case when nullif(pg_catalog.btrim(coalesce(l.summary, '')), '') is not null
                         and pg_catalog.btrim(coalesce(b.raw_text, '')) not in ('', pg_catalog.btrim(l.summary)) then b.raw_text end,
                  null::jsonb,
                  case when pg_catalog.jsonb_typeof(b.attachments) = 'array' then b.attachments else '[]'::jsonb end
             from public.app_record_links l join public.app_notes b on b.id = l.note_id
            where l.organization_id = o.id and l.workspace_id = o.workspace_id and l.status = 'confirmed' and l.google_task_id is null
              and b.workspace_id = o.workspace_id and b.kind = 'basket' and b.deleted_at is null and b.record_kind is null
            order by 2 desc, 1 desc loop
    v_out := private.app_record_note_inline(r.raw_text);
    -- 빈 내용은 content 칸을 두지 않는다(편집기가 저장하는 모양과 같게 — 지킴이가 블록을 글자 그대로 비교).
    v_content := v_content || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'type', 'record_line',
      'attrs', pg_catalog.jsonb_build_object('rid', r.id::text,
                 'date', pg_catalog.to_char(r.occurred_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
                 'at', pg_catalog.to_char(r.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
      ) || case when pg_catalog.jsonb_array_length(v_out) > 0 then pg_catalog.jsonb_build_object('content', v_out) else '{}'::jsonb end);
    v_out := private.app_record_note_blocks(r.doc, r.detail_text);
    -- 연결 기록의 첨부: 그림은 사진 블록, 그 밖은 파일 블록(편집기가 저장하는 모양 — tests/ed-record-nodes.test.mjs), 노트 첨부 목록에도 하나씩.
    if r.files is not null then
      for f in select a.item ->> 'drive_file_id' as id, a.item ->> 'file_name' as name, a.item ->> 'mime_type' as mime, a.item -> 'size_bytes' as size
                 from pg_catalog.jsonb_array_elements(r.files) with ordinality a(item, i)
                where pg_catalog.jsonb_typeof(a.item) = 'object' and (a.item ->> 'drive_file_id') ~ '^[A-Za-z0-9_-]{1,200}$'
                  and pg_catalog.jsonb_typeof(a.item -> 'file_name') = 'string' and pg_catalog.jsonb_typeof(a.item -> 'mime_type') = 'string'
                  and pg_catalog.jsonb_typeof(a.item -> 'size_bytes') = 'number'
                order by a.i loop
        v_media := case when f.mime like 'image/%'
          then pg_catalog.jsonb_build_object('type', 'image', 'attrs', pg_catalog.jsonb_build_object('src', 'drive:' || f.id, 'alt', ''))
          else pg_catalog.jsonb_build_object('type', 'file', 'attrs', pg_catalog.jsonb_build_object('src', 'drive:' || f.id,
                 'name', pg_catalog.left(pg_catalog.regexp_replace(f.name, '[[:cntrl:]]+', ' ', 'g'), 200))
                 || case when (f.size #>> '{}') ~ '^[0-9]{1,13}$' and (f.size #>> '{}')::bigint between 1 and 1099511627776
                         then pg_catalog.jsonb_build_object('size', f.size) else '{}'::jsonb end) end;
        v_out := v_out || pg_catalog.jsonb_build_array(v_media);
        if not (v_fseen ? f.id) then
          v_fseen := v_fseen || pg_catalog.jsonb_build_object(f.id, true);
          v_files := v_files || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('drive_file_id', f.id, 'file_name', f.name,
                       'mime_type', f.mime, 'size_bytes', f.size));
        end if;
      end loop;
    end if;
    if pg_catalog.jsonb_array_length(v_out) > 0 then
      v_content := v_content || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', 'record_detail', 'attrs', pg_catalog.jsonb_build_object('rid', r.id::text), 'content', v_out));
    end if;
    v_content := v_content || coalesce(v_free -> r.id::text, '[]'::jsonb);
  end loop;
  -- 노트 첨부 = 사람이 둔 첨부(서버가 기록 블록에만 둔 것이 아니거나 사람 글에도 있는 것) + 연결 기록 첨부(1,000개까지 — 노트 첨부 검사).
  select coalesce(pg_catalog.jsonb_agg(a.item order by a.i), '[]'::jsonb) into v_att
    from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(v_note.attachments) = 'array' then v_note.attachments else '[]'::jsonb end)
         with ordinality a(item, i)
   where not (v_server ? (a.item ->> 'drive_file_id')) or v_mine ? (a.item ->> 'drive_file_id') or v_fseen ? (a.item ->> 'drive_file_id');
  select v_att || coalesce(pg_catalog.jsonb_agg(x.item order by x.i), '[]'::jsonb) into v_att
    from pg_catalog.jsonb_array_elements(v_files) with ordinality x(item, i)
   where not pg_catalog.jsonb_path_exists(v_att, '$[*] ? (@.drive_file_id == $id)', pg_catalog.jsonb_build_object('id', x.item ->> 'drive_file_id'))
     and x.i <= 1000 - pg_catalog.jsonb_array_length(v_att);
  v_title := private.app_record_note_name(o.name, '조직', 200);
  v_props := pg_catalog.jsonb_build_object('organization_id', o.id::text, 'organization_name', o.name,
               'organization_deleted', o.deleted_at is not null);
  if v_note.id is null then
    insert into public.app_notes (workspace_id, kind, title, raw_text, doc, metadata, record_kind, record_ref, record_props, attachments)
    values (o.workspace_id, 'note', v_title, private.app_record_note_text(v_content),
            pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_content)),
            pg_catalog.jsonb_build_object('folder_id', v_root::text, 'folder', v_root_name),
            'org', o.id, v_props, v_att);
  elsif v_note.doc -> 'doc' -> 'content' is distinct from v_content or v_note.title is distinct from v_title
        or v_note.record_props is distinct from v_props or (v_note.metadata ->> 'folder_id') is distinct from v_root::text
        or (v_note.metadata ->> 'folder') is distinct from v_root_name or v_note.attachments is distinct from v_att then
    update public.app_notes
       set title = v_title,
           raw_text = private.app_record_note_text(v_content),
           doc = pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_content)),
           metadata = coalesce(metadata, '{}'::jsonb) || pg_catalog.jsonb_build_object('folder_id', v_root::text, 'folder', v_root_name),
           record_props = v_props,
           attachments = v_att,
           updated_at = pg_catalog.now()
     where id = v_note.id;
  end if;
end
$$;

revoke all on function private.app_record_note_report_apply(uuid), private.app_report_series_note(uuid, text, uuid, uuid, text), private.app_record_note_org_apply(uuid)
  from public, anon, authenticated, service_role;

-- ② 서버가 더한 맨 위 빈 줄 빼기(거울 표시 안에서).
do $$
declare
  v_mine boolean;
  v_n integer;
begin
  insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
  v_mine := found;
  update public.app_notes n
     set doc = pg_catalog.jsonb_set(n.doc, '{doc,content}', (n.doc -> 'doc' -> 'content') - 0), updated_at = pg_catalog.now()
   where n.record_kind in ('report', 'org', 'report_series') and n.deleted_at is null
     and pg_catalog.jsonb_typeof(n.doc -> 'doc' -> 'content') = 'array'
     and case when n.doc -> 'doc' -> 'content' -> 0 = '{"type":"paragraph","attrs":{"style":"body2"}}'::jsonb
              and (pg_catalog.jsonb_array_length(n.doc -> 'doc' -> 'content') = 1
                   or coalesce(n.doc -> 'doc' -> 'content' -> 1 ->> 'type', '') in ('record_body', 'record_line', 'record_detail', 'subnote')) then true else false end;
  get diagnostics v_n = row_count;
  if v_mine then
    delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
  end if;
  raise notice 'RECORD_NOTES_TOP_BLANK_ROLLBACK removed=%', v_n;
end
$$;

-- ③ 소급 실행 표·트리거·함수, 도움 함수와 기록.
drop trigger app_record_note_top_blank_run on public.app_record_note_top_blank_runs;
drop function private.app_record_note_top_blank_run();
drop table public.app_record_note_top_blank_runs;
drop function private.app_record_note_top_blank(jsonb);
drop function private.app_record_note_drop_top_blank(jsonb);
delete from supabase_migrations.schema_migrations where version = '20261211030000' and name = 'record_notes_top_blank';
commit;
