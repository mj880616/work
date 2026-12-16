begin;
-- NTB3(요청 #4082: 사업 보고 노트·조직 기록 노트 — 회의 이름 묶음 노트·회차 노트·조직 기록 노트 포함 — 본문 맨 위에 손으로 고쳐 쓰기 편한 빈 줄을 늘 둔다.
--   서버가 기록 → 노트를 다시 맞출 때 그 빈 줄과 사람이 거기 쓴 글을 지우거나 덮지 않는다).
-- 사실 확인(저장소 원문):
--   · 회차 노트(private.app_record_note_report_apply, NTR6 원문): 본문을 [결과 블록(record_body)] + [기록 블록이 아닌 모든 사람 블록]으로 다시 쓴다.
--     사람 블록은 지워지지 않지만, 결과 블록 위에 쓴 글도 결과 블록 아래로 옮겨진다 — 맨 위 빈 줄·거기 쓴 글이 다음 맞추기 때 아래로 내려간다(이번 고칠 원인).
--   · 조직 노트(private.app_record_note_org_apply, NTR4 원문): [맨 위 사람 글] + 기록마다 [날짜 줄 + 상세 + 그 아래 사람 글] — 맨 위 사람 글은 이미 제자리.
--     새로 만들 때 맨 위에 아무것도 없다.
--   · 묶음 노트(private.app_report_series_note, NTR6): 새로 만들 때 빈 본문, 두 벌 합칠 때 사람 글을 끝에 붙임. '사람 글 남김' 판정
--     (private.app_report_series_has_text)은 빈 문단을 사람 글로 치지 않는다 — 빈 줄이 있어도 빈 묶음 노트 휴지통 규칙은 그대로.
-- 이 파일이 하는 일(규칙 한 곳 — private.app_record_note_top_blank):
--   1) 도움 함수 둘(DEFINER·search_path ''·실행권 없음): 맨 위가 서버 블록이거나 비었으면 빈 문단 하나를 맨 위에(맨 위 사람 블록은 그대로),
--      맨 앞 빈 문단 빼기(합치기용).
--   2) 거울 함수 셋을 같은 서명·권한으로 다시 만든다: 회차 노트 = [결과 블록 위 사람 글] + 결과 블록 + [아래 사람 글](자리 그대로) + 맨 위 빈 줄 규칙,
--      조직 노트 = 지금 모양 + 맨 위 빈 줄 규칙, 묶음 노트 = 새로 만들 때 빈 줄 하나(합칠 때 붙는 쪽 맨 앞 빈 줄은 뺌).
--   3) 소급(한 번, 개수만 — 실행 표 app_record_note_top_blank_runs, RLS 켜짐·정책·API 권한 없음, BEFORE INSERT 트리거): 휴지통 밖 회차·조직 노트를 거울로 다시 맞추고, 휴지통 밖 묶음 노트 맨 위에 빈 줄을 더한다(맨 위가 사람 블록이면 그대로).
-- 기존 정책·표 권한·RLS·표·칸 변경 없음. 새 표는 소급 실행 표 하나(건수만). anon·PUBLIC 권한 없음. 다른 작업공간 노트는 읽지 않는다(거울 함수가 그 작업공간 안에서만).
-- 기록 내용은 남기지 않는다(실행 표에 건수만).
-- 안전: 다시 만드는 세 함수 원문 해시가 저장소 원문(NTR6·NTR4)과 다르면 멈춘다.
-- 선행: 20261211020000_report_series_one_note 적용 뒤.
-- 짝: docs/20261211030000_record_notes_top_blank.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '300s';
lock table public.app_notes, public.app_note_folders, public.app_meetings, public.app_spaces in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211030000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261211020000' and name = 'report_series_one_note') <> 1
     -- 다시 만드는 세 함수가 저장소 원문 그대로여야 한다.
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_report_apply(uuid)')
           and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '4d5eeffad65e5e3c55aba87a413f62f5') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_report_series_note(uuid,text,uuid,uuid,text)')
           and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '5215c3c0763b884df2077712ab787af1') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_org_apply(uuid)')
           and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '9d76d25366cc236f503b7b6568bb0b20') <> 1
     or to_regprocedure('private.app_record_note_sync(text,uuid)') is null
     -- 이번에 만들 것이 아직 없어야 한다.
     or to_regprocedure('private.app_record_note_top_blank(jsonb)') is not null
     or to_regprocedure('private.app_record_note_drop_top_blank(jsonb)') is not null
     or to_regprocedure('private.app_record_note_top_blank_run()') is not null
     or to_regclass('public.app_record_note_top_blank_runs') is not null
     or exists (select 1 from pg_trigger where tgname = 'app_record_note_top_blank_run')
     -- 거울·지킴이 트리거가 켜져 있어야 한다.
     or (select count(*) from pg_trigger where tgname in ('app_record_note_meeting', 'app_record_note_guard') and tgenabled = 'O') <> 2
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_meetings'))) <> 2
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_notes')) <> 1 then
    raise exception 'RECORD_NOTES_TOP_BLANK_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 맨 위 빈 줄 규칙 한 곳: 본문 블록 목록의 맨 위가 서버 블록(결과·날짜 줄·상세·하위 노트 블록)이거나 목록이 비었으면 빈 문단 하나를 맨 위에 더한다.
