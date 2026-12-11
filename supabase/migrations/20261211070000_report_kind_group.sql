begin;
-- NTK1(요청 #4081, 사용자 결정 12/11 07:02): 사업 보고 노트가 영역 폴더(노트 › 사업 보고 › 영역)에 수백 개 쌓여도 찾기 쉽게,
--   영역 폴더 안을 종류별로 묶어 보인다(폴더를 더 만들지 않음). 분류는 자동, 사람이 고친 값은 다시 덮지 않는다.
--   설계: docs/design/report-kind-group.md (2·3절).
-- 이 파일이 하는 일(DB만, 화면·AI는 뒤 PR):
--   1) public.app_meetings에 칸 4개: report_group(종류) · report_group_by(누가 정했나) · report_group_why(AI 이유 한 줄) · report_group_also(태그).
--      종류 = regular(정기 회의) · branch(산하조직) · negotiation(교섭·협의) · action(투쟁·행동) · policy(국회·정책) · other(기타).
--      누가 = series·word(규칙) · ai · none(AI도 모름) · user(사람). null = 아직 못 정함(화면은 기타 묶음, 저장 뒤 서버 AI가 줄인다).
--   2) public.app_profiles에 칸 1개: report_group_words(사람마다 고친 낱말 표, null = 기본 표). 기존 owner RLS로 내 행만.
--   3) 자동 분류 함수 하나(private.app_report_group_decide): ① 같은 작업공간·같은 회의 이름(휴지통 밖)이 2회 이상 → 정기 회의
--      ② 제목·회의 이름 낱말(표 위 줄이 먼저, 나머지 맞은 종류는 태그) ③ 낱말이 없으면 사람이 바꾼 '분류'(activity_kind) 보조 신호.
--      못 정하면 null(서버 AI 몫). 저장 때 BEFORE 트리거가 이 함수만 부른다. 사람 값(user)은 손대지 않고, AI·none 값은 제목·회의 이름이
--      그대로면 남긴다. 회의 이름이 바뀌거나 휴지통에 들어가면 AFTER 트리거가 같은 회의 이름의 다른 회차(사람 값 제외)를 다시 맞춘다.
--   4) 소급(한 번): 휴지통 밖 모든 보고를 위 규칙으로 맞추고 종류별 개수만 notice로 남긴다(제목·내용 출력 없음).
-- 권한: 기존 정책·표 grant·RLS 변경 없음, anon·PUBLIC 권한 없음. 새 함수는 security definer·search_path 비움·실행 권한 없음(트리거 전용).
--   다른 작업공간 행은 읽지 않는다(모든 비교가 그 작업공간 안). 낱말 표는 그 작업공간 소유자 프로필에서만 읽는다.
-- 선행: 20261211020000_report_series_one_note 적용 뒤.
-- 짝: docs/20261211070000_report_kind_group.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '300s';
lock table public.app_meetings, public.app_profiles in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211070000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261211020000' and name = 'report_series_one_note') <> 1
     or to_regprocedure('private.app_record_note_name(text,text,integer)') is null
     -- 이번에 만들 것이 아직 없어야 한다.
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_meetings') and not attisdropped
                  and attname in ('report_group', 'report_group_by', 'report_group_why', 'report_group_also'))
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_profiles') and not attisdropped and attname = 'report_group_words')
     or exists (select 1 from pg_constraint where conname in ('app_meetings_report_group_check', 'app_profiles_report_group_words_check'))
     or to_regprocedure('private.app_report_group_words(uuid)') is not null
     or to_regprocedure('private.app_report_group_decide(uuid,uuid,text,text,text)') is not null
     or to_regprocedure('private.app_report_group_fill()') is not null
     or to_regprocedure('private.app_report_group_series()') is not null
     or exists (select 1 from pg_trigger where tgname in ('app_meetings_report_group', 'app_meetings_report_group_series'))
     -- 쓰는 칸.
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_meetings') and not attisdropped
         and ((attname in ('id', 'workspace_id') and atttypid = 'uuid'::regtype)
           or (attname in ('title', 'series_name', 'activity_kind') and atttypid = 'text'::regtype)
           or (attname = 'deleted_at' and atttypid = 'timestamptz'::regtype))) <> 6
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_profiles') and not attisdropped
         and attname = 'user_id' and atttypid = 'uuid'::regtype) <> 1
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_workspace_members') and not attisdropped
         and ((attname in ('workspace_id', 'user_id') and atttypid = 'uuid'::regtype) or (attname = 'role' and atttypid = 'text'::regtype))) <> 3
     -- 두 표 RLS 켜짐, anon 권한 없음, 이 역할이 표 주인(또는 RLS 우회).
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_meetings'), to_regclass('public.app_profiles'))) <> 2
     or has_table_privilege('anon', 'public.app_meetings', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_profiles', 'select,insert,update,delete')
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid in (to_regclass('public.app_meetings'), to_regclass('public.app_profiles'))) <> 2 then
    raise exception 'REPORT_KIND_GROUP_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 보고 칸 4개.
