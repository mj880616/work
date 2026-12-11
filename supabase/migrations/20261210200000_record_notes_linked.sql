begin;
-- NTR4 ①(요청: 노트의 담당조직 기록이 한 조직만 생기고, 사진만 넣은 기록은 노트에 안 생김). 앞: DB-1(20261210100000) 거울·DB-2(20261210110000) 저장.
-- 원인(저장소 확인): 조직 기록 입력칸에서 사진·파일을 넣고 저장한 기록은 조직 기록 표(app_suborganization_updates)가 아니라
--   잊지 말기 업데이트(app_notes kind 'basket', 첨부는 그 행의 attachments) + 연결 줄(app_record_links, organization_id)로 저장된다
--   (app/update-places.js saveUpdateFilesBehind → app_basket_confirm_links). 조직 화면은 두 곳을 합쳐 보여 주지만, DB-1 거울은 조직 기록 표만 읽고
--   그 표에만 트리거가 있어 사진 기록은 노트에 날짜 줄이 생기지 않았다(글이 빈 기록을 건너뛰는 것도, 맞추기 실패도 아님).
-- 이 파일이 하는 일(구조로 고침 — 거울 하나가 두 저장 길을 모두 맞춘다):
--   1) private.app_record_note_org_apply를 같은 서명으로 다시 만든다: 조직 노트의 기록 = 조직 기록 표 줄 + 이 조직에 연결한 휴지통 밖 잊지 말기 업데이트.
--      연결 기록은 날짜 줄(rid = 연결 줄 id, 날짜 = 업데이트 날짜, 글 = 연결 요약 또는 업데이트 글)과 상세(사진 블록 drive:<id>·파일 블록)로 들어가고,
--      그 첨부는 조직 노트 첨부에 같은 모양으로 둔다(노트 화면은 그 노트 첨부의 그림만 그림 — 노트 사진과 같은 길). 사진만 있는 기록도 날짜 줄이 된다.
--   2) public.app_record_note_save를 같은 서명·같은 권한으로 다시 만든다: 연결 기록 줄·상세는 서버만 맞추는 줄(읽은 그대로만 받음, 기록 표에 쓰지 않음).
--   3) 트리거 둘(함수는 private, DEFINER·search_path ''·실행권 없음): 연결 줄 표가 바뀌면(문장 단위, 조직마다 한 번), 연결된 잊지 말기 업데이트의
--      글·첨부·날짜·휴지통이 바뀌면(행 단위, 그 업데이트를 연결한 조직마다) 같은 거래에서 조직 노트를 맞춘다. 실패해도 저장은 막지 않는다(DB-1과 같음).
-- 노트 종류('note') 연결은 넣지 않는다: 이미 노트 나무에 있는 노트이고, 잠근 폴더 노트의 글이 조직 노트로 새지 않게.
-- 기존 표·칸·정책·표 권한·RLS는 그대로. 새 표·칸 없음. anon·PUBLIC 권한 없음. 기존 기록 행은 한 줄도 바꾸지 않는다(옛 기록 소급은 다음 파일 20261210210000).
-- 안전: 지금 운영 두 함수 원문 해시가 저장소 원문(DB-1·DB-2)과 다르면 멈춘다(그사이 다른 손이 고쳤으면 덮지 않음).
-- 짝: docs/20261210200000_record_notes_linked.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes, public.app_record_links, public.app_suborganization_updates in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210200000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210100000' and name = 'record_notes_mirror') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210110000' and name = 'record_notes_writeback') <> 1
     -- 다시 만드는 두 함수가 저장소 원문 그대로여야 한다.
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_org_apply(uuid)')
           and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = 'bc68ea131170b6ed1439eb3a00ed62f0') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)')
           and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '4b5b7dd256ed3da3b1c3dc3fdd2db606') <> 1
     or to_regprocedure('private.app_record_note_sync(text,uuid)') is null
     -- 이번에 만들 함수·트리거가 아직 없어야 한다.
     or to_regprocedure('private.app_record_note_on_links()') is not null or to_regprocedure('private.app_record_note_on_linked_note()') is not null
     or exists (select 1 from pg_trigger where tgname in ('app_record_note_links_ins', 'app_record_note_links_upd', 'app_record_note_links_del', 'app_record_note_linked_note'))
     -- 쓰는 칸과 그 모양.
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_record_links') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'note_id', 'organization_id') and atttypid = 'uuid'::regtype)
           or (attname in ('status', 'google_task_id', 'summary') and atttypid = 'text'::regtype))) <> 7
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname = 'attachments' and atttypid = 'jsonb'::regtype and attnotnull)
           or (attname in ('kind', 'record_kind') and atttypid = 'text'::regtype))) <> 3
     -- 두 표 RLS 켜짐, anon 표 권한 없음.
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_record_links'))) <> 2
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_record_links', 'select,insert,update,delete')
     -- 이 작업을 하는 역할이 표 주인 또는 RLS를 건너뛰는 역할이어야 한다.
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_record_links')) <> 1 then
    raise exception 'RECORD_NOTES_LINKED_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 조직 노트 하나를 그 조직의 휴지통 밖 기록 전부와 같게 맞춘다.