-- 맨 위가 사람 블록(글·빈 줄·그림 등)이면 그대로 — 사람 글을 옮기거나 지우지 않는다. 빈 문단 모양은 편집기가 저장하는 모양과 같다(ed-schema cleanDoc).
create function private.app_record_note_top_blank(p_content jsonb)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when pg_catalog.jsonb_typeof(p_content) is distinct from 'array' then pg_catalog.jsonb_build_array('{"type":"paragraph","attrs":{"style":"body2"}}'::jsonb)
    when pg_catalog.jsonb_array_length(p_content) = 0
      or coalesce(p_content -> 0 ->> 'type', '') in ('record_body', 'record_line', 'record_detail', 'subnote')
      then pg_catalog.jsonb_build_array('{"type":"paragraph","attrs":{"style":"body2"}}'::jsonb) || p_content
    else p_content end
$$;

-- 맨 앞 빈 문단(글 없는 문단)들을 뺀 목록. 묶음 노트 두 벌을 합칠 때 붙는 쪽의 빈 줄이 가운데 끼지 않게.
create function private.app_record_note_drop_top_blank(p_content jsonb)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(x.node order by x.i), '[]'::jsonb)
    from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(p_content) = 'array' then p_content else '[]'::jsonb end)
         with ordinality x(node, i)
   where x.i >= (select coalesce(min(y.i), 9223372036854775807)
                   from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(p_content) = 'array' then p_content else '[]'::jsonb end)
                        with ordinality y(node, i)
                  where not (y.node ->> 'type' = 'paragraph' and not pg_catalog.jsonb_path_exists(y.node, 'lax $.content[*]')))
$$;

-- 회차 노트(NTR6 원문 + NTB3: 사람 글 자리 그대로, 맨 위 빈 줄).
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
  v_top jsonb := '[]'::jsonb;
  v_first bigint;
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
  -- NTB3: 사람 글은 자리 그대로 — 결과 블록 위에 쓴 글은 위에, 아래 글은 아래에(전에는 모두 결과 블록 아래로 옮겼다).
  if v_note.id is not null then
    select min(x.i) into v_first
      from pg_catalog.jsonb_array_elements(
             case when pg_catalog.jsonb_typeof(v_note.doc -> 'doc' -> 'content') = 'array' then v_note.doc -> 'doc' -> 'content' else '[]'::jsonb end
           ) with ordinality x(node, i)
     where x.node ->> 'type' = 'record_body';
    select coalesce(pg_catalog.jsonb_agg(x.node order by x.i) filter (where x.i < v_first), '[]'::jsonb),
           coalesce(pg_catalog.jsonb_agg(x.node order by x.i) filter (where v_first is null or x.i > v_first), '[]'::jsonb)
      into v_top, v_free
      from pg_catalog.jsonb_array_elements(
             case when pg_catalog.jsonb_typeof(v_note.doc -> 'doc' -> 'content') = 'array' then v_note.doc -> 'doc' -> 'content' else '[]'::jsonb end
           ) with ordinality x(node, i)
     where coalesce(x.node ->> 'type', '') not in ('record_body', 'record_line', 'record_detail');
  end if;
  -- NTB3: 맨 위가 결과 블록이면 빈 줄 하나를 맨 위에(눌러 바로 쓰는 자리, private.app_record_note_top_blank).
  v_content := private.app_record_note_top_blank(v_top || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'record_body', 'attrs', pg_catalog.jsonb_build_object('rid', m.id::text))
                 || case when pg_catalog.jsonb_array_length(v_body) > 0 then pg_catalog.jsonb_build_object('content', v_body) else '{}'::jsonb end) || v_free);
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

