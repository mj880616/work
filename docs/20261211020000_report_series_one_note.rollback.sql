begin;
-- 20261211020000_report_series_one_note의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 표·함수·트리거 지우기를 받지 않는다).
-- 하는 일: ① 백업 표의 가장 이른 행으로 묶음 노트를 되살린다 — 남긴 묶음 노트는 붙인 글·첨부·자리 칸을 합치기 전으로, 이 migration 뒤 휴지통에 넣은
--   묶음 노트는(그 뒤 사람이 손대지 않았으면) 휴지통에서 꺼내 합치기 전 모양으로. ② 거울 함수를 NTR5 원문으로 되돌린다.
--   ③ 노트가 있는 보고를 옛 규칙(영역별 묶음 노트)으로 다시 맞춘다. ④ 새 함수·표·트리거와 migration 기록을 지운다.
-- 되살리다 같은 자리·같은 회의 이름의 묶음 노트와 겹치는 것은 휴지통에 그대로 두고 건수만 남긴다(경고 notice).
set local lock_timeout = '5s';
set local statement_timeout = '300s';
lock table public.app_notes, public.app_note_folders, public.app_meetings, public.app_spaces in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211020000' and name = 'report_series_one_note') <> 1
     or to_regclass('public.app_report_series_backup') is null or to_regclass('public.app_report_series_runs') is null then
    raise exception 'REPORT_SERIES_ONE_NOTE_ROLLBACK_PREREQUISITE; stop';
  end if;
end
$$;

-- ① 묶음 노트 되살리기(거울 표시 안에서).
do $$
declare
  b record;
  v_skipped integer := 0;
begin
  insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
  -- 남긴 묶음 노트(지금 휴지통 밖): 처음 바꾸기 전 모양(자리 칸·붙인 글·첨부)으로. 그다음 이 migration 뒤 휴지통에 넣은 묶음 노트를
  -- 그대로(휴지통 시각이 같음)인 것만 꺼내 합치기 전 모양으로. 겹치면(같은 작업공간·자리·회의 이름) 건너뛰고 센다.
  for b in
    select y.note_id, y.trash_at, y.row_before from (
      select distinct on (x.note_id) x.note_id, x.row_before, x.id,
             (select max(z.at) from public.app_report_series_backup z where z.note_id = x.note_id and z.how = 'trash') as trash_at
        from public.app_report_series_backup x order by x.note_id, x.id) y
     order by (y.trash_at is not null), y.id
  loop
    begin
      update public.app_notes n
         set deleted_at = null, doc = b.row_before -> 'doc', raw_text = coalesce(b.row_before ->> 'raw_text', ''),
             attachments = coalesce(b.row_before -> 'attachments', '[]'::jsonb), record_props = b.row_before -> 'record_props',
             metadata = b.row_before -> 'metadata', title = b.row_before ->> 'title', updated_at = pg_catalog.now()
       where n.id = b.note_id and n.record_kind = 'report_series'
         and (n.deleted_at is null or n.deleted_at = b.trash_at);
    exception when unique_violation then
      v_skipped := v_skipped + 1;
    end;
  end loop;
  if v_skipped > 0 then
    raise notice 'REPORT_SERIES_ROLLBACK_SKIPPED %', v_skipped;
  end if;
  delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
end
$$;

-- ② 거울 함수를 NTR5 원문으로.
-- 보고 노트 하나를 그 사업 보고와 같게 맞춘다(DB-1 원문 + NTR5: 회차 노트 날짜 제목·찾기용 사본 첫 줄 회의 이름).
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
    -- 휴지통: 보고를 휴지통에 넣으면 노트도(아래 하위 노트는 노트 휴지통 트리거가 함께), 되살리면 함께 들어간 노트만.
    if m.deleted_at is not null and v_note.deleted_at is null then
      update public.app_notes set deleted_at = m.deleted_at where id = v_note.id;
    elsif m.deleted_at is null and v_note.deleted_at is not null then
      update public.app_notes set deleted_at = null where id = v_note.id;
    end if;
  end if;
end
$$;

revoke all on function private.app_record_note_report_apply(uuid) from public, anon, authenticated, service_role;

-- ③ 옛 규칙으로 다시 맞춤(남긴 묶음 노트의 자리 칸은 거울이 회차의 영역을 따라 다시 정한다).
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
end
$$;

-- ④ 새 함수·표·트리거·기록 지우기.
drop trigger app_report_series_run on public.app_report_series_runs;
drop function private.app_report_series_run();
drop table public.app_report_series_runs;
drop table public.app_report_series_backup;
drop function private.app_report_series_tidy(uuid, uuid);
drop function private.app_report_series_note(uuid, text, uuid, uuid, text);
drop function private.app_report_series_has_text(jsonb, text);
drop function private.app_report_series_place(uuid, text);
drop function private.app_report_series_root(uuid, uuid);
delete from supabase_migrations.schema_migrations where version = '20261211020000';

do $$
begin
  if (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_report_apply(uuid)') and md5(prosrc) = '6f87e59923affa0dd86ff6152662a317') <> 1
     or exists (select 1 from supabase_migrations.schema_migrations where version = '20261211020000')
     or exists (select 1 from public.app_record_note_sync_marks) then
    raise exception 'REPORT_SERIES_ONE_NOTE_ROLLBACK_CHECK_FAILED; stop';
  end if;
end
$$;
commit;
