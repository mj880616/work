begin;
-- NTR2 기록을 노트로 2단계 DB-1(요청 #3984, 설계 docs/design/note-records-stage2.md, 앞 설계 docs/design/note-tree-records.md).
-- 사용자 결정(2026-12-10): 조직 기록 = 조직 1곳당 노트 1개(한 줄 기록은 노트 안 '날짜 줄' 블록), 사업 보고 = 보고 1건당 노트 1개,
--   자리 = 노트 폴더 '조직 기록' › 조직 노트 / '사업 보고' › 사업 영역 폴더 › 묶음 노트(회의 이름) › 회차 노트, 저절로 생기고 이름이 따라감.
--   원본은 노트 하나, 두 벌이 따로 고쳐지는 기간 없음. 지금 화면(입력·보기)과 주간보고·업무일지·한글 파일 결과는 그대로.
-- 이 파일(DB-1)이 하는 일: 옛 표 → 노트 '같은 거래 거울'.
--   조직 기록(app_suborganization_updates)·사업 보고(app_meetings)가 생기고·고쳐지고·옮겨지고·휴지통에 들어가면, 같은 거래 안에서
--   서버가 그 조직 노트의 날짜 줄 블록·그 보고 노트의 틀 칸과 결과 블록을 맞춘다. 조직·사업 영역 이름이 바뀌면 노트 제목·폴더 이름이 따라간다.
--   노트의 기록 부분(틀 칸·날짜 줄·결과 블록·제목·자리)은 서버만 바꾼다. 사람이 노트에서 그 부분을 고치면 거절한다(DB-2 전까지
--   둘이 갈라지지 않게). 사람이 날짜 줄 사이·노트 아래에 넣은 사진·글은 서버가 건드리지 않는다.
--   노트 → 옛 표(노트에서 고치면 기록 수정)는 다음 DB-2. 옛 기록 소급은 3단계(이 파일은 기존 행을 한 줄도 바꾸지 않는다 —
--   다만 조직 노트를 처음 만들 때는 그 조직의 휴지통 밖 기록을 모두 날짜 줄로 넣는다: 노트 하나가 늘 그 조직 기록 전부와 같게).
-- 바꾸는 것:
--   0) 맨 위 기록 폴더 이름은 주인이 고친 이름 → 노조 낱말(운영자 허용 nojo_words: '조직 기록'·'사업 보고') → WORK ON+ 기본('관리 대상 기록'·'활동 기록').
--   1) app_notes 칸 셋: record_kind(org·report_series·report, 비움 = 보통 노트), record_ref(조직 id·회의 id), record_props(틀 칸 jsonb).
--      모양 검사 하나, 유일 색인 둘(같은 조직·같은 회의에 노트 하나, 같은 사업 영역·같은 회의 이름에 묶음 노트 하나).
--   2) app_note_folders 칸 둘: record_role(org_root·report_root·area), record_ref(사업 영역 = 프로젝트 맨 위 id). 모양 검사·유일 색인.
--      새 칸에는 API 역할의 넣기·고치기 칸 권한을 주지 않는다(기존 칸 단위 grant 그대로 — 사람이 기록 폴더 표시를 만들 수 없음).
--   3) private 함수(모두 SECURITY DEFINER·search_path ''·실행권 없음, 트리거로만 불림)와 트리거:
--      거울: 조직 기록 표(문장 단위, 바뀐 조직마다 한 번)·조직 표(이름·휴지통)·사업 보고 표(행 단위)·프로젝트 표(이름·상위).
--      지킴이: 노트(기록 부분은 서버만)·노트 폴더(기록 폴더 이름·자리·지우기는 서버만, 색·순서는 사람도).
--      거울이 실패해도 기록 저장은 막지 않는다: 그 조직·보고를 public.app_record_note_pending(정책·권한 없음)에 적고(건수만 봄) 다음 저장·3단계 소급이 다시 맞춘다.
--   함수는 행의 workspace_id로만 움직이고 같은 작업공간 행만 읽고 쓴다(클라이언트가 보낸 값을 믿지 않음). 조직 기록을 읽을 때는
--   휴지통 행(deleted_at)을 직접 거른다(DEFINER라 숨김 정책을 건너뛰므로). 읽은 내용은 그 사람 노트에만 쓰고 누구에게도 돌려주지 않는다.
-- 기존 정책·표 권한·RLS·다른 트리거·함수는 그대로. anon·PUBLIC 권한 없음. 화면 변경 없음.
-- 선행: 20261209170000_note_subnote_depth3(노트 세 단계·휴지통 함께) 적용 뒤.
--   편집기가 날짜 줄 블록(record_line·record_detail·record_body)을 지우지 않고 읽기 전용으로 보이는 화면 PR(NTR2 화면 뒤쪽)이
--   main에 배포된 뒤 적용한다(그 전에 적용하면 기록 노트를 편집기에서 저장할 때 지킴이가 거절한다 — 기록 화면·주간보고는 영향 없음).
-- 짝: docs/20261210100000_record_notes_mirror.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table public.app_notes, public.app_note_folders, public.app_suborganization_updates, public.app_suborganizations,
  public.app_meetings, public.app_spaces in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210100000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261209170000' and name = 'note_subnote_depth3') <> 1
     or to_regclass('public.app_notes') is null or to_regclass('public.app_note_folders') is null
     or to_regclass('public.app_suborganization_updates') is null or to_regclass('public.app_suborganizations') is null
     or to_regclass('public.app_meetings') is null or to_regclass('public.app_spaces') is null
     -- 폴더 이름 낱말: 주인 프로필의 고친 이름 칸·주인 연결·운영자 허용 표.
     or (select count(*) from pg_attribute where not attisdropped and ((attrelid = to_regclass('public.app_profiles') and attname = 'custom_words' and atttypid = 'jsonb'::regtype)
           or (attrelid = to_regclass('public.app_profiles') and attname = 'user_id' and atttypid = 'uuid'::regtype)
           or (attrelid = to_regclass('public.app_workspace_members') and attname in ('workspace_id', 'user_id') and atttypid = 'uuid'::regtype)
           or (attrelid = to_regclass('public.app_workspace_members') and attname = 'role' and atttypid = 'text'::regtype)
           or (attrelid = to_regclass('public.app_operator_features') and attname = 'workspace_id' and atttypid = 'uuid'::regtype)
           or (attrelid = to_regclass('public.app_operator_features') and attname = 'feature' and atttypid = 'text'::regtype))) <> 7
     -- 새 칸·함수·표·트리거가 아직 없어야 한다.
     or exists (select 1 from pg_attribute where attrelid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'))
         and not attisdropped and attname in ('record_kind', 'record_ref', 'record_props', 'record_role'))
     or to_regclass('public.app_record_note_pending') is not null or to_regclass('public.app_record_note_sync_marks') is not null
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname like 'app\_record\_note\_%')
     or exists (select 1 from pg_trigger where tgname like 'app\_record\_note\_%')
     -- 쓰는 칸과 그 모양.
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_notes') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_note_id') and atttypid = 'uuid'::regtype)
           or (attname in ('kind', 'title', 'raw_text') and atttypid = 'text'::regtype)
           or (attname in ('doc', 'metadata') and atttypid = 'jsonb'::regtype)
           or (attname in ('deleted_at', 'updated_at', 'occurred_at') and atttypid = 'timestamptz'::regtype))) <> 11
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_note_folders') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_id') and atttypid = 'uuid'::regtype)
           or (attname = 'name' and atttypid = 'text'::regtype) or (attname = 'sort_order' and atttypid = 'integer'::regtype))) <> 5
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_suborganization_updates') and not attisdropped
         and ((attname in ('id', 'organization_id') and atttypid = 'uuid'::regtype)
           or (attname in ('raw_text', 'detail_text') and atttypid = 'text'::regtype)
           or (attname = 'doc' and atttypid = 'jsonb'::regtype)
           or (attname in ('occurred_at', 'deleted_at') and atttypid = 'timestamptz'::regtype))) <> 7
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_suborganizations') and not attisdropped
         and ((attname in ('id', 'workspace_id') and atttypid = 'uuid'::regtype) or (attname = 'name' and atttypid = 'text'::regtype)
           or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 4
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_meetings') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'project_id', 'business_area_id') and atttypid = 'uuid'::regtype)
           or (attname in ('title', 'series_name', 'location', 'transcript_text', 'notes', 'next_plan') and atttypid = 'text'::regtype)
           or (attname in ('transcript_doc', 'notes_doc') and atttypid = 'jsonb'::regtype)
           or (attname = 'business_area_none' and atttypid = 'boolean'::regtype)
           or (attname in ('meeting_at', 'deleted_at') and atttypid = 'timestamptz'::regtype)
           or attname = 'round_no')) <> 16
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_spaces') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_id') and atttypid = 'uuid'::regtype) or (attname = 'name' and atttypid = 'text'::regtype))) <> 4
     -- 노트 입력 길목(세 단계)·휴지통 함께 트리거가 켜져 있어야 한다(묶음 › 회차 두 단을 그 길목이 다시 지킨다).
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_notes')
         and tgname in ('app_notes_parent_guard', 'app_notes_trash_cascade', 'app_notes_a_trash_before_delete') and tgenabled = 'O') <> 3
     -- 다섯 표 모두 RLS 켜짐, anon 표 권한 없음.
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'),
         to_regclass('public.app_suborganization_updates'), to_regclass('public.app_suborganizations'), to_regclass('public.app_meetings'))) <> 5
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_note_folders', 'select,insert,update,delete')
     -- 노트 폴더의 넣기·고치기는 칸 단위 권한뿐이어야 한다(새 칸에 권한이 저절로 붙지 않는 전제).
     or has_table_privilege('authenticated', 'public.app_note_folders', 'insert')
     or has_table_privilege('authenticated', 'public.app_note_folders', 'update')
     -- 이 작업을 하는 역할이 표 주인 또는 RLS를 건너뛰는 역할이어야 한다.
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_notes')) <> 1 then
    raise exception 'RECORD_NOTES_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 노트 칸.