alter table public.app_meetings
  add column report_group text,
  add column report_group_by text,
  add column report_group_why text,
  add column report_group_also text[];
alter table public.app_meetings add constraint app_meetings_report_group_check check (
  (report_group is null or report_group in ('regular', 'branch', 'negotiation', 'action', 'policy', 'other'))
  and (report_group_by is null or report_group_by in ('series', 'word', 'ai', 'none', 'user'))
  and ((report_group_by is null) = (report_group is null))
  and (report_group_why is null or (char_length(report_group_why) between 1 and 80 and report_group_why !~ '[[:cntrl:]]'))
  and (report_group_also is null or (cardinality(report_group_also) between 1 and 2
       and report_group_also <@ array['regular', 'branch', 'negotiation', 'action', 'policy', 'other']::text[]
       and not (report_group = any(report_group_also))))
);

-- 2) 사람마다 낱말 표: {"action":[…],"branch":[…],"negotiation":[…],"policy":[…]} 중 고친 종류만. 종류마다 30개, 낱말 1~20자.
alter table public.app_profiles add column report_group_words jsonb;
alter table public.app_profiles add constraint app_profiles_report_group_words_check check (
  report_group_words is null or (
    jsonb_typeof(report_group_words) = 'object'
    and not jsonb_path_exists(report_group_words, 'strict $.keyvalue() ? (@.key != "action" && @.key != "branch" && @.key != "negotiation" && @.key != "policy")')
    and not jsonb_path_exists(report_group_words, 'strict $.* ? (@.type() != "array" || @.size() > 30)')
    and not jsonb_path_exists(report_group_words, 'lax $.*[*] ? (@.type() != "string" || !(@ like_regex "^[^\n\r\t]{1,20}$"))')
    and report_group_words::text !~ '[<>&''`]'
  )
);

-- 3) 낱말 표: 기본 표에 그 작업공간 소유자가 고친 종류를 덮는다. 기본 표는 app/report-group-model.mjs와 같다(시험으로 맞춤).
create function private.app_report_group_words(p_ws uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
           'action', '["기자회견","집회","선전전","결의대회","총궐기"]'::jsonb,
           'branch', '["총회","간담회","교육","지부","지회","산별"]'::jsonb,
           'negotiation', '["면담","협의","교섭","부처","장관","대통령실"]'::jsonb,
           'policy', '["국회","토론회","기고","정책","법안"]'::jsonb)
         || coalesce((select p.report_group_words from public.app_workspace_members wm
                        join public.app_profiles p on p.user_id = wm.user_id
                       where wm.workspace_id = p_ws and wm.role = 'owner' and p.report_group_words is not null
                       order by wm.user_id limit 1), '{}'::jsonb)
$$;

