begin;
-- 20261210200000_record_notes_linked의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 함수·트리거 지우기를 받지 않는다).
-- 두 함수(조직 노트 맞추기·기록 노트 저장)를 DB-1·DB-2 원문으로 되돌리고, 새 트리거 넷·함수 둘·기록 1행을 지운다.
-- 그다음 조직 노트를 모두 한 번씩 다시 맞춰 연결 기록 줄을 뺀다(되돌린 저장 함수가 그 줄을 새 기록으로 착각하지 않게). 그 줄 아래 사람 글은 바로 위 기록에 붙는다.
-- 조직 노트 첨부에 서버가 넣은 사진·파일 항목은 남는다(Drive 파일·잊지 말기 업데이트·연결·기록 표는 처음부터 바뀌지 않았다).
-- 소급(20261210210000)을 적용했다면 그 rollback을 먼저 한다.
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table public.app_notes, public.app_record_links, public.app_suborganization_updates in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261210200000' and name = 'record_notes_linked') <> 1
     or exists (select 1 from supabase_migrations.schema_migrations where version = '20261210210000') then
    raise exception 'RECORD_NOTES_LINKED_ROLLBACK_BLOCKED: migration record differs or the backfill is still recorded';
  end if;
end
$$;

drop trigger if exists app_record_note_links_ins on public.app_record_links;
drop trigger if exists app_record_note_links_upd on public.app_record_links;
drop trigger if exists app_record_note_links_del on public.app_record_links;
drop trigger if exists app_record_note_linked_note on public.app_notes;
drop function if exists private.app_record_note_on_links();
drop function if exists private.app_record_note_on_linked_note();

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
begin
  select s.id, s.workspace_id, s.name, s.deleted_at into o from public.app_suborganizations s where s.id = p_org;
  if not found then
    return;
  end if;
  select n.id, n.doc, n.title, n.record_props, n.metadata, n.deleted_at into v_note from public.app_notes n
   where n.workspace_id = o.workspace_id and n.record_kind = 'org' and n.record_ref = o.id;
  -- 휴지통 밖 기록 id 목록(이 조직, 같은 작업공간 조직이므로 같은 작업공간).
  select coalesce(pg_catalog.jsonb_agg(u.id::text), '[]'::jsonb) into v_live
    from public.app_suborganization_updates u where u.organization_id = o.id and u.deleted_at is null;
  if v_note.id is null and pg_catalog.jsonb_array_length(v_live) = 0 then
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
  end if;
  v_content := v_head;
  for r in select u.id, u.occurred_at, u.raw_text, u.detail_text, u.doc
             from public.app_suborganization_updates u
            where u.organization_id = o.id and u.deleted_at is null
            order by u.occurred_at desc, u.id desc loop
    v_out := private.app_record_note_inline(r.raw_text);
    -- 빈 내용은 content 칸을 두지 않는다(편집기가 저장하는 모양과 같게 — 지킴이가 블록을 글자 그대로 비교).
    v_content := v_content || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'type', 'record_line',
      'attrs', pg_catalog.jsonb_build_object('rid', r.id::text,
                 'date', pg_catalog.to_char(r.occurred_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
                 'at', pg_catalog.to_char(r.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
      ) || case when pg_catalog.jsonb_array_length(v_out) > 0 then pg_catalog.jsonb_build_object('content', v_out) else '{}'::jsonb end);
    v_out := private.app_record_note_blocks(r.doc, r.detail_text);
    if pg_catalog.jsonb_array_length(v_out) > 0 then
      v_content := v_content || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', 'record_detail', 'attrs', pg_catalog.jsonb_build_object('rid', r.id::text), 'content', v_out));
    end if;
    v_content := v_content || coalesce(v_free -> r.id::text, '[]'::jsonb);
  end loop;
  v_title := private.app_record_note_name(o.name, '조직', 200);
  v_props := pg_catalog.jsonb_build_object('organization_id', o.id::text, 'organization_name', o.name,
               'organization_deleted', o.deleted_at is not null);
  if v_note.id is null then
    insert into public.app_notes (workspace_id, kind, title, raw_text, doc, metadata, record_kind, record_ref, record_props)
    values (o.workspace_id, 'note', v_title, private.app_record_note_text(v_content),
            pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_content)),
            pg_catalog.jsonb_build_object('folder_id', v_root::text, 'folder', v_root_name),
            'org', o.id, v_props);
  elsif v_note.doc -> 'doc' -> 'content' is distinct from v_content or v_note.title is distinct from v_title
        or v_note.record_props is distinct from v_props or (v_note.metadata ->> 'folder_id') is distinct from v_root::text
        or (v_note.metadata ->> 'folder') is distinct from v_root_name then
    update public.app_notes
       set title = v_title,
           raw_text = private.app_record_note_text(v_content),
           doc = pg_catalog.jsonb_build_object('v', 'ed1', 'doc', pg_catalog.jsonb_build_object('type', 'doc', 'content', v_content)),
           metadata = coalesce(metadata, '{}'::jsonb) || pg_catalog.jsonb_build_object('folder_id', v_root::text, 'folder', v_root_name),
           record_props = v_props,
           updated_at = pg_catalog.now()
     where id = v_note.id;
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

revoke all on function private.app_record_note_org_apply(uuid) from public, anon, authenticated, service_role;
revoke all on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) to authenticated;

-- 조직 노트를 모두 다시 맞춘다(연결 기록 줄이 빠짐). 맞추기가 실패한 조직은 '다시 맞출 일'에 남는다.
do $$
declare
  v_org uuid;
begin
  for v_org in select n.record_ref from public.app_notes n where n.record_kind = 'org' order by n.workspace_id, n.record_ref loop
    perform private.app_record_note_sync('org', v_org);
  end loop;
end
$$;

do $$
begin
  if (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_org_apply(uuid)') and md5(prosrc) = 'bc68ea131170b6ed1439eb3a00ed62f0') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)') and md5(prosrc) = '4b5b7dd256ed3da3b1c3dc3fdd2db606') <> 1 then
    raise exception 'RECORD_NOTES_LINKED_ROLLBACK_FAILED: function source differs';
  end if;
end
$$;

delete from supabase_migrations.schema_migrations where version = '20261210200000' and name = 'record_notes_linked';
commit;