alter table public.app_notes
  add column record_kind text,
  add column record_ref uuid,
  add column record_props jsonb,
  add constraint app_notes_record_shape_check check (
    (record_kind is null and record_ref is null and record_props is null)
    or (kind = 'note' and record_kind in ('org', 'report') and record_ref is not null
        and jsonb_typeof(record_props) = 'object' and octet_length(record_props::text) <= 16384)
    or (kind = 'note' and record_kind = 'report_series' and record_ref is null
        and jsonb_typeof(record_props) = 'object' and octet_length(record_props::text) <= 16384));
create unique index app_notes_record_ref_unique on public.app_notes (workspace_id, record_kind, record_ref)
  where record_kind in ('org', 'report');
create unique index app_notes_record_series_unique
  on public.app_notes (workspace_id, (coalesce(record_props ->> 'area_root_id', '')), (record_props ->> 'series'))
  where record_kind = 'report_series' and deleted_at is null;

-- 2) 노트 폴더 칸.
alter table public.app_note_folders
  add column record_role text,
  add column record_ref uuid,
  add constraint app_note_folders_record_shape_check check (
    (record_role is null and record_ref is null)
    or (record_role in ('org_root', 'report_root') and record_ref is null)
    or (record_role = 'area' and record_ref is not null));
create unique index app_note_folders_record_root_unique on public.app_note_folders (workspace_id, record_role)
  where record_role in ('org_root', 'report_root');