-- 규칙 ①②③. 못 정하면 세 값 모두 null.
create function private.app_report_group_decide(p_ws uuid, p_id uuid, p_title text, p_series text, p_kind text)
returns table (o_group text, o_by text, o_also text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_series text := nullif(private.app_record_note_name(p_series, '', 200), '');
  v_text text := pg_catalog.lower(coalesce(p_title, '') || ' ' || coalesce(p_series, ''));
  v_words jsonb := private.app_report_group_words(p_ws);
  v_hits text[] := '{}'::text[];
  v_group text;
  v_by text;
  v_also text[];
  k text;
begin
  -- 표 위 줄이 먼저: 투쟁·행동 → 산하조직 → 교섭·협의 → 국회·정책.
  foreach k in array array['action', 'branch', 'negotiation', 'policy'] loop
    if exists (select 1 from pg_catalog.jsonb_array_elements_text(coalesce(v_words -> k, '[]'::jsonb)) w(x)
                where pg_catalog.btrim(w.x) <> '' and pg_catalog.strpos(v_text, pg_catalog.lower(pg_catalog.btrim(w.x))) > 0) then
      v_hits := v_hits || k;
    end if;
  end loop;
  if v_series is not null and exists (
       select 1 from public.app_meetings m
        where m.workspace_id = p_ws and m.id is distinct from p_id and m.deleted_at is null
          and nullif(private.app_record_note_name(m.series_name, '', 200), '') = v_series) then
    -- ① 같은 회의 이름이 휴지통 밖에 2회 이상 = 정기 회의(회의 이름 묶음 노트와 같은 이름 규칙). 낱말이 맞은 종류는 태그.
    v_group := 'regular';
    v_by := 'series';
    v_also := nullif(v_hits[1:2], '{}'::text[]);
  elsif pg_catalog.cardinality(v_hits) > 0 then
    -- ② 낱말.
    v_group := v_hits[1];
    v_by := 'word';
    v_also := nullif(v_hits[2:3], '{}'::text[]);
  else
    -- ③ 사람이 바꾼 분류(기본값 meeting·press·other·oneline은 신호 아님).
    v_group := case p_kind when 'struggle' then 'action' when 'negotiation' then 'negotiation'
                           when 'assembly' then 'policy' when 'policy' then 'policy' when 'education' then 'branch' end;
    if v_group is not null then
      v_by := 'word';
    end if;
  end if;
  return query select v_group, v_by, v_also;
end
$$;

-- 저장 때(BEFORE): 사람 값은 그대로(이유 지움, 고른 종류는 태그에서 뺌). 그 밖에는 규칙으로 다시 정한다.
create function private.app_report_group_fill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
begin
  if new.report_group_by = 'user' then
    new.report_group_why := null;
    new.report_group_also := nullif(pg_catalog.array_remove(new.report_group_also, new.report_group), '{}'::text[]);
    return new;
  end if;
  select * into d from private.app_report_group_decide(new.workspace_id, new.id, new.title, new.series_name, new.activity_kind);
  if d.o_group is not null then
    new.report_group := d.o_group;
    new.report_group_by := d.o_by;
    new.report_group_also := d.o_also;
    new.report_group_why := null;
    return new;
  end if;
  -- 규칙으로 못 정함: AI·none 값은 제목·회의 이름이 그대로면 남긴다(AI가 방금 쓴 값 포함).
  if tg_op = 'UPDATE' and new.report_group_by in ('ai', 'none')
     and new.title is not distinct from old.title and new.series_name is not distinct from old.series_name then
    return new;
  end if;
  new.report_group := null;
  new.report_group_by := null;
  new.report_group_also := null;
  new.report_group_why := null;
  return new;
end
$$;

-- 회의 이름이 바뀌거나 휴지통에 넣고 꺼낼 때(AFTER): 옛·새 회의 이름의 다른 회차(사람 값 제외)를 다시 맞춘다.
create function private.app_report_group_series()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keys text[];
begin
  v_keys := array[nullif(private.app_record_note_name(new.series_name, '', 200), '')];
  if tg_op = 'UPDATE' then
    v_keys := v_keys || nullif(private.app_record_note_name(old.series_name, '', 200), '');
  end if;
  update public.app_meetings m
     set report_group_by = m.report_group_by
   where m.workspace_id = new.workspace_id and m.id <> new.id and m.deleted_at is null
     and m.report_group_by is distinct from 'user'
     and nullif(private.app_record_note_name(m.series_name, '', 200), '') = any(v_keys);
  -- 이 update는 report_group_by만 고쳐 이 AFTER 트리거(series_name·deleted_at)를 다시 부르지 않는다(되풀이 없음).
  return null;
end
$$;

revoke all on function private.app_report_group_words(uuid), private.app_report_group_decide(uuid, uuid, text, text, text),
  private.app_report_group_fill(), private.app_report_group_series()
  from public, anon, authenticated, service_role;

create trigger app_meetings_report_group before insert or update of title, series_name, activity_kind, deleted_at, report_group, report_group_by
  on public.app_meetings for each row execute function private.app_report_group_fill();
create trigger app_meetings_report_group_series after insert or update of series_name, deleted_at
  on public.app_meetings for each row execute function private.app_report_group_series();

-- 4) 소급(한 번): 휴지통 밖 모든 보고. 사람 값은 아직 없다. report_group_by를 고치는 줄로 BEFORE 트리거가 규칙을 계산한다
--    (AFTER 트리거는 회의 이름·휴지통 칸에만 걸려 여기서 돌지 않는다 — 모든 회차를 한 번에 맞추므로 필요 없음).
update public.app_meetings set report_group_by = report_group_by where deleted_at is null;

-- 종류별 개수만 남긴다(제목·내용 없음).
do $$
declare
  v_counts text;
begin
  select string_agg(c.g || '=' || c.n, ' ' order by c.g) into v_counts
    from (select coalesce(m.report_group, 'pending') as g, count(*)::text as n
            from public.app_meetings m where m.deleted_at is null group by 1) c;
  raise notice 'REPORT_KIND_GROUP_BACKFILL %', coalesce(v_counts, 'none');
end
$$;

-- 사후 확인: 권한 경계 그대로, 사람 값·AI 값은 아직 없음. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_meetings'), to_regclass('public.app_profiles'))) <> 2
     or has_table_privilege('anon', 'public.app_meetings', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_profiles', 'select,insert,update,delete')
     or exists (select 1 from public.app_meetings where report_group_by in ('user', 'ai', 'none'))
     or exists (select 1 from public.app_profiles where report_group_words is not null)
     or (select count(*) from pg_trigger where tgname in ('app_meetings_report_group', 'app_meetings_report_group_series') and tgenabled = 'O') <> 2 then
    raise exception 'REPORT_KIND_GROUP_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211070000', 'report_kind_group', array['NTK1: business reports get an automatic kind for grouping inside the area note folder (regular series / branch / negotiation / action / policy / other): app_meetings.report_group, report_group_by, report_group_why, report_group_also with CHECK; app_profiles.report_group_words (own word table via existing owner RLS); a BEFORE trigger fills the kind from rules (same series name twice or more = regular, then title words, then a changed activity kind) and never overwrites a value a person chose; an AFTER trigger refits the other rounds of a series; one-time backfill prints counts only. No privilege, policy or RLS changes; new private functions definer with empty search path and no execute privilege']);
commit;