-- 묶음 노트 하나 정하기(NTR6 원문 + NTB3: 새로 만들 때 빈 줄 하나, 합칠 때 붙는 쪽 맨 앞 빈 줄은 뺌).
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
            pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', private.app_record_note_top_blank('[]'::jsonb))),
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
                     || private.app_record_note_drop_top_blank(o.doc -> 'doc' -> 'content'))),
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

-- 조직 노트(NTR4 원문 + NTB3: 맨 위 빈 줄).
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
  -- NTB3: 맨 위가 날짜 줄이거나 본문이 비면 빈 줄 하나를 맨 위에(눌러 바로 쓰는 자리). 맨 위 사람 글이 있으면 그대로.
  v_content := private.app_record_note_top_blank(v_content);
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

revoke all on function private.app_record_note_top_blank(jsonb), private.app_record_note_drop_top_blank(jsonb),
  private.app_record_note_report_apply(uuid), private.app_report_series_note(uuid, text, uuid, uuid, text), private.app_record_note_org_apply(uuid)
  from public, anon, authenticated, service_role;

-- 소급 실행 표: 줄마다 한 번. 값은 범위(작업공간 id 또는 비움 = 전체)와 건수뿐(기록 내용 없음).
create table public.app_record_note_top_blank_runs (
  id bigint generated always as identity primary key,
  workspace_id uuid,
  at timestamptz not null default now(),
  needed_before integer not null default 0,
  reports_synced integer not null default 0,
  orgs_synced integer not null default 0,
  series_given_blank integer not null default 0,
  needed_after integer not null default 0,
  pending_left integer not null default 0
);
alter table public.app_record_note_top_blank_runs enable row level security;
revoke all on table public.app_record_note_top_blank_runs from public, anon, authenticated, service_role;

-- 소급: 실행 표 BEFORE INSERT 트리거로만 불린다(실행권 없음). 휴지통 밖 회차·조직 노트를 거울로 다시 맞추고(맨 위 빈 줄 규칙),
-- 휴지통 밖 묶음 노트 맨 위에 빈 줄을 더한다(맨 위가 사람 블록이면 그대로). 건수만 적는다.
create function private.app_record_note_top_blank_run()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_mine boolean;
  v_n integer;
