begin;
-- ORN1 조직 폴더 번호(요청 #4251, 사용자 결정 12/12): 업무 자료 조직 폴더(자료실 폴더 중 담당조직과 짝인 것)와 노트 '조직 기록' 아래 조직 노트에
--   조직 관리(담당조직) 순서대로 '01. ○○' 번호를 붙이고, 순서를 바꾸거나 조직을 더하거나 지우거나 이름을 바꾸면 번호·순서가 저절로 따라가게 한다.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"으로만 한다(이 브랜치는 적용 직전 정지).
--
-- 번호는 '이름 글자'로 저장한다(화면에서만 붙이지 않음): 자료실 폴더 이름은 드라이브 실제 폴더 이름과 같게 맞춰진다
--   (supabase/functions/_shared/library-mirror.mjs — 앱 이름이 바뀌면 드라이브 폴더 이름을 고친다, 사용자 원칙 "드라이브 폴더 = DB = 화면").
--   화면에서만 붙이면 드라이브 폴더에는 번호가 없어 둘이 어긋난다. 노트 제목도 같은 '01. ○○' 글자다.
-- 순서의 기준은 화면이 쓰는 한 곳(app/organization-order.js + 보관한 조직은 맨 아래, app/suborganizations.js 목록과 같은 순서)이다.
--   순서 값(view_prefs.org_order)은 조직 '이름'으로 되어 있고 끝 묶음은 가나다순이라 서버에서 다시 계산하면 정렬이 어긋날 수 있어,
--   화면이 그 순서의 조직 id 목록을 보내고 서버는 '자기 작업공간 조직인지'만 확인해 번호를 매긴다(목록에 없는 내 조직은 이름순으로 뒤에).
--
-- 바꾸는 것:
--  1) public.app_suborganizations.list_no integer 칸 하나(1~999, 비움 = 번호 없음). 서버 함수가 쓴다. 기존 행은 비움으로 시작(줄 내용 변경 없음).
--  2) private 도움 함수 둘(번호 떼기·번호 붙이기, 실행권 없음).
--  3) private.app_record_note_org_apply(uuid)를 20261211030000 원문에서 두 줄만 바꿔 같은 서명·같은 권한으로 다시 만든다:
--     조직 행을 읽을 때 list_no를 함께 읽고, 노트 제목 = '01. ' + 조직 이름(번호가 있고 휴지통이 아닐 때). 나머지는 글자 그대로.
--  4) 새 함수 public.app_org_numbers_apply(p_workspace uuid, p_orgs uuid[], p_renamed jsonb) -> jsonb
--     (SECURITY DEFINER, 빈 search_path, authenticated만 실행, PUBLIC·anon·service_role 실행권 없음):
--     - 그 작업공간의 주인(private.app_is_workspace_owner)만. 남의 작업공간이면 ORG_NUMBERS_FORBIDDEN.
--     - 휴지통 밖·쓰는 중(active) 조직에 p_orgs 순서대로 1부터 번호(목록에 없는 내 조직은 이름순으로 뒤에). 다른 작업공간 id는 무시.
--       휴지통·안 쓰는 조직은 번호를 비운다.
--     - 그 조직과 짝인 자료실 폴더(organization_id, 휴지통 밖) 이름 = '01. ' + 지금 이름에서 앞 번호를 뗀 것(사람이 고친 이름은 그대로, 번호만 맞춤).
--       p_renamed {조직 id: 옛 조직 이름}가 있고 폴더 이름(번호 뗀 것)이 옛 조직 이름과 같으면 새 조직 이름으로(사람이 고친 폴더 이름은 그대로).
--       휴지통 조직의 폴더는 번호만 뗀다. 짝 없는 폴더 이름은 건드리지 않는다.
--       번호 폴더가 있는 부모 아래 순서(sort_order) = 번호순, 그다음 짝 없는 폴더(원래 순서 그대로).
--     - 번호가 바뀐 조직의 조직 노트는 기존 거울(private.app_record_note_sync)로 제목을 다시 맞추고, 노트 순서 값(metadata.order)을 번호순으로.
--       '조직 기록' 맨 위 폴더 정렬을 고른 적이 없으면(note_sort 비움) '내가 정한 순서'로.
--     - 돌려주는 값은 숫자뿐(이름·내용 없음). 드라이브 폴더 이름은 화면이 이어서 부르는 드라이브 맞추기(workspace-drive drive-mirror auto)가 고친다.
-- 안 하는 것: 정책·표 권한·RLS·트리거 변경, anon·PUBLIC 권한, 다른 작업공간 행, rtw_* 객체, 기존 행 내용 변경(적용 자체는 아무 이름도 바꾸지 않는다 —
--   첫 번호는 주인이 앱을 열 때 화면이 이 함수를 불러 붙인다).
-- 앞 단계: 20261211030000_record_notes_top_blank(조직 노트 함수 원문 해시 확인), 20261211000000_note_folder_note_sort, 20261124160000_library_org_folder.
-- 짝: docs/20261212150000_org_list_numbers.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table public.app_suborganizations, public.app_library_folders, public.app_notes, public.app_note_folders in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212150000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261211030000' and name = 'record_notes_top_blank') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261211000000' and name = 'note_folder_note_sort') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261124160000' and name = 'library_org_folder') <> 1
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_suborganizations') and attname = 'list_no' and not attisdropped)
     or to_regprocedure('public.app_org_numbers_apply(uuid,uuid[],jsonb)') is not null
     or to_regprocedure('private.app_org_number_strip(text)') is not null
     or to_regprocedure('private.app_org_numbered_name(integer,text,integer)') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_record_note_sync(text,uuid)') and prosecdef)
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_record_note_name(text,text,integer)'))
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_record_note_org_apply(uuid)')
                    and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '29ed51a2e4ac14cd54723b0bbc425088')
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_suborganizations') and not attisdropped
         and ((attname in ('id', 'workspace_id') and atttypid = 'uuid'::regtype) or (attname = 'name' and atttypid = 'text'::regtype)
           or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype) or (attname = 'active' and atttypid = 'boolean'::regtype))) <> 5
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_library_folders') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_id', 'organization_id') and atttypid = 'uuid'::regtype) or (attname = 'name' and atttypid = 'text'::regtype)
           or (attname = 'sort_order' and atttypid = 'integer'::regtype) or (attname in ('deleted_at', 'created_at') and atttypid = 'timestamptz'::regtype))) <> 8
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname in ('workspace_id', 'record_ref') and atttypid = 'uuid'::regtype) or (attname = 'record_kind' and atttypid = 'text'::regtype)
           or (attname = 'metadata' and atttypid = 'jsonb'::regtype) or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 5
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_note_folders') and not attisdropped
         and ((attname = 'workspace_id' and atttypid = 'uuid'::regtype) or (attname in ('record_role', 'note_sort') and atttypid = 'text'::regtype))) <> 3
     or exists (select 1 from pg_class where oid in (to_regclass('public.app_suborganizations'), to_regclass('public.app_library_folders'),
                  to_regclass('public.app_notes'), to_regclass('public.app_note_folders'))
                and (not relrowsecurity or relacl::text ~ '(^|[{,])(anon)?=')) then
    raise exception 'ORG_LIST_NUMBERS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 조직 번호 칸.