create unique index app_note_folders_record_area_unique on public.app_note_folders (workspace_id, record_ref)
  where record_role = 'area';

-- 3) 표 둘(RLS 켜짐·정책 없음·API 역할 권한 없음 — 서버 함수만 읽고 씀).
--   다시 맞출 일(거울이 실패한 조직·보고): 행 값은 작업공간·종류·id·오류 코드뿐(기록 내용 없음).
create table public.app_record_note_pending (
  kind text not null check (kind in ('org', 'report')),
  ref uuid not null,
  workspace_id uuid,
  code text not null,
  at timestamptz not null default now(),
  primary key (kind, ref)
);
alter table public.app_record_note_pending enable row level security;
revoke all on table public.app_record_note_pending from public, anon, authenticated, service_role;
--   서버 거울 표시: 거울이 도는 동안만 그 거래 번호 한 줄이 있다(지킴이가 서버 쓰기를 알아봄). 사람은 쓸 수 없어 흉내 낼 수 없다.
create table public.app_record_note_sync_marks (
  tx bigint primary key
);
alter table public.app_record_note_sync_marks enable row level security;
revoke all on table public.app_record_note_sync_marks from public, anon, authenticated, service_role;

-- 4) 함수.
-- 서버 거울 중인지(이 거래 번호의 표시 줄이 있는지).
create function private.app_record_note_syncing()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.app_record_note_sync_marks k where k.tx = pg_catalog.txid_current()) $$;

