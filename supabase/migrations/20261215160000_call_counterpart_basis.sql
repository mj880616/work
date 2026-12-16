begin;
-- CALLNAME(요청 #4503): 통화 상대 이름을 연락처 이름·일정·텔레그램으로 확정하고, 그 근거 낱말 하나를 남긴다 — DB 부분.
-- 무엇:
--  ① app_feed_items·app_call_personal에 빈 칸 counterpart_basis(근거: contact·calendar·telegram·analysis 중 하나 또는 비움) + 값 검사.
--     표 권한은 더하지 않는다: 쓰기는 ③ 함수만, 로그인 사용자는 기존 표 읽기 권한(표 전체)으로 읽기만.
--  ② 서버 키 전용 읽기 함수 app_call_tg_names_near(작업공간, 날짜): 그날 포함 앞 7일 텔레그램 보낸 이 이름(손 이름 → 자동 이름, '나' 제외) 목록만.
--     대화 글·방·번호·열쇠는 내보내지 않는다. 통화 상대 이름 맞추기에만 쓴다(저장 안 함).
--  ③ 서버 키 전용 함수 app_call_counterpart_set(작업공간, 원본 id, 상대 글, 근거): 통화 한 건의 상대 글·근거를 근거가 아직 비어 있을 때만 한 번 채운다.
--     새 통화를 넣은 직후와, 이미 들어온 통화를 다시 확정할 때(서버가 확신 높은 근거 contact·calendar·telegram일 때만 부름) 쓴다.
--     사용자가 고친 값(app_call_edits)은 따로 있어 그대로 위에 보인다.
-- 안 하는 것: 표·칸 권한 추가(anon·PUBLIC·authenticated·service_role 모두), RLS 끄기, 기존 정책·트리거·검사 변경, 기존 자료 일괄 변경, rtw_*.
-- 짝: docs/20261215160000_call_counterpart_basis.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261215160000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261024140000' and name = 'call_tg_feed') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261025200000' and name = 'call_personal_box') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261026190000' and name = 'tg_sender_names') <> 1
     or to_regclass('public.app_feed_items') is null
     or to_regclass('public.app_call_personal') is null
     or to_regclass('public.app_tg_senders') is null
     or to_regclass('public.app_tg_day_senders') is null
     or exists (select 1 from pg_attribute a where a.attrelid in (to_regclass('public.app_feed_items'), to_regclass('public.app_call_personal'))
          and not a.attisdropped and a.attname = 'counterpart_basis')
     or to_regprocedure('public.app_call_tg_names_near(uuid,date)') is not null
     or to_regprocedure('public.app_call_counterpart_set(uuid,text,text,text)') is not null then
    raise exception 'CALL_COUNTERPART_BASIS_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- ① 근거 칸 --------------------------------------------------------------------------------------------------
alter table public.app_feed_items add column counterpart_basis text;
alter table public.app_feed_items add constraint app_feed_items_counterpart_basis_check
  check (counterpart_basis is null or counterpart_basis in ('contact', 'calendar', 'telegram', 'analysis'));
alter table public.app_call_personal add column counterpart_basis text;
alter table public.app_call_personal add constraint app_call_personal_counterpart_basis_check
  check (counterpart_basis is null or counterpart_basis in ('contact', 'calendar', 'telegram', 'analysis'));

-- ② 최근 7일 텔레그램 보낸 이 이름(서버 키 전용, 읽기만) ------------------------------------------------------
create function public.app_call_tg_names_near(p_workspace uuid, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_workspace is null or p_day is null then
    raise exception using errcode = '22023', message = 'CALL_TG_NAMES_ARGS';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(n.name order by n.name)
    from (
      select distinct coalesce(nullif(pg_catalog.btrim(s.name), ''), nullif(pg_catalog.btrim(s.auto_name), '')) as name
      from public.app_tg_day_senders l
      join public.app_tg_senders s on s.workspace_id = l.workspace_id and s.id = l.sender_id
      where l.workspace_id = p_workspace and l.day between p_day - 7 and p_day and not s.is_self
      limit 300
    ) n
    where n.name is not null
  ), '[]'::jsonb);
end
$$;
revoke all on function public.app_call_tg_names_near(uuid, date) from public, anon, authenticated, service_role;
grant execute on function public.app_call_tg_names_near(uuid, date) to service_role;

-- ③ 통화 한 건의 상대 글·근거 채우기(서버 키 전용, 근거가 빈 줄만 한 번) --------------------------------------
create function public.app_call_counterpart_set(p_workspace uuid, p_ref text, p_counterpart text, p_basis text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text := pg_catalog.btrim(coalesce(p_counterpart, ''));
begin
  if p_workspace is null or p_ref is null or p_ref !~ '^[A-Za-z0-9_-]{10,200}$'
     or p_basis is null or p_basis not in ('contact', 'calendar', 'telegram', 'analysis')
     or pg_catalog.char_length(v_text) not between 1 and 100 or v_text ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'CALL_COUNTERPART_SET_ARGS';
  end if;
  update public.app_feed_items i
     set counterpart = v_text, counterpart_basis = p_basis, updated_at = pg_catalog.now()
   where i.workspace_id = p_workspace and i.source = 'call' and i.source_ref = p_ref and i.counterpart_basis is null;
  if found then return 'updated'; end if;
  update public.app_call_personal c
     set counterpart = v_text, counterpart_basis = p_basis, updated_at = pg_catalog.now()
   where c.workspace_id = p_workspace and c.source_ref = p_ref and c.counterpart_basis is null;
  if found then return 'updated'; end if;
  if exists (select 1 from public.app_feed_items i where i.workspace_id = p_workspace and i.source = 'call' and i.source_ref = p_ref)
     or exists (select 1 from public.app_call_personal c where c.workspace_id = p_workspace and c.source_ref = p_ref) then
    return 'kept';
  end if;
  return 'absent';
end
$$;
revoke all on function public.app_call_counterpart_set(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.app_call_counterpart_set(uuid, text, text, text) to service_role;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261215160000', 'call_counterpart_basis', array['CALLNAME: nullable column counterpart_basis (contact, calendar, telegram, analysis) with a check on app_feed_items and app_call_personal (no table or column grant change); service_role-only security definer functions app_call_tg_names_near (read-only sender display names for 7 days, no messages) and app_call_counterpart_set (fills counterpart and basis once for one call whose basis is empty) with fixed search path; no anon, PUBLIC or authenticated grant, no policy, trigger or existing check change, no bulk data change']);
commit;
