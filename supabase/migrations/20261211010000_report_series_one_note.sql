begin;
-- NTR6(요청: 사업 보고의 사업 영역을 화면에서 넣거나 바꾸면 같은 회의 이름의 묶음 노트가 영역 폴더에 새로 생기고, '사업 보고' 바로 아래의 옛 묶음 노트가
--   그대로 남아 두 벌이 된다).
-- 원인(저장소 확인): 거울 함수(private.app_record_note_report_apply, DB-1 → NTR5)가 묶음 노트를 '같은 사업 영역(area_root_id) + 같은 회의 이름'으로 찾는다.
--   영역이 바뀐 보고는 새 영역 열쇠로 찾으니 못 찾고 새 묶음 노트를 만들며, 그 회차 노트만 새 묶음으로 옮긴다. 옛 묶음 노트는 손대지 않아
--   (남은 회차가 있으면 그 회차와 함께, 없으면 빈 채로) '사업 보고' 바로 아래 남는다. 같은 회의 이름 회차들의 사업 영역이 서로 다르면
--   영역마다 묶음 노트가 따로 생긴다(영역이 원래 있던 보고의 묶음 일부가 직속에 남은 까닭).
-- 이 파일이 하는 일(원인 한 곳 — 거울 함수의 묶음 노트 찾기):
--   1) 묶음 노트 열쇠에서 사업 영역을 뺀다: 한 작업공간·한 회의 이름에 묶음 노트 하나. 자리(폴더)는 그 회의 이름의 휴지통 밖 보고 중
--      사업 영역(또는 '사업 영역 없음')을 정한 가장 최근 보고(회의 일시 최신, 같으면 id)의 사업 영역, 없으면 '사업 보고' 바로 아래.
--      영역이 바뀌면 그 묶음 노트를 옮기고(새로 만들지 않음), 그 아래 회차 노트(와 사람이 만든 하위 노트)도 같은 폴더로 따라간다.
--   2) 같은 회의 이름의 묶음 노트가 둘 이상이면 하나로 합친다: 남길 것 = 사람 글이 있는 것 → 자리가 맞는 것 → 오래된 것.
--      나머지의 하위 노트를 남길 것 아래로 옮기고, 사람 글이 있으면 남길 것 본문 끝에 붙인 뒤(첨부도), 휴지통에 넣는다(지우지 않음).
--   3) 회차가 떠나 비게 된 옛 묶음 노트(하위 노트 없음·사람 글 없음)는 휴지통에 넣는다.
--   4) 바꾸기 전 묶음 노트 행은 백업 표(app_report_series_backup, RLS 켜짐·정책·API 권한 없음)에 남긴다 — 되돌리기용.
--   5) 소급(한 번): 실행 표(app_report_series_runs, RLS 켜짐·정책·API 권한 없음, 값은 범위와 건수뿐)에 한 줄을 넣으면 BEFORE INSERT 트리거가
--      노트가 있는 모든 보고를 거울 함수로 다시 맞추고(두 벌 합치기·영역 폴더로 옮기기), 남은 빈 묶음 노트를 휴지통에 넣고 건수만 남긴다.
-- 담당조직 기록 노트(같은 종류 전수): 조직 노트는 조직 id 하나에 노트 하나(고유 색인)·'조직 기록' 폴더 하나라 영역 열쇠가 없다 — 바꿀 것 없음.
-- 기존 정책·표 권한·RLS 변경 없음. anon·PUBLIC 권한 없음. 다른 작업공간의 노트·보고는 읽지 않는다(모든 비교가 그 작업공간 안). 기록 내용은 남기지 않는다(백업 표 제외 — 같은 DB, API로 닿지 않음).
-- 안전: 다시 만드는 거울 함수 원문 해시가 NTR5 원문과 다르면 멈춘다.
-- 선행: 20261210230000_report_area_round_titles 적용 뒤.
-- 짝: docs/20261211010000_report_series_one_note.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '300s';
lock table public.app_notes, public.app_note_folders, public.app_meetings, public.app_spaces in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211010000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210230000' and name = 'report_area_round_titles') <> 1
     -- 다시 만드는 거울 함수가 NTR5 원문 그대로여야 한다.
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_report_apply(uuid)')
           and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '6f87e59923affa0dd86ff6152662a317') <> 1
     or to_regprocedure('private.app_record_note_sync(text,uuid)') is null
     or to_regprocedure('private.app_record_note_name(text,text,integer)') is null
     or to_regprocedure('private.app_record_note_folder(uuid,text,uuid,text,uuid)') is null
     -- 이번에 만들 것이 아직 없어야 한다.
     or to_regclass('public.app_report_series_backup') is not null or to_regclass('public.app_report_series_runs') is not null
     or to_regprocedure('private.app_report_series_root(uuid,uuid)') is not null
     or to_regprocedure('private.app_report_series_place(uuid,text)') is not null
     or to_regprocedure('private.app_report_series_has_text(jsonb,text)') is not null
     or to_regprocedure('private.app_report_series_note(uuid,text,uuid,uuid,text)') is not null
     or to_regprocedure('private.app_report_series_tidy(uuid,uuid)') is not null
     or to_regprocedure('private.app_report_series_run()') is not null
     or exists (select 1 from pg_trigger where tgname = 'app_report_series_run')
     -- 묶음 노트 고유 색인(같은 작업공간·영역·회의 이름, 휴지통 밖)과 거울·지킴이·하위 노트·휴지통 트리거가 있어야 한다.
     or to_regclass('public.app_notes_record_series_unique') is null
     or (select count(*) from pg_trigger where tgname in ('app_record_note_meeting', 'app_record_note_guard', 'app_notes_parent_guard', 'app_notes_trash_cascade')
           and tgenabled = 'O') <> 4
     -- 쓰는 칸.
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_note_id', 'record_ref') and atttypid = 'uuid'::regtype)
           or (attname in ('title', 'raw_text', 'kind', 'record_kind') and atttypid = 'text'::regtype)
           or (attname in ('doc', 'metadata', 'record_props', 'attachments') and atttypid = 'jsonb'::regtype)
           or (attname in ('occurred_at', 'deleted_at', 'updated_at') and atttypid = 'timestamptz'::regtype))) <> 15
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_meetings'))) <> 2
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_notes')) <> 1 then
    raise exception 'REPORT_SERIES_ONE_NOTE_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 바꾸기 전 묶음 노트 행(합치기·휴지통 직전). 되돌리기가 가장 이른 행으로 되살린다. 작업공간이 지워지면 함께.