-- 폴더 이름 모양(1~40자, 앞뒤 빈칸·제어 문자 없음, 비면 대신 이름).
create function private.app_record_note_name(p text, p_fallback text, p_max integer)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(nullif(pg_catalog.btrim(pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p, ''), '[[:cntrl:]]+', ' ', 'g')), p_max)), ''), p_fallback)
$$;

-- 글 → 줄 노드(text·hard_break). 빈 글이면 빈 배열.
create function private.app_record_note_inline(p text)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(x.node order by x.i, x.j), '[]'::jsonb)
  from (
    select l.i, 1 as j, pg_catalog.jsonb_build_object('type', 'hard_break') as node
      from pg_catalog.regexp_split_to_table(pg_catalog.regexp_replace(coalesce(p, ''), E'\r\n?', E'\n', 'g'), E'\n') with ordinality l(t, i)
     where l.i > 1
    union all
    select l.i, 2, pg_catalog.jsonb_build_object('type', 'text', 'text', pg_catalog.regexp_replace(l.t, '[\x01-\x08\x0b-\x1f\x7f]', '', 'g'))
      from pg_catalog.regexp_split_to_table(pg_catalog.regexp_replace(coalesce(p, ''), E'\r\n?', E'\n', 'g'), E'\n') with ordinality l(t, i)
     where pg_catalog.regexp_replace(l.t, '[\x01-\x08\x0b-\x1f\x7f]', '', 'g') <> ''
  ) x
  where coalesce(p, '') <> ''
$$;

-- 글 → 문단 노드 배열(줄마다 문단 하나, 빈 줄은 빈 문단).
create function private.app_record_note_paragraphs(p text)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(
      case when l.t = '' then pg_catalog.jsonb_build_object('type', 'paragraph', 'attrs', pg_catalog.jsonb_build_object('style', 'body2'))
      else pg_catalog.jsonb_build_object('type', 'paragraph', 'attrs', pg_catalog.jsonb_build_object('style', 'body2'),
             'content', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'text', 'text', l.t))) end
      order by l.i), '[]'::jsonb)
  from pg_catalog.regexp_split_to_table(
         pg_catalog.regexp_replace(pg_catalog.regexp_replace(coalesce(p, ''), E'\r\n?', E'\n', 'g'), '[\x01-\x08\x0b-\x1f\x7f]', '', 'g'), E'\n')
       with ordinality l(t, i)
  where pg_catalog.btrim(coalesce(p, '')) <> ''
$$;

-- 서식 문서(ed1) 또는 글 → 블록 노드 배열.
create function private.app_record_note_blocks(p_doc jsonb, p_text text)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select case when pg_catalog.jsonb_typeof(p_doc -> 'doc' -> 'content') = 'array'
                   and pg_catalog.jsonb_array_length(p_doc -> 'doc' -> 'content') > 0
                   and pg_catalog.btrim(coalesce(p_text, '')) <> ''
              then p_doc -> 'doc' -> 'content'
              else private.app_record_note_paragraphs(p_text) end