begin
  new.at := pg_catalog.now();
  new.needed_before := (select pg_catalog.count(*)::integer from public.app_notes n
    where (new.workspace_id is null or n.workspace_id = new.workspace_id)
      and n.record_kind in ('report', 'org', 'report_series') and n.deleted_at is null and private.app_record_note_top_blank(n.doc -> 'doc' -> 'content') is distinct from (n.doc -> 'doc' -> 'content'));
  new.reports_synced := 0;
  new.orgs_synced := 0;
  for r in select n.record_kind, n.record_ref from public.app_notes n
            where (new.workspace_id is null or n.workspace_id = new.workspace_id)
              and n.record_kind in ('report', 'org') and n.deleted_at is null and n.record_ref is not null
            order by n.workspace_id, n.id loop
    perform private.app_record_note_sync(r.record_kind, r.record_ref);
    if r.record_kind = 'report' then
      new.reports_synced := new.reports_synced + 1;
    else
      new.orgs_synced := new.orgs_synced + 1;
    end if;
  end loop;
  insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
  v_mine := found;
  update public.app_notes n
     set doc = pg_catalog.jsonb_build_object('v', 'ed1', 'doc', coalesce(case when pg_catalog.jsonb_typeof(n.doc -> 'doc') = 'object' then n.doc -> 'doc' end,
                 '{"type":"doc"}'::jsonb) || pg_catalog.jsonb_build_object('content', private.app_record_note_top_blank(n.doc -> 'doc' -> 'content'))),
         updated_at = pg_catalog.now()
   where (new.workspace_id is null or n.workspace_id = new.workspace_id)
     and n.record_kind = 'report_series' and n.deleted_at is null and private.app_record_note_top_blank(n.doc -> 'doc' -> 'content') is distinct from (n.doc -> 'doc' -> 'content');
  get diagnostics v_n = row_count;
  new.series_given_blank := v_n;
  if v_mine then
    delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
  end if;
  new.needed_after := (select pg_catalog.count(*)::integer from public.app_notes n
    where (new.workspace_id is null or n.workspace_id = new.workspace_id)
      and n.record_kind in ('report', 'org', 'report_series') and n.deleted_at is null and private.app_record_note_top_blank(n.doc -> 'doc' -> 'content') is distinct from (n.doc -> 'doc' -> 'content'));
  new.pending_left := (select pg_catalog.count(*)::integer from public.app_record_note_pending x
    where new.workspace_id is null or x.workspace_id = new.workspace_id);
  return new;
end
$$;

revoke all on function private.app_record_note_top_blank_run() from public, anon, authenticated, service_role;

create trigger app_record_note_top_blank_run before insert on public.app_record_note_top_blank_runs
  for each row execute function private.app_record_note_top_blank_run();

-- 소급 한 번(모든 작업공간).
insert into public.app_record_note_top_blank_runs (workspace_id) values (null);

-- 사후 확인: 새·바뀐 함수 DEFINER·search_path 고정·실행권 없음, 거울 표시 줄 남지 않음,
-- 다시 맞출 일이 없는 작업공간에 맨 위 빈 자리가 없는 휴지통 밖 기록 노트 없음. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname in ('app_record_note_top_blank', 'app_record_note_drop_top_blank', 'app_record_note_report_apply',
               'app_report_series_note', 'app_record_note_org_apply', 'app_record_note_top_blank_run')
         and p.prosecdef and p.proconfig = array['search_path=""']
         and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) <> 6
     or (select relrowsecurity from pg_class where oid = to_regclass('public.app_record_note_top_blank_runs')) is not true
     or exists (select 1 from pg_policy where polrelid = to_regclass('public.app_record_note_top_blank_runs'))
     or has_table_privilege('anon', 'public.app_record_note_top_blank_runs', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_record_note_top_blank_runs', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_record_note_top_blank_runs', 'select,insert,update,delete')
     or (select count(*) from pg_trigger where tgname = 'app_record_note_top_blank_run' and tgenabled = 'O') <> 1
     or (select count(*) from public.app_record_note_top_blank_runs) <> 1
     or exists (select 1 from public.app_record_note_sync_marks)
     or exists (select 1 from public.app_notes n
                 where n.record_kind in ('report', 'org', 'report_series') and n.deleted_at is null
                   and (pg_catalog.jsonb_typeof(n.doc -> 'doc' -> 'content') is distinct from 'array' or pg_catalog.jsonb_array_length(n.doc -> 'doc' -> 'content') = 0
                        or coalesce(n.doc -> 'doc' -> 'content' -> 0 ->> 'type', '') in ('record_body', 'record_line', 'record_detail', 'subnote'))
                   and not exists (select 1 from public.app_record_note_pending x where x.workspace_id = n.workspace_id)) then
    raise exception 'RECORD_NOTES_TOP_BLANK_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211030000', 'record_notes_top_blank', array['NTB3: record notes (report round notes, report series notes, organization notes) keep one empty line at the top for typing: when a note''s top block is a server block or the body is empty, the mirror puts an empty paragraph above it; hand-written blocks keep their place (text written above a report''s result block stays above it instead of being moved below); new series notes start with one empty line and a merge drops the leading empty lines of the appended note; one backfill resyncs live report and organization notes and gives live series notes the top line (counts only)']);
commit;