alter table public.app_suborganizations add column list_no integer;
alter table public.app_suborganizations add constraint app_suborganizations_list_no_check check (list_no is null or list_no between 1 and 999);

-- 2) 도움 함수: 이름 앞 번호('01. ', '7. ', '100. ') 떼기 / 번호 붙이기(번호 없으면 이름 그대로). 실행권 없음.
create function private.app_org_number_strip(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.regexp_replace(coalesce(p, ''), '[[:cntrl:]]+', ' ', 'g'),
           '^[[:space:]]*[0-9]{1,3}\.[[:space:]]+', ''))
$$;

create function private.app_org_numbered_name(p_no integer, p_name text, p_max integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_no is null then pg_catalog.btrim(pg_catalog.left(pg_catalog.btrim(coalesce(p_name, '')), p_max))
              else pg_catalog.btrim(x.prefix || pg_catalog.left(pg_catalog.btrim(coalesce(p_name, '')),
                     greatest(p_max - pg_catalog.char_length(x.prefix), 0))) end
    from (select pg_catalog.lpad(p_no::text, 2, '0') || '. ' as prefix) x
$$;

revoke all on function private.app_org_number_strip(text), private.app_org_numbered_name(integer, text, integer)
  from public, anon, authenticated, service_role;

-- 3) 조직 노트 거울: 20261211030000 원문에서 조직 행 읽기(list_no 더함)·제목 두 줄만 바꿈.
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
  select s.id, s.workspace_id, s.name, s.deleted_at, s.list_no into o from public.app_suborganizations s where s.id = p_org;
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
  -- ORN1: 조직 관리 순서 번호(list_no, app_org_numbers_apply가 둔다)가 있으면 제목 앞에 '01. '. 휴지통 조직은 번호 없음.
  v_title := private.app_record_note_name(private.app_org_numbered_name(case when o.deleted_at is null then o.list_no end, o.name, 200), '조직', 200);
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

