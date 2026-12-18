begin;
-- DAY-타임라인 ①(요청 #4520, 고른 안 docs/design/approved/day-timeline.md, 설계 docs/design/day-timeline.md 3절):
-- 하루 기록 '그날 줄' 탭이 부르는 읽기 함수 하나. 그날(서울 날짜)의 기록을 종류마다 한 줄씩 모아 돌려준다.
--
-- 무엇: 새 함수 둘, 새 표·칸·정책·권한 변경·자료 변경 없음.
--   public.app_day_lines(date, text[]) — SECURITY INVOKER·search_path ''·authenticated만 실행. 표는 호출한 사람의 권한(기존 owner RLS·
--     통화·텔레그램 운영자 기능 restrictive 정책·휴지통 정책)으로 읽고, 거기에 작업공간·휴지통·숨김·운영자 기능·앱 잠금·S2를 함수가 한 번 더 건다.
--   private.app_day_lines_scope() — SECURITY DEFINER·search_path ''·authenticated만 실행. 부른 사람(auth.uid()) 자신의
--     주인 작업공간 하나(owner 행이 정확히 하나일 때만)와 앱 잠금 이름 목록만 돌려준다. 잠금 표는 API 역할에 닫혀 있어 DEFINER로 읽는다.
--     PIN 해시·횟수·다른 사람 줄은 읽지 않는다. 사람 id를 인자로 받지 않는다.
-- 종류(kind): diary(하루 기록 글 한 줄)·photo(하루 기록 사진 장 수)·note(그날 쓴 노트, 기록 거울 제외)·update(그날 업데이트)·
--   call(통화, 업무·개인 상자)·telegram(방마다 그날 요약 한 줄, 사용자가 고정하거나 담기로 한 소식 = sub 'mark')·
--   (개인 텔레그램 하루 요약 표는 격리 규칙(docs/design/tg-personal.md 4절) 그대로 읽지 않는다)·
--   ledger(원장 사건·결정·약속, 기준일이 그날)·org(조직 기록)·report(사업 보고)·business(사업 기록 줄).
-- 거르기(모두 서버, 화면 숨김 아님):
--   ① 작업공간: 부른 사람의 주인 작업공간 하나만(그 밖이면 빈 줄) ② 휴지통(deleted_at)·숨김(hidden_at) 제외, 잠근 노트 폴더 제외
--   ③ 통화·텔레그램: 운영자 기능 허용 표(private.app_workspace_has_feature) 통과한 작업공간만 — 아니면 그 종류 줄이 아예 없고 off에 이름
--   ④ 앱 잠금(app_feature_locks): diary 잠금 → diary·photo, photos 잠금 → photo, calls → call, telegram → telegram 줄 없음(off에 이름)
--   ⑤ 원장 S2: title만, more는 null(docs/design/ledger-web2.md 9절). 대체·폐기된 원장 기록은 빼고, 원장 '관심'(interest)도 함께 보인다.
--   ⑥ 글 칸은 private.app_mcp_clip(제어 문자 정리·길이 상한)으로 title 120자·more 300자. 원문 전체·녹취·첨부 본문은 보내지 않는다.
-- 돌려주는 모양: {"day":"YYYY-MM-DD","off":[꺼진 종류],"lines":[{at,kind,sub,ref,title,more,s2}…]} — 시각 없는 줄 먼저(종류 순), 그다음 시각순.
--   종류마다 60줄까지. Google 일정·할 일은 원본이 Google이라 이 함수 밖(화면이 지금 길로 읽어 합침).
-- 짝: docs/20261216210000_day_lines.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261216210000')
     or to_regprocedure('public.app_day_lines(date,text[])') is not null
     or to_regprocedure('private.app_day_lines_scope()') is not null
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261120090000' and name = 'mcp_claude_read') <> 1
     or to_regprocedure('private.app_mcp_clip(text,integer)') is null
     or to_regprocedure('private.app_mcp_note_locks()') is null
     or to_regprocedure('private.app_workspace_has_feature(uuid,text)') is null
     or to_regprocedure('private.app_is_workspace_owner(uuid)') is null
     or to_regclass('public.app_feature_locks') is null then
    raise exception 'DAY_LINES_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

create function private.app_day_lines_scope()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'ws', (select case when pg_catalog.count(*) = 1 then pg_catalog.min(m.workspace_id::text) end
             from public.app_workspace_members m
            where m.user_id = (select auth.uid()) and m.role = 'owner'),
    'locked', coalesce((select pg_catalog.to_jsonb(l.features) from public.app_feature_locks l
                         where l.user_id = (select auth.uid())), '[]'::jsonb))