-- NTR4: 기록 = 조직 기록 표의 줄 + 이 조직에 연결한 잊지 말기 업데이트(조직 기록 입력칸에서 사진·파일과 함께 저장한 기록 — 기록 표가 아니라
-- 업데이트 + 연결 줄로 저장된다). 연결 기록의 날짜 줄 rid = 연결 줄 id, 글 = 연결 요약(없으면 업데이트 글), 상세 = 요약을 쓴 경우의 업데이트 글 +
-- 업데이트 첨부(그림은 사진 블록, 그 밖은 파일 블록, 모두 drive:<id>). 그 첨부는 이 노트 첨부에도 같은 모양(이름·종류·크기·Drive ID)으로 둔다
-- (노트 화면은 그 노트 첨부에 있는 그림만 그린다 — 노트 사진과 같은 길). 서버가 둔 첨부(기록 블록 안에만 있는 것)는 연결이 빠지면 함께 뺀다.
-- 본문 = [맨 위 사람 글] + 기록마다 [날짜 줄(record_line) + 상세(record_detail, 있으면) + 그 아래 사람 글], 날짜 최신이 위.
-- 사람 글은 같은 기록 id의 자리를 따라가고, 기록이 휴지통에 들어가 줄이 빠지면 그 아래 사람 글은 바로 위 기록(없으면 맨 위)에 붙는다.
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

-- 기록 노트 저장(노트 → 옛 표, 같은 거래). 반환 = {ok, updated_at(노트), added, changed, trashed}.
-- 오류(앱이 알아보는 낱말): NOT_FOUND(없음·남의 노트·휴지통), NOT_RECORD_NOTE, STALE(다른 곳에서 먼저 고침 — 다시 열기),
--   BUSY(거울 중), BAD_INPUT(본문 모양), RECORD_LINE_EMPTY(칩은 있는데 글이 빈 줄), RECORD_LINE_TOO_LONG, RECORD_NOTE_SERVER_PART(보고 결과 블록),
--   RECORD_PARENT_IN_TRASH(조직·보고가 휴지통).
-- NTR4: 조직 노트의 연결 기록 줄(잊지 말기 업데이트 연결, 날짜 줄 rid = 연결 줄 id)과 그 상세는 서버만 맞추는 줄이다. 읽은 그대로 돌려받아야 하고
--   (바뀌거나 빠지면 RECORD_NOTE_SERVER_PART) 기록 표에는 쓰지 않는다. 연결은 조직 화면·잊지 말기에서 뺀다.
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

