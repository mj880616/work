begin;
-- NTR3 기록을 노트로 2단계 DB-2(요청 #3984, 계획 docs/design/note-records-stage2.md 5절). 앞: 20261210100000_record_notes_mirror(DB-1, 옛 표 → 노트 거울).
-- 사용자 결정(2026-12-10): 원본은 노트 하나, 두 벌이 따로 고쳐지는 기간 없음. 조직 기록 = 조직 노트 안 날짜 줄(날짜 칩 + 한 줄) + 그 아래 상세,
--   사업 보고 = 보고 노트의 틀 칸(날짜·제목·회의 이름·회차·장소). 칩을 지운 줄은 보통 글이 되어 보고에서 빠짐.
-- 이 파일(DB-2)이 하는 일: 노트 → 옛 표. 노트 편집기가 기록 노트를 저장할 때 부르는 서버 함수 하나
--   public.app_record_note_save(노트 id, 새 본문, 기준 시각, 틀 칸)를 더한다. 한 번 부르면 같은 거래 안에서
--   ① 노트 본문(사람 글 + 날짜 줄)을 저장하고 ② 조직 기록 표(app_suborganization_updates)·사업 보고 표(app_meetings)를 맞춘다:
--     - 날짜 줄 글 → 기록 한 줄(raw_text, 고치면 서식 사본 doc은 비움), 날짜 칩 → occurred_at의 날짜(시각 그대로), 바로 아래 상세 → detail_text.
--     - 기록 id가 없는(또는 이 조직의 휴지통 밖 기록이 아닌) 날짜 줄 = 새 기록 1행(id는 서버가 붙임 — 보낸 id를 믿지 않음).
--     - 날짜 줄이 사라진 기록 = 휴지통(deleted_at, 조직 기록 [삭제]와 같은 표시 칸 — 휴지통에서 되살리면 날짜 줄이 다시 생김).
--     - 보고 노트는 틀 칸만(결과 블록 record_body는 이번에도 서버만 — 사업 보고 화면에서 고침).
--   옛 표가 바뀌면 DB-1 거울 트리거가 같은 거래에서 노트를 다시 정리한다(날짜 최신이 위, 사람 글은 그 기록 id를 따라감).
-- 되부름 막기: 노트 → 옛 표는 트리거가 아니라 이 함수에서만 일어난다. 노트 표에 옛 표를 쓰는 트리거를 두지 않으므로
--   거울(옛 표 → 노트)이 이 함수를 다시 부를 길이 없고, 이 함수는 거울이 도는 중(서버 쓰기 표시 app_record_note_sync_marks가 이미 있음)이면 거절한다.
--   노트 표에 직접 고치는 길(PostgREST update)은 DB-1 지킴이가 그대로 막는다 — 기록 부분이 바뀌는 길은 이 함수 하나.
-- 권한: 함수는 SECURITY DEFINER·search_path ''. 실행권은 authenticated만(anon·PUBLIC·service_role 없음).
--   로그인(auth.uid())과 노트 행의 작업공간 주인 확인(private.app_is_workspace_owner)으로만 움직이고, 클라이언트가 보낸 작업공간·조직 값은 받지 않는다.
--   남의 노트 id는 '없음'과 같은 거절. 조직 기록을 읽을 때 휴지통 행(deleted_at)은 직접 거른다(DEFINER라 숨김 정책을 건너뛰므로).
--   돌려주는 값은 개수와 노트 updated_at뿐(기록 내용 없음).
-- 기존 표·칸·정책·표 권한·트리거·DB-1 함수는 그대로. 새 표·칸 없음. 화면 변경 없음(편집기 날짜 칩 쓰기는 화면 PR).
-- 선행: 20261210100000_record_notes_mirror 적용 뒤.
-- 짝: docs/20261210110000_record_notes_writeback.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210110000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210100000' and name = 'record_notes_mirror') <> 1
     -- 이번에 만들 함수가 아직 없어야 한다.
     or to_regprocedure('public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)') is not null
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname like 'app\_record\_writeback\_%')
     -- DB-1이 만든 것: 서버 쓰기 표시 표·거울 함수·지킴이 트리거.
     or to_regclass('public.app_record_note_sync_marks') is null
     or to_regprocedure('private.app_record_note_syncing()') is null
     or to_regprocedure('private.app_record_note_text(jsonb)') is null
     or to_regprocedure('private.app_is_workspace_owner(uuid)') is null
     or (select count(*) from pg_trigger where tgname in ('app_record_note_guard', 'app_record_note_updates_ins', 'app_record_note_updates_upd',
         'app_record_note_meeting') and tgenabled = 'O') <> 4
     -- 쓰는 칸과 그 모양.
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'record_ref') and atttypid = 'uuid'::regtype)
           or (attname in ('record_kind', 'raw_text') and atttypid = 'text'::regtype)
           or (attname = 'doc' and atttypid = 'jsonb'::regtype)
           or (attname in ('deleted_at', 'updated_at') and atttypid = 'timestamptz'::regtype))) <> 8
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_suborganization_updates') and not attisdropped
         and ((attname in ('id', 'organization_id', 'created_by') and atttypid = 'uuid'::regtype)
           or (attname in ('raw_text', 'detail_text') and atttypid = 'text'::regtype)
           or (attname = 'doc' and atttypid = 'jsonb'::regtype)
           or (attname in ('occurred_at', 'deleted_at', 'updated_at') and atttypid = 'timestamptz'::regtype))) <> 9
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_suborganizations') and not attisdropped
         and ((attname in ('id', 'workspace_id') and atttypid = 'uuid'::regtype) or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 3
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_meetings') and not attisdropped
         and ((attname in ('id', 'workspace_id') and atttypid = 'uuid'::regtype)
           or (attname in ('title', 'series_name', 'location') and atttypid = 'text'::regtype)
           or (attname = 'round_no' and atttypid = 'integer'::regtype)
           or (attname in ('meeting_at', 'deleted_at') and atttypid = 'timestamptz'::regtype))) <> 8
     -- 네 표 모두 RLS 켜짐, anon 표 권한 없음.
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_suborganization_updates'),
         to_regclass('public.app_suborganizations'), to_regclass('public.app_meetings'))) <> 4
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_suborganization_updates', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_meetings', 'select,insert,update,delete')
     -- 서버 쓰기 표시 표는 API 역할 권한이 없어야 한다(사람이 흉내 낼 수 없음).
     or has_table_privilege('authenticated', 'public.app_record_note_sync_marks', 'select,insert,update,delete')
     -- 이 작업을 하는 역할이 표 주인 또는 RLS를 건너뛰는 역할이어야 한다.
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_suborganization_updates')) <> 1 then
    raise exception 'RECORD_NOTES_WRITEBACK_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 줄 노드(text·hard_break) → 글. 다른 줄 노드(멘션 등)는 글이 없으면 빠진다. 제어 문자는 지운다.
