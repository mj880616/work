begin;
-- NTR5(요청: ① '사업 보고' 바로 아래로 잘못 들어간 보고 묶음, ② 같은 회의 이름의 회차 노트가 모두 같은 제목이라 구분이 안 됨).
-- 원인(저장소 확인): DB-1 거울(private.app_record_note_report_apply)은 보고의 사업 영역 = '사업 영역 없음'이 아니면 고른 꼬리표(business_area_id),
--   없으면 연결 프로젝트(project_id)의 맨 위 프로젝트다. 둘 다 비어 있으면 '사업 보고' 바로 아래에 놓인다 — 꼬리표를 달지 않고 저장한 보고가 많다
--   (화면의 'BIZ-사업영역기억'은 화면을 열 때 같은 회의 이름의 '새 보고'에만 붙이고, Claude 연결 쓰기·녹음·옛 보고에는 붙지 않는다).
--   회차 노트 제목은 보고 제목(title) 그대로라, 같은 회의 이름 보고는 묶음 노트 아래 같은 제목으로 여러 개가 된다.
-- 이 파일이 하는 일(사용자 결정 2026-12-10: 빈 채로 저장 허용 + 제목을 보고 비슷한 기존 보고의 사업 영역을 자동으로 채움, 틀리면 사람이 고침):
--   1) 사업 영역 자동 채우기(서버 한 곳, 정해진 규칙 — AI 아님): 사업 보고 표(app_meetings) BEFORE 트리거 하나가 앱·Claude 연결 쓰기·녹음 등
--      모든 저장 길을 맡는다. 새 보고(또는 이름을 고친 보고)가 꼬리표·연결 프로젝트 둘 다 비고 '사업 영역 없음'도 아니면, 같은 작업공간의
--      휴지통 밖 보고 중 ⑴ 같은 회의 이름(series_name) ⑵ 없으면 같은 제목 ⑶ 없으면 제목 앞부분(첫 숫자 앞 — 조직·회의 이름)이 같은 것의
--      가장 최근 보고(회의 일시 최신)를 본다. 그 보고가 사업 영역을 가졌으면 그 맨 위 프로젝트(휴지통 밖)를 business_area_id에 채우고,
--      '사업 영역 없음'이면 채우지 않는다. 못 찾으면 비워 둔다(지금처럼 '사업 보고' 바로 아래). 사람이 고른 값·'사업 영역 없음'·한 줄 업데이트는
--      건드리지 않고, 고친 보고는 고치기 전에도 비어 있었을 때만(사람이 꼬리표를 뺀 보고는 다시 채우지 않음). 낱말 비교는 띄어쓰기 빼고 소문자.
--      ⑴~⑶으로 못 정하면 ⑷ 이름으로: 제목·회의 이름 안에 같은 작업공간 프로젝트(사업 영역·그 아래 프로젝트) 이름 또는 그 사업 영역에 연결된
--      담당조직 이름이 있으면 그 사업 영역(여러 개면 가장 긴 이름, 가장 긴 이름끼리 갈리면 비움). (사용자 추가 요청 2026-12-10 22:39 ①)
--      채운 보고는 기록 표(app_report_area_fills: 보고 id·사업 영역 id·언제·어느 길, RLS 켜짐·정책·API 권한 없음)에 남긴다 — 되돌리기와 나중의 '자동' 표시용.
--   1-2) 차수 채우기(사용자 추가 요청 ②, 사업 보고 기록 값 변경 허용): 같은 회의 이름 묶음에서 모순 없이 정해지는 빈 차수만 채운다(묶음 전체가 비면
--      날짜 오래된 순 1차부터, 새 보고는 마지막 + 1). 사람이 넣은 차수는 그대로. 채운 차수는 app_report_round_fills에 남긴다.
--   2) 보고 노트 제목(사용자 추가 요청 ③): 회차·혼자인 보고 노트 모두 'YYMMDD_제N차_이름'(서울 날짜 6자리, 차수 없으면 'YYMMDD_이름', 이름 = 회의 이름,
--      없으면 보고 제목). 묶음 노트 제목은 회의 이름 그대로, 보고 기록의 제목 칸은 그대로.
--      노트 찾기(화면·서버 모두 제목 + raw_text)에서 회의 이름으로도 찾게, 회의 이름이 있는 보고 노트의 raw_text 첫 줄에 회의 이름(제목이 다르면 다음 줄에 제목)을 둔다.
--      거울 함수와 노트 저장 함수(public.app_record_note_save, 같은 서명·권한)가 같은 도움 함수 하나로 raw_text를 만든다.
--   3) 소급(옛 보고 한 번): 승인형 workflow가 쓰기 DO 블록을 받지 않으므로 실행 표 app_report_area_fill_runs(RLS 켜짐·정책·API 권한 없음, 값은 범위와 건수뿐)에
--      한 줄을 넣으면 BEFORE INSERT 트리거가 ⑴~⑷ 규칙으로 빈 보고를 채우고(채운 보고가 다른 빈 보고의 근거가 되므로 더 채울 것이 없을 때까지, 최대 10번),
--      빈 차수를 채운 뒤, 노트가 있는 모든 보고 노트를 거울 함수로 다시 맞춰 제목·raw_text를 새 모양으로 바꾼다. 노트는 거울이 사업 영역 폴더로 옮긴다.
--      건수만 남긴다(사업 영역 채운 수·아직 빈 수·차수 채운 수·차수 아직 빈 수 등).
-- 기존 정책·표 권한·RLS 변경 없음. anon·PUBLIC 권한 없음. 바뀌는 기존 행: 빈 보고의 business_area_id(그 보고의 같은 작업공간 프로젝트로만)·빈 round_no,
-- 보고 노트 제목·raw_text·자리.
-- 다른 작업공간의 보고·프로젝트는 읽지 않는다(모든 비교가 그 보고의 workspace_id 안). 기록 내용은 남기지 않는다.
-- 안전: 다시 만드는 두 함수 원문 해시가 저장소 원문(DB-1 거울·NTR4 저장)과 다르면 멈춘다.
-- 선행: 20261210210000_record_notes_backfill 적용 뒤(옛 보고 노트가 이미 있음).
-- 짝: docs/20261210230000_report_area_round_titles.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '300s';
lock table public.app_notes, public.app_note_folders, public.app_meetings, public.app_spaces in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210230000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210210000' and name = 'record_notes_backfill') <> 1
     -- 다시 만드는 두 함수가 저장소 원문 그대로여야 한다.
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_record_note_report_apply(uuid)')
           and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '229c54b014bc98731c9bd6df4876493a') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)')
           and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = '199c3a1421cf5cce8fd541f981804537') <> 1
     or to_regprocedure('private.app_record_note_sync(text,uuid)') is null
     or to_regprocedure('private.app_record_note_text(jsonb)') is null
     or to_regprocedure('private.app_record_note_name(text,text,integer)') is null
     -- 이번에 만들 것이 아직 없어야 한다.
     or to_regclass('public.app_report_area_fills') is not null or to_regclass('public.app_report_area_fill_runs') is not null
     or to_regprocedure('private.app_report_area_key(text)') is not null or to_regprocedure('private.app_report_area_head(text)') is not null
     or to_regprocedure('private.app_report_area_root(uuid,uuid)') is not null
     or to_regprocedure('private.app_report_area_guess(uuid,uuid,text,text)') is not null
     or to_regprocedure('private.app_report_area_fill()') is not null or to_regprocedure('private.app_report_area_fill_run()') is not null
     or to_regprocedure('private.app_record_note_report_raw(text,text,jsonb)') is not null
     or to_regprocedure('private.app_report_area_by_name(uuid,text,text)') is not null
     or to_regprocedure('private.app_report_round_next()') is not null or to_regprocedure('private.app_report_round_backfill(uuid)') is not null
     or to_regclass('public.app_report_round_fills') is not null
     or exists (select 1 from pg_trigger where tgname in ('app_meetings_area_fill', 'app_meetings_round_fill', 'app_report_area_fill_run'))
     -- 거울 트리거가 켜져 있어야 한다(채운 사업 영역을 따라 노트가 옮겨짐).
     or (select count(*) from pg_trigger where tgname in ('app_record_note_meeting', 'app_record_note_guard', 'app_meetings_workspace_consistency') and tgenabled = 'O') <> 3
     -- 쓰는 칸과 그 모양.
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_meetings') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'project_id', 'business_area_id') and atttypid = 'uuid'::regtype)
           or (attname in ('title', 'series_name', 'activity_kind') and atttypid = 'text'::regtype)
           or (attname in ('meeting_at', 'deleted_at') and atttypid = 'timestamptz'::regtype)
           or (attname = 'business_area_none' and atttypid = 'boolean'::regtype)
           or (attname = 'round_no' and atttypid = 'integer'::regtype))) <> 11
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_spaces') and not attisdropped
         and ((attname in ('id', 'workspace_id', 'parent_id') and atttypid = 'uuid'::regtype)
           or (attname = 'name' and atttypid = 'text'::regtype)
           or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 5
     -- 이름으로 찾기(⑷)가 읽는 칸: 담당조직 이름·휴지통, 연결 줄(출처 회의 → 조직, 확정).
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_suborganizations') and not attisdropped
         and ((attname in ('id', 'workspace_id') and atttypid = 'uuid'::regtype)
           or (attname = 'name' and atttypid = 'text'::regtype)
           or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 4
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_record_links') and not attisdropped
         and ((attname in ('workspace_id', 'organization_id', 'source_meeting_id') and atttypid = 'uuid'::regtype)
           or (attname = 'status' and atttypid = 'text'::regtype))) <> 4
     -- 표 RLS 켜짐, anon 표 권한 없음.
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_meetings'), to_regclass('public.app_spaces'))) <> 3
     or has_table_privilege('anon', 'public.app_meetings', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     -- 이 작업을 하는 역할이 표 주인 또는 RLS를 건너뛰는 역할이어야 한다.
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_meetings')) <> 1 then
    raise exception 'REPORT_AREA_ROUND_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 자동으로 채운 보고 기록(보고 id·사업 영역 id·언제·어느 길만, 기록 내용 없음). 서버 함수만 쓴다. 보고·작업공간이 지워지면 함께.
-- 보고 id 참조는 거래 끝에 확인한다(새 보고는 BEFORE INSERT 트리거에서 아직 행이 없음).
create table public.app_report_area_fills (
  meeting_id uuid primary key references public.app_meetings(id) on delete cascade deferrable initially deferred,
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  area_id uuid not null,
  how text not null check (how in ('save', 'backfill')),
  at timestamptz not null default now()
);
alter table public.app_report_area_fills enable row level security;
revoke all on table public.app_report_area_fills from public, anon, authenticated, service_role;

-- 자동으로 채운 차수 기록(보고 id·차수·언제·어느 길만). 되돌리기 때 '자동 값 그대로인 차수만' 비우는 근거.
create table public.app_report_round_fills (
  meeting_id uuid primary key references public.app_meetings(id) on delete cascade deferrable initially deferred,
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  round_no integer not null,
  how text not null check (how in ('save', 'backfill')),
  at timestamptz not null default now()
);
alter table public.app_report_round_fills enable row level security;
revoke all on table public.app_report_round_fills from public, anon, authenticated, service_role;

-- 이름 열쇠: 띄어쓰기 빼고 소문자(화면 BIZ-사업영역기억 areaNameKey와 같은 규칙). 비면 null.
create function private.app_report_area_key(p text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select nullif(pg_catalog.lower(pg_catalog.regexp_replace(coalesce(p, ''), '[[:space:]]+', '', 'g')), '')
$$;

-- 제목 앞부분 열쇠: 첫 숫자 앞(조직·회의 이름 — 차수·날짜·번호 앞)에서 띄어쓰기·문장부호를 뺀 소문자. 2자 미만이면 null(너무 넓음).
create function private.app_report_area_head(p text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case when pg_catalog.char_length(h) >= 2 then h end
    from (select pg_catalog.lower(pg_catalog.regexp_replace(coalesce(pg_catalog.substring(coalesce(p, ''), '^[^0-9]*'), ''),
                   '[[:space:][:punct:]·ㆍ・]+', '', 'g')) as h) x
$$;

-- 프로젝트의 맨 위 프로젝트(같은 작업공간, 휴지통 밖). 못 찾으면 null. 거울과 같은 10단까지.
create function private.app_report_area_root(p_ws uuid, p_space uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_space;
  v_step integer := 0;
  s record;
begin
  if p_ws is null or p_space is null then
    return null;
  end if;
  loop
    select sp.id, sp.parent_id, sp.deleted_at into s from public.app_spaces sp where sp.id = v_id and sp.workspace_id = p_ws;
    if not found then
      return null;
    end if;
    exit when s.parent_id is null or v_step >= 10;
    v_id := s.parent_id;
    v_step := v_step + 1;
  end loop;
  if s.parent_id is not null or s.deleted_at is not null then
    return null;
  end if;
  return s.id;
end
$$;

-- 이름으로 찾기(⑷): 보고 제목·회의 이름(띄어쓰기 빼고 소문자) 안에 같은 작업공간의 휴지통 밖 프로젝트 이름(사업 영역 또는 그 아래 프로젝트),
-- 또는 그 사업 영역에 연결된 담당조직 이름(2자 이상)이 들어 있으면 그 맨 위 프로젝트. 담당조직은 휴지통 밖 사업 보고의 연결(확정 연결 줄)로
-- 이어진 사업 영역이 정확히 하나일 때만 쓴다. 걸린 이름이 여럿이면 가장 긴 이름이 이기고, 가장 긴 이름끼리 사업 영역이 갈리면 null(비워 둠).
create function private.app_report_area_by_name(p_ws uuid, p_series text, p_title text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_t text := coalesce(private.app_report_area_key(p_title), '');
  v_s text := coalesce(private.app_report_area_key(p_series), '');
  v_out uuid;
begin
  if p_ws is null or (v_t = '' and v_s = '') then
    return null;
  end if;
  with cand as (
    select private.app_report_area_root(p_ws, sp.id) as root, pg_catalog.char_length(k.k) as len
      from public.app_spaces sp
      cross join lateral (select private.app_report_area_key(sp.name) as k) k
     where sp.workspace_id = p_ws and sp.deleted_at is null and pg_catalog.char_length(coalesce(k.k, '')) >= 2
       and (pg_catalog.strpos(v_t, k.k) > 0 or pg_catalog.strpos(v_s, k.k) > 0)
    union all
    select o.root, o.len
      from (select pg_catalog.char_length(k.k) as len, pg_catalog.count(distinct r.root) as n, pg_catalog.min(r.root::text)::uuid as root
              from public.app_suborganizations so
              cross join lateral (select private.app_report_area_key(so.name) as k) k
              join public.app_record_links l on l.workspace_id = p_ws and l.organization_id = so.id and l.status = 'confirmed'
                                            and l.source_meeting_id is not null
              join public.app_meetings m on m.id = l.source_meeting_id and m.workspace_id = p_ws and m.deleted_at is null
                                        and not m.business_area_none
              cross join lateral (select private.app_report_area_root(p_ws, coalesce(m.business_area_id, m.project_id)) as root) r
             where so.workspace_id = p_ws and so.deleted_at is null and pg_catalog.char_length(coalesce(k.k, '')) >= 2
               and (pg_catalog.strpos(v_t, k.k) > 0 or pg_catalog.strpos(v_s, k.k) > 0)
               and r.root is not null
             group by so.id, k.k) o
     where o.n = 1
  ), best as (
    select c.root from cand c
     where c.root is not null and c.len = (select pg_catalog.max(c2.len) from cand c2 where c2.root is not null)
  )
  select case when pg_catalog.count(distinct b.root) = 1 then pg_catalog.min(b.root::text)::uuid end into v_out from best b;
  return v_out;
end
$$;

-- 빈 보고에 채울 사업 영역(맨 위 프로젝트) 하나, 없으면 null. 같은 작업공간·휴지통 밖·한 줄 업데이트가 아닌 다른 보고 중
-- 사업 영역 또는 '사업 영역 없음'을 정한 것만 본다. ⑴ 같은 회의 이름 ⑵ 같은 제목 ⑶ 같은 제목 앞부분 차례로, 처음 걸린 단계의
-- 가장 최근 보고(회의 일시 최신, 같으면 id)가 정한다: 사업 영역이면 그 맨 위 프로젝트(휴지통 밖이 아니면 다음 보고), '사업 영역 없음'이면 null.
-- stable: 소급 한 번(한 문장) 안에서 같은 문장이 채운 값은 보지 않는다(순서와 무관한 결과).
create function private.app_report_area_guess(p_ws uuid, p_id uuid, p_series text, p_title text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_keys text[] := array[private.app_report_area_key(p_series), private.app_report_area_key(p_title), private.app_report_area_head(p_title)];
  v_step integer;
  v_root uuid;
  c record;
begin
  if p_ws is null then
    return null;
  end if;
  for v_step in 1..3 loop
    continue when v_keys[v_step] is null;
    for c in
      select m.business_area_none as none_set, coalesce(m.business_area_id, m.project_id) as area
        from public.app_meetings m
       where m.workspace_id = p_ws and m.id is distinct from p_id and m.deleted_at is null
         and m.activity_kind is distinct from 'oneline'
         and (m.business_area_none or m.business_area_id is not null or m.project_id is not null)
         and case v_step when 1 then private.app_report_area_key(m.series_name)
                         when 2 then private.app_report_area_key(m.title)
                         else private.app_report_area_head(m.title) end = v_keys[v_step]
       order by m.meeting_at desc nulls last, m.id desc
    loop
      if c.none_set then
        return null;
      end if;
      v_root := private.app_report_area_root(p_ws, c.area);
      if v_root is not null then
        return v_root;
      end if;
    end loop;
    -- 이 단계에 걸린 보고가 있었으면(모두 휴지통 프로젝트라 못 정했어도) 다음 단계로 넘어간다.
  end loop;
  -- ⑷ 지난 보고로 못 정하면 이름으로(사용자 추가 요청 ①).
  return private.app_report_area_by_name(p_ws, p_series, p_title);
end
$$;

-- 저장 때 채우기(사업 보고 표 BEFORE 트리거 — 앱 REST·Claude 연결 쓰기·녹음 등 모든 저장 길). 새 보고, 또는 이름(제목·회의 이름)을 고친 보고가
-- 고치기 전·뒤 모두 비어 있을 때만. 사람이 고른 꼬리표·연결 프로젝트·'사업 영역 없음'·휴지통·한 줄 업데이트는 그대로.
create function private.app_report_area_fill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_area uuid;
begin
  if new.business_area_id is null and new.project_id is null and not coalesce(new.business_area_none, false)
     and new.id is not null and new.deleted_at is null and new.activity_kind is distinct from 'oneline'
     and (tg_op = 'INSERT' or (old.business_area_id is null and old.project_id is null and not coalesce(old.business_area_none, false))) then
    v_area := private.app_report_area_guess(new.workspace_id, new.id, new.series_name, new.title);
    if v_area is not null then
      new.business_area_id := v_area;
      delete from public.app_report_area_fills where meeting_id = new.id;
      insert into public.app_report_area_fills (meeting_id, workspace_id, area_id, how) values (new.id, new.workspace_id, v_area, 'save');
    end if;
  end if;
  return new;
end
$$;

-- 저장 때 차수 채우기(사용자 추가 요청 ②, 사업 보고 표 BEFORE 트리거): 차수를 비운 새 보고(또는 회의 이름을 고친 보고)가 이미 차수가 있는 묶음
-- (같은 작업공간·같은 회의 이름 열쇠·휴지통 밖·한 줄 업데이트 아님)에 들어오고, 회의 일시가 그 묶음 어느 보고보다 늦거나 같으면 마지막 차수 + 1.
-- 사람이 넣은 차수는 그대로. 더 이른 날짜로 끼어드는 보고는 비워 둔다(모순 없이 정할 수 없음).
create function private.app_report_round_next()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := private.app_report_area_key(new.series_name);
  v_max integer;
  v_last timestamptz;
begin
  if new.round_no is null and v_key is not null and new.id is not null and new.meeting_at is not null
     and new.deleted_at is null and new.activity_kind is distinct from 'oneline'
     and (tg_op = 'INSERT' or (old.round_no is null and private.app_report_area_key(old.series_name) is distinct from v_key)) then
    select pg_catalog.max(m.round_no), pg_catalog.max(m.meeting_at) into v_max, v_last
      from public.app_meetings m
     where m.workspace_id = new.workspace_id and m.id is distinct from new.id and m.deleted_at is null
       and m.activity_kind is distinct from 'oneline' and private.app_report_area_key(m.series_name) = v_key;
    if v_max is not null and v_max < 9999 and new.meeting_at >= v_last then
      new.round_no := v_max + 1;
      delete from public.app_report_round_fills where meeting_id = new.id;
      insert into public.app_report_round_fills (meeting_id, workspace_id, round_no, how) values (new.id, new.workspace_id, new.round_no, 'save');
    end if;
  end if;
  return new;
end
$$;

-- 옛 보고 차수 채우기(소급, 실행 표 트리거로만 불림). 묶음 = 같은 작업공간·같은 회의 이름 열쇠·휴지통 밖·한 줄 업데이트 아님, 보고 2개 이상.
-- 회의 일시(같으면 id) 오래된 순으로 줄 세운다. 회의 일시가 빈 보고가 있으면 그 묶음은 건드리지 않는다.
--   묶음 전체가 비면 1차부터 차례로. 일부만 있으면: 있는 차수가 날짜순으로 늘지 않으면(모순) 건드리지 않고, 있는 차수 사이의 빈 보고는
--   빈 자리 수와 차수 차이가 꼭 맞을 때만, 첫 차수 앞 빈 보고는 첫 차수가 꼭 그 자리일 때만, 마지막 차수 뒤 빈 보고는 마지막 + 1부터 채운다.
-- 채운 수를 돌려준다(사람이 넣은 차수는 그대로).
create function private.app_report_round_backfill(p_ws uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  g record;
  v_ids uuid[];
  v_rounds integer[];
  v_set integer[];
  v_n integer;
  v_prev_i integer;
  v_prev_r integer;
  v_i integer;
  v_j integer;
  v_ok boolean;
  v_done integer := 0;
  v_cnt integer;
begin
  for g in
    select m.workspace_id, private.app_report_area_key(m.series_name) as k
      from public.app_meetings m
     where (p_ws is null or m.workspace_id = p_ws) and m.deleted_at is null and m.activity_kind is distinct from 'oneline'
       and private.app_report_area_key(m.series_name) is not null
     group by 1, 2
    having pg_catalog.count(*) >= 2 and pg_catalog.count(*) filter (where m.round_no is null) > 0
       and pg_catalog.count(*) filter (where m.meeting_at is null) = 0
     order by 1, 2
  loop
    select pg_catalog.array_agg(m.id order by m.meeting_at, m.id), pg_catalog.array_agg(m.round_no order by m.meeting_at, m.id)
      into v_ids, v_rounds
      from public.app_meetings m
     where m.workspace_id = g.workspace_id and m.deleted_at is null and m.activity_kind is distinct from 'oneline'
       and private.app_report_area_key(m.series_name) = g.k;
    v_n := pg_catalog.cardinality(v_ids);
    v_set := array_fill(null::integer, array[v_n]);
    -- 있는 차수가 날짜순으로 꼭 늘어나는지(같은 차수 둘·거꾸로면 모순).
    v_ok := true;
    v_prev_r := null;
    for v_i in 1..v_n loop
      if v_rounds[v_i] is not null then
        if v_prev_r is not null and v_rounds[v_i] <= v_prev_r then
          v_ok := false;
        end if;
        v_prev_r := v_rounds[v_i];
      end if;
    end loop;
    continue when not v_ok;
    v_prev_i := 0;
    v_prev_r := 0;
    for v_i in 1..v_n + 1 loop
      if v_i = v_n + 1 or v_rounds[v_i] is not null then
        -- v_prev_i+1 .. v_i-1 이 빈 자리. 뒤가 끝(v_i = v_n+1)이면 마지막 + 1부터, 아니면 차수 차이가 빈 자리 수와 꼭 맞을 때만.
        if v_i - v_prev_i - 1 > 0 and (v_i = v_n + 1 or v_rounds[v_i] - v_prev_r - 1 = v_i - v_prev_i - 1)
           and v_prev_r + (v_i - v_prev_i - 1) <= 9999 then
          for v_j in v_prev_i + 1 .. v_i - 1 loop
            v_set[v_j] := v_prev_r + (v_j - v_prev_i);
          end loop;
        end if;
        if v_i <= v_n then
          v_prev_i := v_i;
          v_prev_r := v_rounds[v_i];
        end if;
      end if;
    end loop;
    delete from public.app_report_round_fills f
     where f.meeting_id in (select x.id from rows from (pg_catalog.unnest(v_ids), pg_catalog.unnest(v_set)) x(id, r) where x.r is not null);
    with u as (select x.id, x.r from rows from (pg_catalog.unnest(v_ids), pg_catalog.unnest(v_set)) x(id, r) where x.r is not null),
    done as (
      update public.app_meetings m set round_no = u.r
        from u
       where m.id = u.id and m.round_no is null
      returning m.id, m.workspace_id, m.round_no
    ), logged as (
      insert into public.app_report_round_fills (meeting_id, workspace_id, round_no, how)
      select d.id, d.workspace_id, d.round_no, 'backfill' from done d
      returning 1
    )
    select pg_catalog.count(*)::integer into v_cnt from logged;
    v_done := v_done + v_cnt;
  end loop;
  return v_done;
end
$$;

-- 보고 노트 raw_text(찾기·미리보기용 사본): 회의 이름이 있으면 첫 줄에 회의 이름, 제목이 다르면 다음 줄에 제목, 그 아래 본문 글. 10만 자까지.
-- 거울(private.app_record_note_report_apply)과 노트 저장(public.app_record_note_save)이 함께 쓴다.
create function private.app_record_note_report_raw(p_series text, p_title text, p_content jsonb)
returns text
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_series text := nullif(private.app_record_note_name(p_series, '', 200), '');
  v_title text := nullif(private.app_record_note_name(p_title, '', 200), '');
  v_text text := private.app_record_note_text(p_content);
begin
  if v_series is null then
    return v_text;
  end if;
  return pg_catalog.left(v_series
    || case when v_title is not null and private.app_report_area_key(v_title) is distinct from private.app_report_area_key(v_series)
            then pg_catalog.chr(10) || v_title else '' end
    || case when v_text <> '' then pg_catalog.chr(10) || v_text else '' end, 100000);
end
$$;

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

-- 기록 노트 저장(NTR4 원문 + NTR5: 보고 노트 raw_text를 거울과 같은 도움 함수로).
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
    select m.id, m.workspace_id, m.meeting_at, m.deleted_at, m.series_name, m.title into v_meet from public.app_meetings m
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
       set doc = p_doc, raw_text = private.app_record_note_report_raw(v_meet.series_name, v_meet.title, v_new), updated_at = pg_catalog.now()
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

revoke all on function private.app_report_area_key(text), private.app_report_area_head(text), private.app_report_area_root(uuid, uuid),
  private.app_report_area_guess(uuid, uuid, text, text), private.app_report_area_fill(), private.app_record_note_report_raw(text, text, jsonb),
  private.app_record_note_report_apply(uuid), private.app_report_area_by_name(uuid, text, text), private.app_report_round_next(),
  private.app_report_round_backfill(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) to authenticated;

-- 저장 때 채우기: 새 보고 또는 이름을 고친 보고. 이름 'app_meetings_area_fill'은 같은 작업공간 검사 트리거(app_meetings_workspace_consistency)보다
-- 먼저 돌아(이름 차례), 채운 값도 그 검사를 거친다.
create trigger app_meetings_area_fill before insert or update of title, series_name on public.app_meetings
  for each row execute function private.app_report_area_fill();
-- 저장 때 차수: 새 보고 또는 회의 이름을 고친 보고(차수가 비었을 때만).
create trigger app_meetings_round_fill before insert or update of series_name on public.app_meetings
  for each row execute function private.app_report_round_next();

-- 소급 실행 표: 줄마다 한 번. 값은 범위(작업공간 id 또는 비움 = 전체)와 건수뿐(기록 내용 없음).
create table public.app_report_area_fill_runs (
  id bigint generated always as identity primary key,
  workspace_id uuid,
  at timestamptz not null default now(),
  filled integer not null default 0,
  left_empty integer not null default 0,
  round_filled integer not null default 0,
  round_left integer not null default 0,
  notes_synced integer not null default 0,
  pending_left integer not null default 0
);
alter table public.app_report_area_fill_runs enable row level security;
revoke all on table public.app_report_area_fill_runs from public, anon, authenticated, service_role;

-- 소급: 실행 표 BEFORE INSERT 트리거로만 불린다(실행권 없음).
--   ① 빈 보고(휴지통 밖·한 줄 업데이트 아님·꼬리표·연결 프로젝트·'사업 영역 없음' 모두 없음)마다 같은 규칙(private.app_report_area_guess)으로 채운다.
--      한 번에 계산해 한 문장으로 채우고(순서와 무관), 채운 보고가 다른 빈 보고의 근거가 될 수 있으니 더 채울 것이 없을 때까지(최대 10번).
--      채우면 거울 트리거가 그 보고 노트를 사업 영역 폴더(·묶음)로 옮긴다.
--   ② 차수: private.app_report_round_backfill로 묶음마다 모순 없이 정해지는 빈 차수만 채운다(거울 트리거가 노트 제목을 따라 바꿈).
--   ③ 노트가 있는 보고마다 거울 함수로 노트를 다시 맞춘다(제목 'YYMMDD_제N차_이름'·raw_text 첫 줄 회의 이름). 이미 같으면 바꾸지 않는다.
--   건수만 그 줄에 적는다: 사업 영역 채운 수·아직 빈 수·차수 채운 수·차수 아직 빈 수(묶음 안)·다시 맞춘 보고 수·남은 다시 맞출 일 수.
create function private.app_report_area_fill_run()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_areas uuid[];
  v_round integer := 0;
  v_n integer;
  v_id uuid;
begin
  new.filled := 0;
  new.round_filled := 0;
  new.notes_synced := 0;
  loop
    select pg_catalog.array_agg(g.id order by g.id), pg_catalog.array_agg(g.area order by g.id) into v_ids, v_areas
      from (select m.id, private.app_report_area_guess(m.workspace_id, m.id, m.series_name, m.title) as area
              from public.app_meetings m
             where (new.workspace_id is null or m.workspace_id = new.workspace_id)
               and m.deleted_at is null and m.activity_kind is distinct from 'oneline'
               and m.business_area_id is null and m.project_id is null and not m.business_area_none) g
     where g.area is not null;
    exit when v_ids is null;
    delete from public.app_report_area_fills f where f.meeting_id = any (v_ids);
    with u as (select x.id, x.area from rows from (pg_catalog.unnest(v_ids), pg_catalog.unnest(v_areas)) x(id, area)),
    done as (
      update public.app_meetings m set business_area_id = u.area
        from u
       where m.id = u.id and m.business_area_id is null and m.project_id is null and not m.business_area_none
      returning m.id, m.workspace_id, m.business_area_id
    )
    insert into public.app_report_area_fills (meeting_id, workspace_id, area_id, how)
    select d.id, d.workspace_id, d.business_area_id, 'backfill' from done d;
    get diagnostics v_n = row_count;
    new.filled := new.filled + v_n;
    v_round := v_round + 1;
    exit when v_n = 0 or v_round >= 10;
  end loop;
  new.left_empty := (select pg_catalog.count(*)::integer from public.app_meetings m
                      where (new.workspace_id is null or m.workspace_id = new.workspace_id)
                        and m.deleted_at is null and m.activity_kind is distinct from 'oneline'
                        and m.business_area_id is null and m.project_id is null and not m.business_area_none);
  new.round_filled := private.app_report_round_backfill(new.workspace_id);
  -- 차수 아직 빈 보고 수: 회의 이름이 있고(보고 2개 이상인 묶음) 휴지통 밖·한 줄 업데이트가 아닌 것.
  new.round_left := (select pg_catalog.count(*)::integer from public.app_meetings m
                      where (new.workspace_id is null or m.workspace_id = new.workspace_id)
                        and m.deleted_at is null and m.activity_kind is distinct from 'oneline' and m.round_no is null
                        and private.app_report_area_key(m.series_name) is not null
                        and exists (select 1 from public.app_meetings o
                                     where o.workspace_id = m.workspace_id and o.id <> m.id and o.deleted_at is null
                                       and o.activity_kind is distinct from 'oneline'
                                       and private.app_report_area_key(o.series_name) = private.app_report_area_key(m.series_name)));
  for v_id in
    select m.id from public.app_meetings m
     where (new.workspace_id is null or m.workspace_id = new.workspace_id)
       and exists (select 1 from public.app_notes n where n.workspace_id = m.workspace_id and n.record_kind = 'report' and n.record_ref = m.id)
     order by m.workspace_id, m.meeting_at nulls last, m.id
  loop
    perform private.app_record_note_sync('report', v_id);
    new.notes_synced := new.notes_synced + 1;
  end loop;
  new.pending_left := (select pg_catalog.count(*)::integer from public.app_record_note_pending x
                        where new.workspace_id is null or x.workspace_id = new.workspace_id);
  new.at := pg_catalog.now();
  return new;
end
$$;

revoke all on function private.app_report_area_fill_run() from public, anon, authenticated, service_role;

create trigger app_report_area_fill_run before insert on public.app_report_area_fill_runs
  for each row execute function private.app_report_area_fill_run();

-- 소급 한 번(모든 작업공간).
insert into public.app_report_area_fill_runs (workspace_id) values (null);

-- 사후 확인: 새·바뀐 함수 DEFINER·search_path 고정·실행권 없음(저장 함수만 authenticated), 새 표 셋 RLS 켜짐·정책·API 권한 없음,
-- 트리거 셋 켜짐, 소급 한 줄, 거울 표시 줄 남지 않음, 회의 일시가 있는 보고 노트 제목이 모두 'YYMMDD_(제N차_)이름' 모양. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname in ('app_report_area_key', 'app_report_area_head', 'app_report_area_root', 'app_report_area_guess',
               'app_report_area_fill', 'app_report_area_fill_run', 'app_record_note_report_raw', 'app_record_note_report_apply',
               'app_report_area_by_name', 'app_report_round_next', 'app_report_round_backfill')
         and p.prosecdef and p.proconfig = array['search_path=""']
         and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) <> 11
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_record_note_save(uuid,jsonb,timestamp with time zone,jsonb)')
           and prosecdef and proconfig = array['search_path=""']) <> 1
     or has_function_privilege('anon', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.app_record_note_save(uuid, jsonb, timestamp with time zone, jsonb)', 'execute')
     or (select count(*) from pg_class where relrowsecurity
           and oid in (to_regclass('public.app_report_area_fills'), to_regclass('public.app_report_area_fill_runs'), to_regclass('public.app_report_round_fills'))) <> 3
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_report_area_fills'), to_regclass('public.app_report_area_fill_runs'),
                                                          to_regclass('public.app_report_round_fills')))
     or has_table_privilege('anon', 'public.app_report_round_fills', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_report_round_fills', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_report_round_fills', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_report_area_fills', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_report_area_fills', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_report_area_fills', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_report_area_fill_runs', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_report_area_fill_runs', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_report_area_fill_runs', 'select,insert,update,delete')
     or (select count(*) from pg_trigger where tgname in ('app_meetings_area_fill', 'app_meetings_round_fill', 'app_report_area_fill_run') and tgenabled = 'O') <> 3
     or (select count(*) from public.app_report_area_fill_runs) <> 1
     or exists (select 1 from public.app_record_note_sync_marks)
     or exists (select 1 from public.app_notes n join public.app_meetings m on m.id = n.record_ref and m.workspace_id = n.workspace_id
                 where n.record_kind = 'report' and m.meeting_at is not null
                   and n.title !~ '^[0-9]{6}_(제[0-9]+차_)?.'
                   and not exists (select 1 from public.app_record_note_pending x where x.kind = 'report' and x.ref = m.id)) then
    raise exception 'REPORT_AREA_ROUND_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261210230000', 'report_area_round_titles', array['NTR5: empty business reports get the business area of the latest similar report in the same workspace (same series name, else same title, else same title head), else of the longest project or linked organization name found in the title or series name (a tie between areas leaves it empty), by a before trigger on every save path, never over a chosen area or "no area"; empty rounds are filled per series only where they follow without contradiction (all empty: 1, 2, ... by date; new report after the last: last + 1), never over a set round; fill logs and a run table (RLS on, no policy, no API grant) backfill old reports; report notes are titled YYMMDD_round_name and keep the series name in raw_text for search; mirror and note save functions recreated with the same signatures and grants']);
commit;