-- 연결 줄 표: 문장 하나가 바꾼 조직마다 한 번 맞춘다(업데이트 연결만 — 할 일 연결·프로젝트 연결은 건드리지 않음).
create function private.app_record_note_on_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  -- 전환 표 이름은 그 트리거에 있는 것만 쓸 수 있어 문장 종류마다 따로 읽는다.
  if tg_op = 'INSERT' then
    for v_org in select distinct n.organization_id from new_rows n where n.organization_id is not null and n.note_id is not null loop
      perform private.app_record_note_sync('org', v_org);
    end loop;
  elsif tg_op = 'UPDATE' then
    for v_org in select z.org from (select n.organization_id as org from new_rows n where n.note_id is not null
                                     union select o.organization_id from old_rows o where o.note_id is not null) z
                  where z.org is not null loop
      perform private.app_record_note_sync('org', v_org);
    end loop;
  else
    for v_org in select distinct o.organization_id from old_rows o where o.organization_id is not null and o.note_id is not null loop
      perform private.app_record_note_sync('org', v_org);
    end loop;
  end if;
  return null;
end
$$;

-- 잊지 말기 업데이트: 글·첨부·날짜·휴지통이 바뀌면 그 업데이트를 연결한 조직마다 맞춘다(같은 작업공간 연결만은 org_apply가 거른다).
create function private.app_record_note_on_linked_note()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  for v_org in select distinct l.organization_id from public.app_record_links l
                where l.google_task_id is null and l.note_id = new.id and l.organization_id is not null loop
    perform private.app_record_note_sync('org', v_org);
  end loop;
  return null;
end
$$;

revoke all on function private.app_record_note_org_apply(uuid), private.app_record_note_on_links(), private.app_record_note_on_linked_note()
  from public, anon, authenticated, service_role;
revoke all on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) to authenticated;

create trigger app_record_note_links_ins after insert on public.app_record_links
  referencing new table as new_rows for each statement execute function private.app_record_note_on_links();
create trigger app_record_note_links_upd after update on public.app_record_links
  referencing old table as old_rows new table as new_rows for each statement execute function private.app_record_note_on_links();
create trigger app_record_note_links_del after delete on public.app_record_links
  referencing old table as old_rows for each statement execute function private.app_record_note_on_links();
create trigger app_record_note_linked_note after update of raw_text, attachments, occurred_at, deleted_at, kind on public.app_notes
  for each row when ((old.kind = 'basket' or new.kind = 'basket') and old.record_kind is null and new.record_kind is null
    and (old.raw_text is distinct from new.raw_text or old.attachments is distinct from new.attachments or old.occurred_at is distinct from new.occurred_at
      or old.deleted_at is distinct from new.deleted_at or old.kind is distinct from new.kind))
  execute function private.app_record_note_on_linked_note();

-- 사후 확인: 바뀐·새 private 함수 셋 DEFINER·search_path 고정·실행권 없음, 저장 함수는 authenticated만, 새 트리거 넷 켜짐,
-- 두 표 RLS·anon 권한 그대로. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname in ('app_record_note_org_apply', 'app_record_note_on_links', 'app_record_note_on_linked_note')
         and p.prosecdef and p.proconfig = array['search_path=""']
         and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) <> 3
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)')
           and prosecdef and proconfig = array['search_path=""']) <> 1
     or has_function_privilege('anon', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or (select count(*) from pg_trigger where tgname in ('app_record_note_links_ins', 'app_record_note_links_upd', 'app_record_note_links_del',
           'app_record_note_linked_note') and tgenabled = 'O') <> 4
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_record_links'))) <> 2
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_record_links', 'select,insert,update,delete') then
    raise exception 'RECORD_NOTES_LINKED_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261210200000', 'record_notes_linked', array['NTR4: org record notes also mirror the updates linked to the organization (photo or file records saved from the org record input), with their files as photo and file blocks and as the org note attachments; the record note save function keeps those linked lines server-only; two statement and row triggers keep them in step; same signatures and grants, no table, column, policy or grant change']);
commit;