-- 4) 번호 맞추기(주인만, 자기 작업공간만). 화면이 조직 관리 순서의 조직 id 목록을 보낸다.
create function public.app_org_numbers_apply(p_workspace uuid, p_orgs uuid[], p_renamed jsonb default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_changed uuid[];
  v_gone uuid[];
  v_live integer := 0;
  v_folders integer := 0;
  v_moved integer := 0;
  v_notes integer := 0;
  v_base text;
  v_name text;
  v_old text;
  rw record;
begin
  if p_workspace is null or p_orgs is null or coalesce(pg_catalog.array_length(p_orgs, 1), 0) > 1000
     or (p_renamed is not null and (pg_catalog.jsonb_typeof(p_renamed) <> 'object'
         or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(p_renamed)) > 50)) then
    raise exception using errcode = '22023', message = 'ORG_NUMBERS_ARGS';
  end if;
  if not private.app_is_workspace_owner(p_workspace) then
    raise exception using errcode = '42501', message = 'ORG_NUMBERS_FORBIDDEN';
  end if;
  -- 같은 작업공간 맞추기는 한 번에 하나(조직 행 잠금).
  perform 1 from public.app_suborganizations s where s.workspace_id = p_workspace for update;

  -- 번호: 휴지통 밖·쓰는 중 조직만, 보낸 순서대로(목록에 없는 조직은 이름순으로 뒤에). 다른 작업공간 id는 live에 없어 무시된다.
  with live as (
    select s.id, s.name from public.app_suborganizations s
     where s.workspace_id = p_workspace and s.deleted_at is null and s.active is distinct from false
  ), pos as (
    select u.o as id, pg_catalog.min(u.i) as i from pg_catalog.unnest(p_orgs) with ordinality u(o, i) group by u.o
  ), ranked as (
    select l.id, (pg_catalog.row_number() over (order by p.i nulls last, pg_catalog.convert_to(l.name, 'UTF8'), l.id))::integer as no
      from live l left join pos p on p.id = l.id
  ), upd as (
    update public.app_suborganizations s set list_no = rk.no from ranked rk
     where s.id = rk.id and s.workspace_id = p_workspace and s.list_no is distinct from rk.no
     returning s.id
  )
  select coalesce(pg_catalog.array_agg(upd.id), '{}'::uuid[]) into v_changed from upd;
  with gone as (
    update public.app_suborganizations s set list_no = null
     where s.workspace_id = p_workspace and (s.deleted_at is not null or s.active is false) and s.list_no is not null
     returning s.id
  )
  select coalesce(pg_catalog.array_agg(gone.id), '{}'::uuid[]) into v_gone from gone;
  select pg_catalog.count(*)::integer into v_live from public.app_suborganizations s where s.workspace_id = p_workspace and s.list_no is not null;

  -- 짝 폴더 이름: 앞 번호만 맞춘다(사람이 고친 이름은 그대로).
  for rw in select f.id, f.name, f.organization_id, s.name as org_name,
                  case when s.deleted_at is null and s.active is distinct from false then s.list_no end as no
             from public.app_library_folders f join public.app_suborganizations s on s.id = f.organization_id
            where f.workspace_id = p_workspace and s.workspace_id = p_workspace and f.deleted_at is null
            order by f.id loop
    v_base := private.app_org_number_strip(rw.name);
    v_old := case when p_renamed is not null then private.app_org_number_strip(p_renamed ->> rw.organization_id::text) end;
    if v_base = '' or (v_old is not null and v_old <> '' and v_base = v_old) then
      v_base := private.app_org_number_strip(rw.org_name);
    end if;
    v_name := private.app_org_numbered_name(rw.no, v_base, 40);
    if v_name <> '' and v_name is distinct from rw.name then
      update public.app_library_folders f set name = v_name where f.id = rw.id and f.workspace_id = p_workspace;
      v_folders := v_folders + 1;
    end if;
  end loop;

  -- 짝 폴더 순서: 번호 폴더가 있는 부모 아래만, 번호순 → 짝 없는(또는 번호 없는) 폴더는 원래 순서대로 뒤에.
  with kids as (
    select f.id, f.sort_order,
           (pg_catalog.row_number() over (partition by f.parent_id
              order by (s.list_no is null), s.list_no, f.sort_order, f.created_at, f.id))::integer * 10 as want
      from public.app_library_folders f
      left join public.app_suborganizations s on s.id = f.organization_id and s.workspace_id = p_workspace
           and s.deleted_at is null and s.active is distinct from false
     where f.workspace_id = p_workspace and f.deleted_at is null
       and exists (select 1 from public.app_library_folders g join public.app_suborganizations t on t.id = g.organization_id
                    where g.workspace_id = p_workspace and g.deleted_at is null and g.parent_id is not distinct from f.parent_id
                      and t.workspace_id = p_workspace and t.deleted_at is null and t.active is distinct from false and t.list_no is not null)
  ), moved as (
    update public.app_library_folders f set sort_order = k.want from kids k
     where f.id = k.id and f.workspace_id = p_workspace and f.sort_order is distinct from k.want
     returning f.id
  )
  select pg_catalog.count(*)::integer into v_moved from moved;

  -- 조직 노트: 번호가 바뀐 조직만 기존 거울로 제목을 다시 맞춘다(노트가 없고 기록도 없으면 거울이 아무것도 만들지 않는다).
  for rw in select x.id from pg_catalog.unnest(v_changed || v_gone) x(id) order by x.id loop
    perform private.app_record_note_sync('org', rw.id);
  end loop;
  select pg_catalog.count(*)::integer into v_notes from public.app_notes n
   where n.workspace_id = p_workspace and n.record_kind = 'org' and n.record_ref = any (v_changed || v_gone);
  -- 노트 순서 값(내가 정한 순서) = 번호순.
  update public.app_notes n
     set metadata = coalesce(n.metadata, '{}'::jsonb) || pg_catalog.jsonb_build_object('order', s.list_no * 10)
    from public.app_suborganizations s
   where n.workspace_id = p_workspace and n.record_kind = 'org' and n.record_ref = s.id and s.workspace_id = p_workspace
     and s.list_no is not null and (n.metadata -> 'order') is distinct from pg_catalog.to_jsonb(s.list_no * 10);
  -- '조직 기록' 맨 위 폴더: 정렬을 고른 적이 없을 때만 '내가 정한 순서'로(고른 값은 그대로).
  update public.app_note_folders f set note_sort = 'manual'
   where f.workspace_id = p_workspace and f.record_role = 'org_root' and f.note_sort is null and v_live > 0;

  return pg_catalog.jsonb_build_object('ok', true, 'numbered', v_live, 'orgs_changed', pg_catalog.cardinality(v_changed || v_gone),
    'folders_renamed', v_folders, 'folders_moved', v_moved, 'notes_synced', v_notes);