create table public.app_report_series_backup (
  id bigint generated always as identity primary key,
  note_id uuid not null,
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  at timestamptz not null default now(),
  how text not null check (how in ('keep', 'trash')),
  row_before jsonb not null
);
create index app_report_series_backup_note on public.app_report_series_backup (note_id, id);
alter table public.app_report_series_backup enable row level security;
revoke all on table public.app_report_series_backup from public, anon, authenticated, service_role;

-- 프로젝트의 맨 위 프로젝트(같은 작업공간, 10단까지). 거울 함수의 사업 영역 찾기와 같은 규칙(중간에 못 찾으면 null).
create function private.app_report_series_root(p_ws uuid, p_area uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_area;
  v_parent uuid;
  v_step integer := 0;
begin
  if p_area is null then
    return null;
  end if;
  loop
    select sp.parent_id into v_parent from public.app_spaces sp where sp.id = v_id and sp.workspace_id = p_ws;
    if not found then
      return null;
    end if;
    exit when v_parent is null or v_step >= 10;
    v_id := v_parent;
    v_step := v_step + 1;
  end loop;
  return v_id;
end
$$;

-- 묶음 노트의 자리(사업 영역 맨 위 프로젝트, null = '사업 보고' 바로 아래): 같은 작업공간·같은 회의 이름(묶음 노트와 같은 다듬기)의
-- 휴지통 밖 보고 중 사업 영역 또는 '사업 영역 없음'을 정한 가장 최근 보고(회의 일시 최신, 같으면 id). '없음'이면 null.
create function private.app_report_series_place(p_ws uuid, p_series text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  v_root uuid;
begin
  for r in
    select x.business_area_id, x.project_id, x.business_area_none from public.app_meetings x
     where x.workspace_id = p_ws and x.deleted_at is null
       and (x.business_area_none or x.business_area_id is not null or x.project_id is not null)
       and nullif(private.app_record_note_name(x.series_name, '', 200), '') = p_series
     order by x.meeting_at desc nulls last, x.id desc
  loop
    if r.business_area_none then
      return null;
    end if;
    v_root := private.app_report_series_root(p_ws, coalesce(r.business_area_id, r.project_id));
    if v_root is not null then
      return v_root;
    end if;
  end loop;
  return null;
end
$$;

-- 사람 글이 있는 노트인가: 찾기용 사본에 글이 있거나, 본문에 빈 문단이 아닌 블록이 있다.
create function private.app_report_series_has_text(p_doc jsonb, p_raw text)
returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select pg_catalog.btrim(coalesce(p_raw, '')) <> ''
      or coalesce(pg_catalog.jsonb_path_exists(p_doc, 'lax $.doc.content[*] ? (@.type != "paragraph" || exists(@.content[*]))'), false)
$$;

-- 한 회의 이름의 묶음 노트 하나를 정해 자리·틀 칸을 맞추고 그 id를 돌려준다(없으면 만든다, 둘 이상이면 합친다). 거울 표시 안에서만 불린다.
create function private.app_report_series_note(p_ws uuid, p_series text, p_root uuid, p_folder uuid, p_folder_name text)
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

-- 빈 묶음 노트 치우기: 휴지통 밖 묶음 노트에 하위 노트가 하나도 없고(휴지통 것 포함) 사람 글도 없으면 휴지통에 넣는다. 거울 표시 안에서만 불린다.
create function private.app_report_series_tidy(p_ws uuid, p_note uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  o record;
begin
  select n.* into o from public.app_notes n
   where n.id = p_note and n.workspace_id = p_ws and n.record_kind = 'report_series' and n.deleted_at is null;
  if o.id is null or private.app_report_series_has_text(o.doc, o.raw_text)
     or exists (select 1 from public.app_notes c where c.parent_note_id = o.id and c.workspace_id = p_ws and c.id <> o.id) then
    return false;
  end if;
  insert into public.app_report_series_backup (note_id, workspace_id, how, row_before) values (o.id, p_ws, 'trash', pg_catalog.to_jsonb(o));
  update public.app_notes set deleted_at = pg_catalog.now() where id = o.id;
  return true;
end
$$;

-- 보고 노트 하나를 그 사업 보고와 같게 맞춘다(DB-1 원문 + NTR5 날짜 제목 + NTR6: 묶음 노트는 회의 이름 하나에 하나, 영역이 바뀌면 옮김).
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

revoke all on function private.app_report_series_root(uuid, uuid), private.app_report_series_place(uuid, text),
  private.app_report_series_has_text(jsonb, text), private.app_report_series_note(uuid, text, uuid, uuid, text),
  private.app_report_series_tidy(uuid, uuid), private.app_record_note_report_apply(uuid)
  from public, anon, authenticated, service_role;

-- 소급 실행 표: 줄마다 한 번. 값은 범위(작업공간 id 또는 비움 = 전체)와 건수뿐(기록 내용 없음).
create table public.app_report_series_runs (
  id bigint generated always as identity primary key,
  workspace_id uuid,
  at timestamptz not null default now(),
  series_before integer not null default 0,
  series_after integer not null default 0,
  series_trashed integer not null default 0,
  reports_synced integer not null default 0,
  doubles_left integer not null default 0,
  misplaced_left integer not null default 0,
  pending_left integer not null default 0
);
alter table public.app_report_series_runs enable row level security;
revoke all on table public.app_report_series_runs from public, anon, authenticated, service_role;

-- 소급: 실행 표 BEFORE INSERT 트리거로만 불린다(실행권 없음).
--   ① 노트가 있는 보고마다 거울 함수로 다시 맞춘다 — 같은 회의 이름의 묶음 노트 두 벌을 합치고, 묶음 노트를 정한 영역 폴더로 옮긴다.
--   ② 그 뒤에도 하위 노트가 하나도 없고 사람 글도 없는 묶음 노트를 휴지통에 넣는다.
--   건수만 적는다: 묶음 노트 수(전·후), 휴지통에 넣은 수, 다시 맞춘 보고 수, 남은 두 벌 묶음 수, 묶음 노트와 폴더가 다른 회차 수, 남은 다시 맞출 일 수.
create function private.app_report_series_run()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_ws uuid;
  v_mine boolean;
begin
  new.at := pg_catalog.now();
  new.series_before := (select pg_catalog.count(*)::integer from public.app_notes n
                         where (new.workspace_id is null or n.workspace_id = new.workspace_id) and n.record_kind = 'report_series' and n.deleted_at is null);
  new.reports_synced := 0;
  for v_id in
    select m.id from public.app_meetings m
     where (new.workspace_id is null or m.workspace_id = new.workspace_id)
       and exists (select 1 from public.app_notes n where n.workspace_id = m.workspace_id and n.record_kind = 'report' and n.record_ref = m.id)
     order by m.workspace_id, m.meeting_at nulls last, m.id
  loop
    perform private.app_record_note_sync('report', v_id);
    new.reports_synced := new.reports_synced + 1;
  end loop;
  insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
  v_mine := found;
  for v_id, v_ws in
    select n.id, n.workspace_id from public.app_notes n
     where (new.workspace_id is null or n.workspace_id = new.workspace_id) and n.record_kind = 'report_series' and n.deleted_at is null
     order by n.id
  loop
    perform private.app_report_series_tidy(v_ws, v_id);
  end loop;
  if v_mine then
    delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
  end if;
  new.series_after := (select pg_catalog.count(*)::integer from public.app_notes n
                        where (new.workspace_id is null or n.workspace_id = new.workspace_id) and n.record_kind = 'report_series' and n.deleted_at is null);
  new.series_trashed := (select pg_catalog.count(*)::integer from public.app_report_series_backup b
                          where (new.workspace_id is null or b.workspace_id = new.workspace_id) and b.how = 'trash' and b.at = pg_catalog.now());
  new.doubles_left := (select pg_catalog.count(*)::integer from (
                         select 1 from public.app_notes n
                          where (new.workspace_id is null or n.workspace_id = new.workspace_id) and n.record_kind = 'report_series' and n.deleted_at is null
                          group by n.workspace_id, n.record_props ->> 'series' having pg_catalog.count(*) > 1) d);
  new.misplaced_left := (select pg_catalog.count(*)::integer from public.app_notes c join public.app_notes p on p.id = c.parent_note_id
                          where (new.workspace_id is null or c.workspace_id = new.workspace_id) and c.record_kind = 'report' and c.deleted_at is null
                            and p.record_kind = 'report_series' and (c.metadata ->> 'folder_id') is distinct from (p.metadata ->> 'folder_id'));
  new.pending_left := (select pg_catalog.count(*)::integer from public.app_record_note_pending x
                        where new.workspace_id is null or x.workspace_id = new.workspace_id);
  return new;
end
$$;

revoke all on function private.app_report_series_run() from public, anon, authenticated, service_role;

create trigger app_report_series_run before insert on public.app_report_series_runs
  for each row execute function private.app_report_series_run();

-- 소급 한 번(모든 작업공간).
insert into public.app_report_series_runs (workspace_id) values (null);

-- 사후 확인: 새·바뀐 함수 DEFINER·search_path 고정·실행권 없음, 새 표 둘 RLS 켜짐·정책·API 권한 없음, 트리거 켜짐, 소급 한 줄,
-- 거울 표시 줄 남지 않음, 다시 맞출 일이 없는 작업공간에 두 벌 묶음·폴더가 다른 회차 없음. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname in ('app_report_series_root', 'app_report_series_place', 'app_report_series_has_text',
               'app_report_series_note', 'app_report_series_tidy', 'app_report_series_run', 'app_record_note_report_apply')
         and p.prosecdef and p.proconfig = array['search_path=""']
         and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) <> 7
     or (select count(*) from pg_class where relrowsecurity
           and oid in (to_regclass('public.app_report_series_backup'), to_regclass('public.app_report_series_runs'))) <> 2
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_report_series_backup'), to_regclass('public.app_report_series_runs')))
     or has_table_privilege('anon', 'public.app_report_series_backup', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_report_series_backup', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_report_series_backup', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_report_series_runs', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_report_series_runs', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_report_series_runs', 'select,insert,update,delete')
     or (select count(*) from pg_trigger where tgname = 'app_report_series_run' and tgenabled = 'O') <> 1
     or (select count(*) from public.app_report_series_runs) <> 1
     or exists (select 1 from public.app_record_note_sync_marks)
     or exists (select 1 from public.app_notes n
                 where n.record_kind = 'report_series' and n.deleted_at is null
                   and not exists (select 1 from public.app_record_note_pending x where x.workspace_id = n.workspace_id)
                 group by n.workspace_id, n.record_props ->> 'series' having count(*) > 1)
     or exists (select 1 from public.app_notes c join public.app_notes p on p.id = c.parent_note_id
                 where c.record_kind = 'report' and c.deleted_at is null and p.record_kind = 'report_series'
                   and (c.metadata ->> 'folder_id') is distinct from (p.metadata ->> 'folder_id')
                   and not exists (select 1 from public.app_record_note_pending x where x.workspace_id = c.workspace_id)) then
    raise exception 'REPORT_SERIES_ONE_NOTE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211010000', 'report_series_one_note', array['NTR6: one report series note per workspace and series name (the business area is no longer part of its key); the note sits in the area folder of the latest report in the series that set an area (or "no area"), so changing a report''s area moves the existing series note and its round notes instead of making a second one; duplicate series notes are merged (children moved, any hand-written text appended) and the extras, like series notes left empty, go to the trash; pre-change rows kept in a backup table and a run table (RLS on, no policy, no API privilege) backfills once']);
commit;