$$;
revoke all on function private.app_day_lines_scope() from public, anon, service_role;
grant execute on function private.app_day_lines_scope() to authenticated;

create function public.app_day_lines(p_day date, p_kinds text[])
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_all text[] := array['diary', 'photo', 'note', 'update', 'call', 'telegram', 'ledger', 'org', 'report', 'business'];
  v_kinds text[];
  v_scope jsonb;
  v_ws uuid;
  v_locked text[];
  v_off text[] := '{}'::text[];
  v_locks jsonb;
  v_covered uuid[];
  v_top_names text[];
  v_lines jsonb;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'NOT_SIGNED_IN';
  end if;
  if p_day is null or p_day < date '2000-01-01' or p_day > date '2100-12-31'
     or (p_kinds is not null and (pg_catalog.cardinality(p_kinds) > 10
         or exists (select 1 from pg_catalog.unnest(p_kinds) k where k is null or not (k = any (v_all))))) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_kinds := coalesce(p_kinds, v_all);

  v_scope := private.app_day_lines_scope();
  v_ws := nullif(v_scope ->> 'ws', '')::uuid;
  if v_ws is null or not private.app_is_workspace_owner(v_ws) then
    return pg_catalog.jsonb_build_object('day', p_day, 'off', pg_catalog.to_jsonb(v_all), 'lines', '[]'::jsonb);
  end if;
  select coalesce(pg_catalog.array_agg(e), '{}') into v_locked
    from pg_catalog.jsonb_array_elements_text(coalesce(v_scope -> 'locked', '[]'::jsonb)) e;

  if 'diary' = any (v_locked) then v_off := v_off || array['diary', 'photo']; end if;
  if 'photos' = any (v_locked) and not ('photo' = any (v_off)) then v_off := v_off || array['photo']; end if;
  if 'calls' = any (v_locked) or not private.app_workspace_has_feature(v_ws, 'calls') then v_off := v_off || array['call']; end if;
  if 'telegram' = any (v_locked) or not private.app_workspace_has_feature(v_ws, 'telegram') then v_off := v_off || array['telegram']; end if;
  select coalesce(pg_catalog.array_agg(k), '{}') into v_kinds from pg_catalog.unnest(v_kinds) k where not (k = any (v_off));

  v_locks := coalesce(private.app_mcp_note_locks(), '{}'::jsonb);
  select coalesce(pg_catalog.array_agg(e::uuid), '{}') into v_covered
    from pg_catalog.jsonb_array_elements_text(coalesce(v_locks -> 'covered', '[]'::jsonb)) e;
  select coalesce(pg_catalog.array_agg(e), '{}') into v_top_names
    from pg_catalog.jsonb_array_elements_text(coalesce(v_locks -> 'top_names', '[]'::jsonb)) e;

  with lines as (
    -- 하루 기록 글: 첫 줄 + 앞 300자
    (select null::timestamptz as at, 1 as ord, 'diary'::text as kind, null::text as sub, p_day::text as ref,
            pg_catalog.split_part(pg_catalog.btrim(n.raw_text, E' \t\r\n'), E'\n', 1) as title, n.raw_text as more, false as s2
       from public.app_notes n
      where 'diary' = any (v_kinds) and n.workspace_id = v_ws and n.kind = 'diary' and n.journal_day = p_day and n.deleted_at is null
        and pg_catalog.btrim(coalesce(n.raw_text, ''), E' \t\r\n') <> ''
      limit 1)
    union all
    -- 하루 기록 사진: 장 수 한 줄
    (select null, 2, 'photo', null, p_day::text, '사진 ' || x.c || '장', null, false
       from (select pg_catalog.count(*) as c
               from public.app_notes n
               cross join lateral pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(n.attachments) = 'array' then n.attachments else '[]'::jsonb end) a
              where 'photo' = any (v_kinds) and n.workspace_id = v_ws and n.kind = 'diary' and n.journal_day = p_day and n.deleted_at is null
                and coalesce(a ->> 'mime_type', '') like 'image/%') x
      where x.c > 0)
    union all
    -- 원장 사건·결정·약속(기준일이 그날, 대체·폐기 제외). S2는 제목만.
    (select null, 3, 'ledger', r.kind, r.id::text, r.title,
            case when r.sensitivity = 'S2' then null else nullif(r.summary, '') end, r.sensitivity = 'S2'
       from public.app_ledger_records r
      where 'ledger' = any (v_kinds) and r.workspace_id = v_ws and r.kind in ('event', 'decision', 'commitment')
        and r.validity not in ('superseded', 'retired') and r.date_start is not null and r.date_precision in ('day', 'range')
        and p_day between r.date_start and coalesce(r.date_end, r.date_start)
      order by r.date_start, r.created_at, r.id limit 60)
    union all
    -- 사업 기록 줄(기간이면 그 사이 날마다)
    (select null, 4, 'business', s.name, b.id::text, b.body, null, false
       from public.app_business_records b
       join public.app_spaces s on s.id = b.space_id and s.workspace_id = v_ws and s.deleted_at is null
      where 'business' = any (v_kinds) and b.workspace_id = v_ws and b.deleted_at is null
        and p_day between b.day and coalesce(b.end_day, b.day)
      order by b.day, b.created_at, b.id limit 60)
    union all
    -- 조직 기록(날짜 없는 기록 제외, 기간이면 그 사이 날마다)
    (select case when (u.occurred_at at time zone 'Asia/Seoul')::time = time '00:00' then null else u.occurred_at end, 5, 'org', o.name, u.id::text,
            coalesce(nullif(pg_catalog.btrim(coalesce(u.one_line, '')), ''), pg_catalog.split_part(pg_catalog.btrim(coalesce(u.raw_text, ''), E' \t\r\n'), E'\n', 1)),
            u.raw_text, false
       from public.app_suborganization_updates u
       join public.app_suborganizations o on o.id = u.organization_id and o.workspace_id = v_ws and o.deleted_at is null
      where 'org' = any (v_kinds) and u.deleted_at is null and u.day_none is not true
        and p_day between (u.occurred_at at time zone 'Asia/Seoul')::date and coalesce(u.end_day, (u.occurred_at at time zone 'Asia/Seoul')::date)
      order by u.occurred_at, u.id limit 60)
    union all
    -- 사업 보고(회의 등): 시각이 00:00이면 시각 없는 줄
    (select case when (m.meeting_at at time zone 'Asia/Seoul')::time = time '00:00' then null else m.meeting_at end, 6, 'report', m.activity_kind, m.id::text,
            m.title, null, false
       from public.app_meetings m
      where 'report' = any (v_kinds) and m.workspace_id = v_ws and m.deleted_at is null
        and (m.meeting_at at time zone 'Asia/Seoul')::date = p_day
      order by m.meeting_at, m.id limit 60)
    union all
    -- 통화: 업무 상자(app_feed_items) + 개인·애매 상자(app_call_personal), 사용자가 고친 제목 우선, 숨긴 통화 제외
    (select k.occurred_at, 7, 'call', k.box, k.id::text,
            coalesce(nullif(e.vals ->> 'title', ''), k.title), k.summary, false
       from (select f.id, f.occurred_at, 'work'::text as box, f.title, f.summary
               from public.app_feed_items f
              where f.workspace_id = v_ws and f.source = 'call' and f.hidden_at is null and f.day = p_day
             union all
             select c.id, c.occurred_at, c.kind, c.title, c.summary
               from public.app_call_personal c
              where c.workspace_id = v_ws and c.hidden_at is null and c.day = p_day) k
       left join public.app_call_edits e on e.call_id = k.id and e.workspace_id = v_ws
      where 'call' = any (v_kinds)
      order by k.occurred_at, k.id limit 60)
    union all
    -- 텔레그램 방마다 그날 요약 한 줄(첫 요약), 펼치면 그날 요약들
    (select t.at, 8, 'telegram', 'room', t.room_key, t.room_label || ' — ' || coalesce(t.first_summary, '소식 ' || t.n || '개'), t.all_summary, false
       from (select f.room_key, pg_catalog.min(f.occurred_at) as at, pg_catalog.max(f.room_label) as room_label, pg_catalog.count(*) as n,
                    (pg_catalog.array_agg(f.summary order by f.occurred_at, f.id) filter (where f.summary is not null))[1] as first_summary,
                    pg_catalog.string_agg(f.summary, ' / ' order by f.occurred_at, f.id) as all_summary
               from public.app_feed_items f
              where 'telegram' = any (v_kinds) and f.workspace_id = v_ws and f.source = 'telegram' and f.hidden_at is null and f.day = p_day
              group by f.room_key) t
      order by t.at, t.room_key limit 60)

    union all
    -- 중요 표시: 사용자가 고정한 그날 텔레그램 소식 + 주간 보고에 담기로 한 소식(겹치면 한 번)
    (select f.occurred_at, 9, 'telegram', 'mark', f.id::text,
            f.room_label || ' — ' || coalesce(nullif(j.final_line, ''), nullif(j.line, ''), f.title, f.summary, '소식'), f.summary, false
       from public.app_feed_items f
       left join public.app_journal_memorable j on j.feed_item_id = f.id and j.workspace_id = v_ws and j.status = 'kept'
      where 'telegram' = any (v_kinds) and f.workspace_id = v_ws and f.source = 'telegram' and f.hidden_at is null and f.day = p_day
        and (f.pinned_at is not null or j.id is not null)
      order by f.occurred_at, f.id limit 60)
    union all
    -- 그날 쓴 노트(기록 거울 제외, 잠근 폴더 제외)
    (select n.occurred_at, 10, 'note', null, n.id::text, n.title, n.raw_text, false
       from public.app_notes n
      where 'note' = any (v_kinds) and n.workspace_id = v_ws and n.kind = 'note' and n.record_kind is null and n.deleted_at is null
        and (n.occurred_at at time zone 'Asia/Seoul')::date = p_day
        and not coalesce(case when n.metadata ->> 'folder_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                              then (n.metadata ->> 'folder_id')::uuid = any (v_covered) end, false)
        and not coalesce(coalesce(n.metadata ->> 'folder_id', '') = '' and pg_catalog.btrim(coalesce(n.metadata ->> 'folder', '')) = any (v_top_names), false)
      order by n.occurred_at, n.id limit 60)
    union all
    -- 그날 업데이트(잠근 폴더 제외)
    (select n.occurred_at, 11, 'update', null, n.id::text,
            pg_catalog.split_part(pg_catalog.btrim(coalesce(n.raw_text, ''), E' \t\r\n'), E'\n', 1), n.raw_text, false
       from public.app_notes n
      where 'update' = any (v_kinds) and n.workspace_id = v_ws and n.kind = 'basket' and n.deleted_at is null
        and (n.occurred_at at time zone 'Asia/Seoul')::date = p_day
        and not coalesce(case when n.metadata ->> 'folder_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                              then (n.metadata ->> 'folder_id')::uuid = any (v_covered) end, false)
        and not coalesce(coalesce(n.metadata ->> 'folder_id', '') = '' and pg_catalog.btrim(coalesce(n.metadata ->> 'folder', '')) = any (v_top_names), false)
      order by n.occurred_at, n.id limit 60)
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'at', l.at, 'kind', l.kind, 'sub', l.sub, 'ref', l.ref,
           'title', coalesce(private.app_mcp_clip(l.title, 120), '(제목 없음)'),
           'more', private.app_mcp_clip(l.more, 300), 's2', l.s2)
         order by l.at is not null, l.at, l.ord, l.ref), '[]'::jsonb)
    into v_lines
    from lines l;

  return pg_catalog.jsonb_build_object('day', p_day, 'off', pg_catalog.to_jsonb(v_off), 'lines', v_lines);
end
$$;
revoke all on function public.app_day_lines(date, text[]) from public, anon, service_role;
grant execute on function public.app_day_lines(date, text[]) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261216210000', 'day_lines', array['DAY-TIMELINE 1: new read function public.app_day_lines(date, text[]) (SECURITY INVOKER, empty search_path, authenticated-only execute) gathers one day of the caller own workspace records as short lines (diary, diary photo count, notes, updates, calls, telegram room summaries and user marks, ledger events/decisions/commitments, org records, business reports, business record lines); trash, hidden, locked note folders, operator features (calls, telegram) and app locks are filtered on the server and ledger S2 lines carry the title only; new helper private.app_day_lines_scope() (SECURITY DEFINER, empty search_path, authenticated-only execute) returns only the caller own single owner workspace and app lock names; no table, column, policy, grant change or data change']);
commit;