end
$$;

revoke all on function public.app_org_numbers_apply(uuid, uuid[], jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_org_numbers_apply(uuid, uuid[], jsonb) to authenticated;

do $$
begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.app_suborganizations'::regclass and attname = 'list_no' and not attisdropped
                   and atttypid = 'integer'::regtype and not attnotnull)
     or (select count(*) from pg_constraint where conrelid = 'public.app_suborganizations'::regclass and conname = 'app_suborganizations_list_no_check'
           and contype = 'c' and convalidated) <> 1
     or exists (select 1 from public.app_suborganizations where list_no is not null)
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_org_numbers_apply(uuid,uuid[],jsonb)')
         and prosecdef and proconfig = array['search_path=""'] and coalesce(proacl::text, '') !~ '(^|[{,])=')
     or not has_function_privilege('authenticated', 'public.app_org_numbers_apply(uuid,uuid[],jsonb)', 'execute')
     or has_function_privilege('anon', 'public.app_org_numbers_apply(uuid,uuid[],jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_org_numbers_apply(uuid,uuid[],jsonb)', 'execute')
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_record_note_org_apply(uuid)')
         and prosecdef and proconfig = array['search_path=""'] and prosrc ~ 'app_org_numbered_name' and coalesce(proacl::text, '') !~ '(^|[{,])(anon|authenticated|service_role)?=')
     or has_function_privilege('authenticated', 'private.app_org_number_strip(text)', 'execute')
     or has_function_privilege('authenticated', 'private.app_org_numbered_name(integer,text,integer)', 'execute')
     or exists (select 1 from pg_class where oid in ('public.app_suborganizations'::regclass, 'public.app_library_folders'::regclass,
                  'public.app_notes'::regclass, 'public.app_note_folders'::regclass) and (not relrowsecurity or relacl::text ~ '(^|[{,])(anon)?=')) then
    raise exception 'ORG_LIST_NUMBERS_POSTCONDITION_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212150000', 'org_list_numbers', array['ORN1: app_suborganizations adds nullable integer list_no (check 1-999); private helpers app_org_number_strip(text) and app_org_numbered_name(integer,text,integer) (no execute for API roles); private.app_record_note_org_apply(uuid) recreated from 20261211030000 with the org note title prefixed by the list number; SECURITY DEFINER function app_org_numbers_apply(uuid,uuid[],jsonb) (empty search_path, authenticated execute only, owner of that workspace only, numbers live organizations of that workspace in the given order, renames only the number part of folders paired by organization_id and their sibling order, resyncs org notes through app_record_note_sync, sets org note metadata.order and an unset org_root note_sort to manual; returns counts only); no policy, table grant, trigger or RLS change; no existing row changed']);
commit;