create function private.app_record_writeback_plain(p jsonb)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select pg_catalog.regexp_replace(coalesce(pg_catalog.string_agg(
           case when x.node ->> 'type' = 'hard_break' then E'\n' else coalesce(x.node ->> 'text', '') end, '' order by x.i), ''),
         '[\x01-\x09\x0b-\x1f\x7f]', '', 'g')
    from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality x(node, i)
$$;

-- 날짜 글(YYYY-MM-DD) → 날짜. 모양이 다르거나 없는 날이면 null.
create function private.app_record_writeback_day(p text)
returns date
language plpgsql
immutable
security definer
set search_path = ''
as $$
begin
  if p is null or p !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return null;
  end if;
  if pg_catalog.to_char(pg_catalog.to_date(p, 'YYYY-MM-DD'), 'YYYY-MM-DD') <> p then
    return null;
  end if;
  return pg_catalog.to_date(p, 'YYYY-MM-DD');
exception when others then
  return null;
end
$$;

-- 기록 노트 저장(노트 → 옛 표, 같은 거래). 반환 = {ok, updated_at(노트), added, changed, trashed}.
-- 오류(앱이 알아보는 낱말): NOT_FOUND(없음·남의 노트·휴지통), NOT_RECORD_NOTE, STALE(다른 곳에서 먼저 고침 — 다시 열기),
--   BUSY(거울 중), BAD_INPUT(본문 모양), RECORD_LINE_EMPTY(칩은 있는데 글이 빈 줄), RECORD_LINE_TOO_LONG, RECORD_NOTE_SERVER_PART(보고 결과 블록),
--   RECORD_PARENT_IN_TRASH(조직·보고가 휴지통).
create function public.app_record_note_save(p_note uuid, p_doc jsonb, p_base timestamptz, p_props jsonb)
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
  -- 지금 노트(서버가 맞춘 모양)의 날짜 줄·상세.
  v_cur := null;
  for e in select x.node from pg_catalog.jsonb_array_elements(v_old) with ordinality x(node, i) order by x.i loop
    if e.node ->> 'type' = 'record_line' and (e.node -> 'attrs' ->> 'rid') is not null and v_live ? (e.node -> 'attrs' ->> 'rid') then
      v_cur := e.node -> 'attrs' ->> 'rid';
      v_old_line := v_old_line || pg_catalog.jsonb_build_object(v_cur, e.node);
    elsif e.node ->> 'type' = 'record_line' then
      v_cur := null;
    elsif e.node ->> 'type' = 'record_detail' and v_cur is not null then
      v_old_detail := v_old_detail || pg_catalog.jsonb_build_object(v_cur, coalesce(e.node -> 'content', '[]'::jsonb));
    end if;
  end loop;
  -- 새 본문: 날짜 줄마다 기록 id를 정하고(이 조직의 휴지통 밖 기록이면 그대로, 아니면 서버가 새로), 상세는 바로 위 날짜 줄에 붙인다.
  v_cur := null;
  for e in select x.node from pg_catalog.jsonb_array_elements(v_new) with ordinality x(node, i) order by x.i loop
    if pg_catalog.jsonb_typeof(e.node) <> 'object' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    if e.node ->> 'type' = 'record_line' then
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

revoke all on function private.app_record_writeback_plain(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.app_record_writeback_day(text) from public, anon, authenticated, service_role;
revoke all on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) to authenticated;

-- 사후 확인: 새 함수 셋 모두 DEFINER·search_path 고정, private 둘은 실행권 없음, 저장 함수는 authenticated만(anon·service_role 없음).
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where ((n.nspname = 'private' and p.proname in ('app_record_writeback_plain', 'app_record_writeback_day'))
          or (n.nspname = 'public' and p.proname = 'app_record_note_save'))
         and p.prosecdef and p.proconfig = array['search_path=""']) <> 3
     or has_function_privilege('anon', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.app_record_writeback_plain(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.app_record_writeback_day(text)', 'execute') then
    raise exception 'RECORD_NOTES_WRITEBACK_POSTCHECK_FAILED; rollback';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261210110000', 'record_notes_writeback', array['NTR3 record notes write-back: public.app_record_note_save (note -> org records and business reports in the same transaction)']);
commit;