$$;

-- 문서 → 글(노트 raw_text = 찾기·미리보기용 사본). 블록마다 한 줄(결과·상세 블록은 안의 블록마다), 10만 자까지(노트 글 길이 검사).
create function private.app_record_note_text(p_content jsonb)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select pg_catalog.left(coalesce(pg_catalog.string_agg(b.t, E'\n' order by b.i, b.j), ''), 100000)
  from (
    select e.i, c.j,
           (select coalesce(pg_catalog.string_agg(case when x ->> 'type' = 'hard_break' then E'\n' else x ->> 'text' end, ''), '')
              from pg_catalog.jsonb_path_query(c.node,
                     'strict $.** ? (@.type() == "object" && (@.type == "hard_break" || @.text.type() == "string"))') x) as t
      from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(p_content) = 'array' then p_content else '[]'::jsonb end)
           with ordinality e(node, i)
      cross join lateral pg_catalog.jsonb_array_elements(
           case when e.node ->> 'type' in ('record_body', 'record_detail') and pg_catalog.jsonb_typeof(e.node -> 'content') = 'array'
                then e.node -> 'content' else pg_catalog.jsonb_build_array(e.node) end) with ordinality c(node, j)
  ) b
$$;

-- 기록 폴더 맨 위 둘의 이름: 그 작업공간 주인이 고친 이름(app_profiles.custom_words의 org_one·report 칸) → 노조 낱말 묶음
-- (운영자 허용 표 nojo_words, 사용자 결정 '조직 기록'·'사업 보고') → WORK ON+ 기본 낱말('관리 대상 기록'·'활동 기록', app/brand/girok-words.mjs).
-- 이름을 고치면 다음 기록 저장 때 폴더 이름이 따라간다.
create function private.app_record_note_words(p_ws uuid, p_role text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with cw as (
    select p.custom_words as w from public.app_profiles p
      join public.app_workspace_members m on m.user_id = p.user_id and m.workspace_id = p_ws and m.role = 'owner'
     where pg_catalog.jsonb_typeof(p.custom_words) = 'object'
     limit 1
  ), nojo as (
    select exists (select 1 from public.app_operator_features f where f.workspace_id = p_ws and f.feature = 'nojo_words') as is_on
  )
  select coalesce(
    (select case p_role when 'org_root' then nullif(pg_catalog.btrim(cw.w ->> 'org_one'), '') || ' 기록'
                        when 'report_root' then nullif(pg_catalog.btrim(cw.w ->> 'report'), '') end from cw),
    (select case when nojo.is_on then (case p_role when 'org_root' then '조직 기록' else '사업 보고' end)
                 else (case p_role when 'org_root' then '관리 대상 기록' else '활동 기록' end) end from nojo))
$$;

-- 기록 폴더 하나(없으면 만들고, 이름·위치가 다르면 맞춤). 반환 = 폴더 id.
create function private.app_record_note_folder(p_ws uuid, p_role text, p_ref uuid, p_name text, p_parent uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text := private.app_record_note_name(p_name, case p_role when 'org_root' then '조직 기록' when 'report_root' then '사업 보고' else '사업 영역' end, 40);
  f record;
begin
  select n.id, n.name, n.parent_id into f from public.app_note_folders n
   where n.workspace_id = p_ws and n.record_role = p_role and (p_role <> 'area' or n.record_ref = p_ref);
  if found then
    if f.name is distinct from v_name or f.parent_id is distinct from p_parent then
      update public.app_note_folders set name = v_name, parent_id = p_parent where id = f.id;
    end if;
    return f.id;
  end if;
  insert into public.app_note_folders (workspace_id, parent_id, name, sort_order, record_role, record_ref)
  values (p_ws, p_parent, v_name,
          coalesce((select pg_catalog.min(o.sort_order) - 1 from public.app_note_folders o
                     where o.workspace_id = p_ws and o.parent_id is not distinct from p_parent), 0),
          p_role, case when p_role = 'area' then p_ref end)
  returning id into v_id;
  return v_id;
end
$$;

-- 조직 노트 하나를 그 조직의 휴지통 밖 기록 전부와 같게 맞춘다.
-- 본문 = [맨 위 사람 글] + 기록마다 [날짜 줄(record_line) + 상세(record_detail, 있으면) + 그 아래 사람 글], 날짜 최신이 위.
-- 사람 글은 같은 기록 id의 자리를 따라가고, 기록이 휴지통에 들어가 줄이 빠지면 그 아래 사람 글은 바로 위 기록(없으면 맨 위)에 붙는다.
create function private.app_record_note_org_apply(p_org uuid)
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

-- 보고 노트 하나를 그 사업 보고와 같게 맞춘다. 본문 맨 위 결과 블록(record_body) 하나는 서버가, 그 아래는 사람 글.
create function private.app_record_note_report_apply(p_meeting uuid)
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

-- 한 조직·한 보고 맞추기(서버 쓰기 표시를 켜고, 실패하면 다시 맞출 일 표에 적고 기록 저장은 그대로 둔다).
create function private.app_record_note_sync(p_kind text, p_ref uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mine boolean;
  v_ws uuid;
begin
  if p_ref is null then
    return;
  end if;
  insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
  v_mine := found;
  begin
    if p_kind = 'org' then
      perform private.app_record_note_org_apply(p_ref);
    else
      perform private.app_record_note_report_apply(p_ref);
    end if;
    delete from public.app_record_note_pending where kind = p_kind and ref = p_ref;
  exception when others then
    if p_kind = 'org' then
      select s.workspace_id into v_ws from public.app_suborganizations s where s.id = p_ref;
    else
      select x.workspace_id into v_ws from public.app_meetings x where x.id = p_ref;
    end if;
    delete from public.app_record_note_pending where kind = p_kind and ref = p_ref;
    insert into public.app_record_note_pending (kind, ref, workspace_id, code) values (p_kind, p_ref, v_ws, sqlstate);
  end;
  if v_mine then
    delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
  end if;
end
$$;

-- 조직 기록 표: 문장 하나가 바꾼 조직마다 한 번 맞춘다(여러 줄 지우기·옮기기도 조직당 한 번).
create function private.app_record_note_on_updates()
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
    for v_org in select distinct n.organization_id from new_rows n where n.organization_id is not null loop
      perform private.app_record_note_sync('org', v_org);
    end loop;
  elsif tg_op = 'UPDATE' then
    for v_org in select z.org from (select n.organization_id as org from new_rows n union select o.organization_id from old_rows o) z
                  where z.org is not null loop
      perform private.app_record_note_sync('org', v_org);
    end loop;
  else
    for v_org in select distinct o.organization_id from old_rows o where o.organization_id is not null loop
      perform private.app_record_note_sync('org', v_org);
    end loop;
  end if;
  return null;
end
$$;

-- 조직 표: 이름이 바뀌거나 휴지통에 들고 날 때 노트 제목·틀 칸을 맞춘다(노트가 있을 때만).
create function private.app_record_note_on_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.app_notes n where n.workspace_id = new.workspace_id and n.record_kind = 'org' and n.record_ref = new.id) then
    perform private.app_record_note_sync('org', new.id);
  end if;
  return null;
end
$$;

-- 사업 보고 표: 행마다.
create function private.app_record_note_on_meeting()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.app_record_note_sync('report', new.id);
  return null;
end
$$;

-- 프로젝트 표: 이름·상위가 바뀌면 그 아래(자기 포함) 프로젝트를 사업 영역으로 쓰는 보고를 다시 맞춘다(같은 작업공간).
create function private.app_record_note_on_space()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_mine boolean;
begin
  for v_id in
    with recursive sub(id, d) as (
      select new.id, 0
      union all
      select c.id, sub.d + 1 from public.app_spaces c join sub on c.parent_id = sub.id
       where c.workspace_id = new.workspace_id and sub.d < 10
    )
    select x.id from public.app_meetings x
     where x.workspace_id = new.workspace_id and not x.business_area_none
       and coalesce(x.business_area_id, x.project_id) in (select sub.id from sub)
       and (x.deleted_at is null or exists (select 1 from public.app_notes n where n.workspace_id = x.workspace_id and n.record_kind = 'report' and n.record_ref = x.id))
  loop
    perform private.app_record_note_sync('report', v_id);
  end loop;
  -- 보고가 하나도 없는 영역 폴더도 이름은 따라간다.
  if new.parent_id is null and old.name is distinct from new.name then
    insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;
    v_mine := found;
    update public.app_note_folders set name = private.app_record_note_name(new.name, '사업 영역', 40)
     where workspace_id = new.workspace_id and record_role = 'area' and record_ref = new.id
       and name is distinct from private.app_record_note_name(new.name, '사업 영역', 40);
    if v_mine then
      delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();
    end if;
  end if;
  return null;
end
$$;

-- 노트 지킴이: 기록 노트의 기록 부분(종류·연결·틀 칸·제목·자리·휴지통·날짜 줄·결과 블록)은 서버 거울만 바꾼다.
-- 사람이 넣은 글·사진(기록 블록 밖), 고정 등 다른 metadata 키, 태그는 그대로 고칠 수 있다.
create function private.app_record_note_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if private.app_record_note_syncing() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.record_kind is not null or new.record_ref is not null or new.record_props is not null then
      raise exception 'RECORD_NOTE_SERVER_ONLY: record notes are made by the server' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.record_kind is null and new.record_kind is null and new.record_ref is null and new.record_props is null then
    return new;
  end if;
  v_old := pg_catalog.jsonb_path_query_array(coalesce(old.doc, '{}'::jsonb),
             'lax $.doc.content[*] ? (@.type == "record_line" || @.type == "record_detail" || @.type == "record_body")');
  v_new := pg_catalog.jsonb_path_query_array(coalesce(new.doc, '{}'::jsonb),
             'lax $.doc.content[*] ? (@.type == "record_line" || @.type == "record_detail" || @.type == "record_body")');
  if new.record_kind is distinct from old.record_kind or new.record_ref is distinct from old.record_ref
     or new.record_props is distinct from old.record_props or new.kind is distinct from old.kind
     or new.workspace_id is distinct from old.workspace_id or new.parent_note_id is distinct from old.parent_note_id
     or (new.metadata ->> 'folder_id') is distinct from (old.metadata ->> 'folder_id')
     or (old.record_kind <> 'report_series' and new.title is distinct from old.title)
     or v_new is distinct from v_old then
    raise exception 'RECORD_NOTE_SERVER_PART: the record part of this note follows its record' using errcode = '42501';
  end if;
  -- 휴지통: 조직·보고 노트는 기록을 따라간다. 묶음 노트는 휴지통 밖 회차가 없을 때만 사람이 넣을 수 있다.
  if new.deleted_at is distinct from old.deleted_at and (
       old.record_kind in ('org', 'report')
       or (new.deleted_at is not null and exists (select 1 from public.app_notes c where c.parent_note_id = old.id
             and c.workspace_id = old.workspace_id and c.record_kind = 'report' and c.deleted_at is null))) then
    raise exception 'RECORD_NOTE_SERVER_PART: the record part of this note follows its record' using errcode = '42501';
  end if;
  return new;
end
$$;

-- 노트 폴더 지킴이: 기록 폴더의 이름·위치·표시와 지우기는 서버 거울만. 색·순서는 사람도 바꾼다.
create function private.app_record_note_folder_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.app_record_note_syncing() or old.record_role is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' or new.name is distinct from old.name or new.parent_id is distinct from old.parent_id
     or new.record_role is distinct from old.record_role or new.record_ref is distinct from old.record_ref
     or new.workspace_id is distinct from old.workspace_id then
    raise exception 'RECORD_FOLDER_SERVER_PART: record folders follow their records' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function private.app_record_note_syncing(), private.app_record_note_name(text, text, integer), private.app_record_note_words(uuid, text),
  private.app_record_note_inline(text), private.app_record_note_paragraphs(text), private.app_record_note_blocks(jsonb, text),
  private.app_record_note_text(jsonb), private.app_record_note_folder(uuid, text, uuid, text, uuid),
  private.app_record_note_org_apply(uuid), private.app_record_note_report_apply(uuid), private.app_record_note_sync(text, uuid),
  private.app_record_note_on_updates(), private.app_record_note_on_org(), private.app_record_note_on_meeting(),
  private.app_record_note_on_space(), private.app_record_note_guard(), private.app_record_note_folder_guard()
  from public, anon, authenticated, service_role;

-- 5) 트리거.
create trigger app_record_note_updates_ins after insert on public.app_suborganization_updates
  referencing new table as new_rows for each statement execute function private.app_record_note_on_updates();
create trigger app_record_note_updates_upd after update on public.app_suborganization_updates
  referencing old table as old_rows new table as new_rows for each statement execute function private.app_record_note_on_updates();
create trigger app_record_note_updates_del after delete on public.app_suborganization_updates
  referencing old table as old_rows for each statement execute function private.app_record_note_on_updates();
create trigger app_record_note_org after update of name, deleted_at on public.app_suborganizations
  for each row when (old.name is distinct from new.name or old.deleted_at is distinct from new.deleted_at)
  execute function private.app_record_note_on_org();
create trigger app_record_note_meeting after insert or update of title, series_name, meeting_at, round_no, location, project_id,
  business_area_id, business_area_none, transcript_text, transcript_doc, notes, notes_doc, next_plan, deleted_at
  on public.app_meetings for each row execute function private.app_record_note_on_meeting();
create trigger app_record_note_space after update of name, parent_id on public.app_spaces
  for each row when (old.name is distinct from new.name or old.parent_id is distinct from new.parent_id)
  execute function private.app_record_note_on_space();
create trigger app_record_note_guard before insert or update on public.app_notes
  for each row execute function private.app_record_note_guard();
create trigger app_record_note_folder_guard before update or delete on public.app_note_folders
  for each row execute function private.app_record_note_folder_guard();

-- 사후 확인: 새 함수 17개 모두 DEFINER·search_path 고정·실행권 없음, 트리거 여덟 개 켜짐, 다시 맞출 일 표 권한 없음,
-- 노트·노트 폴더 정책·RLS·anon 권한 그대로, 새 칸에 칸 단위 넣기·고치기 권한 없음, 기존 노트·폴더의 새 칸은 모두 비어 있음. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname like 'app\_record\_note\_%'
         and p.prosecdef and p.proconfig = array['search_path=""']
         and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) <> 17
     or (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname like 'app\_record\_note\_%') <> 17
     or (select count(*) from pg_trigger where tgname like 'app\_record\_note\_%' and tgenabled = 'O') <> 8
     or has_table_privilege('authenticated', 'public.app_record_note_pending', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_record_note_pending', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_record_note_pending', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_record_note_sync_marks', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_record_note_sync_marks', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_record_note_sync_marks', 'select,insert,update,delete')
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_record_note_pending'), to_regclass('public.app_record_note_sync_marks'))) <> 2
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_record_note_pending'), to_regclass('public.app_record_note_sync_marks')))
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_note_folders', 'select,insert,update,delete')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'record_role', 'insert,update')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'record_ref', 'insert,update')
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_note_folders'))) <> 2
     or exists (select 1 from public.app_notes where record_kind is not null or record_ref is not null or record_props is not null)
     or exists (select 1 from public.app_note_folders where record_role is not null or record_ref is not null) then
    raise exception 'RECORD_NOTES_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261210100000', 'record_notes_mirror', array['NTR2 DB-1: org records and business reports mirrored into record notes (org note date lines, report note fields and result block) in the same transaction; record parts of notes and record folders are server-only']);
commit;
