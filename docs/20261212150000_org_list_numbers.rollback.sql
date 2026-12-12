begin;
-- 20261212150000_org_list_numbers의 짝 되돌리기. SQL Editor 경로 전용(확장 규칙 migration이라 workflow rollback 모드 밖).
-- 하는 일: 조직 노트 거울 함수를 20261211030000 원문으로 되돌리고, 번호가 붙은 조직 노트 제목을 거울로 다시 맞춘 뒤(번호 없는 조직 이름),
--   번호 맞추기 함수·도움 함수 둘·번호 칸·검사·기록 1행을 지운다.
-- 그대로 두는 것: 이미 번호가 붙은 업무 자료 폴더 이름(드라이브 폴더 이름과 같게 유지 — 필요하면 사람이 고친다)·폴더 순서·노트 순서 값(metadata.order)·
--   '조직 기록' 폴더 정렬(내가 정한 순서). 먼저 이 함수를 부르는 화면 PR을 되돌리거나, 되돌린 뒤 화면의 번호 맞추기 부름이 조용히 건너뛰는 것을 알고 진행한다.
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table public.app_suborganizations, public.app_library_folders, public.app_notes, public.app_note_folders in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261212150000' and name = 'org_list_numbers') <> 1 then
    raise exception 'ORG_LIST_NUMBERS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

-- 조직 노트 거울 원문(20261211030000).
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

revoke all on function private.app_record_note_org_apply(uuid) from public, anon, authenticated, service_role;

-- 번호가 붙은 조직 노트 제목을 원문 거울로 다시 맞춘다(번호 없는 조직 이름). 기록 내용은 바꾸지 않는다.
do $$
declare
  r record;
begin
  for r in select n.record_ref from public.app_notes n
            where n.record_kind = 'org' and n.record_ref is not null and n.title ~ '^[0-9]{1,3}\. '
            order by n.record_ref loop
    perform private.app_record_note_sync('org', r.record_ref);
  end loop;
end
$$;

drop function public.app_org_numbers_apply(uuid, uuid[], jsonb);
drop function private.app_org_numbered_name(integer, text, integer);
drop function private.app_org_number_strip(text);

alter table public.app_suborganizations drop constraint app_suborganizations_list_no_check;
alter table public.app_suborganizations drop column list_no;

delete from supabase_migrations.schema_migrations
  where version = '20261212150000' and name = 'org_list_numbers';
commit;
