begin;
-- TRASH-조직기록 ①(Expand, 이슈 #3636 2단계): 조직 기록 세 표에 휴지통 칸을 먼저 더하고, 그 표를 읽는 모든 길이 휴지통 행을 거르게 한다.
--   세 표: app_suborganization_updates(조직 기록) · app_suborganization_status_items(조직 메모) · app_suborganization_timeline(조직 타임라인).
-- 이 파일은 칸과 숨김 정책만 더한다. 아직 아무도 deleted_at을 채우지 않으므로 화면·Claude 연결·찾기·AI·백업 어디에도 변화가 없다.
-- 삭제 가로채기 트리거·app_trash_list/restore/purge의 새 종류 'org_record'·화면은 다음 PR ②(Contract 전 단계)에서 한다.
--  1) 칸 1개씩: deleted_at(휴지통에 넣은 시각, null 허용·기본값 없음 — 표를 다시 쓰지 않는 칸 추가). 다른 휴지통 표와 같은 이름.
--     세 표는 조직 밑 평평한 목록이라 묶음 칸(deleted_root_id)은 필요 없다.
--  2) 숨김 정책(restrictive, authenticated만): using/with check 모두 deleted_at is null. 기존 소유자 정책(task12a_owner_all)은 그대로 두고 좁히기만 한다.
--     이 세 표를 읽는 DB 함수는 모두 SECURITY INVOKER다(Claude 연결 읽기·쓰기·되돌리기, 찾기, 겹침 검사, 주간 보고 줄 지킴이, 보고 표시 지킴이).
--     호출한 사람(authenticated) 권한으로 읽으므로 이 정책이 그 함수들의 읽기도 그대로 거른다. 함수 본문은 바꾸지 않는다.
--     아래 사전 확인은 운영 DB에서 이 세 표를 읽는 SECURITY DEFINER 함수·보기(view)가 하나도 없는지 보고, 있으면 멈춘다(그 길은 정책을 건너뛰기 때문).
--  3) 서버 키(service_role)는 RLS를 건너뛴다. 세 표를 서버 키로 읽는 Edge는 drive-summary 하나(조직 기록)라 같은 PR에서 deleted_at=is.null을 더한다.
--     그 Edge는 이 칸이 생긴 뒤에 배포한다(칸이 없을 때 거르기를 보내면 읽기가 실패한다). ai-assist·record-backup은 사용자 토큰으로 읽어 2)가 거른다.
-- anon·PUBLIC 권한·새 함수·새 트리거·행 변경 없음. 새 칸의 권한은 표 단위 기존 권한을 따른다(칸 단위 grant 없음).
-- 짝 파일: docs/20261208100000_org_record_trash_cols.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_suborganization_updates, public.app_suborganization_status_items, public.app_suborganization_timeline in share row exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261208100000')
     or to_regclass('public.app_suborganization_updates') is null
     or to_regclass('public.app_suborganization_status_items') is null
     or to_regclass('public.app_suborganization_timeline') is null
     -- 칸·정책이 아직 없어야 한다.
     or exists (select 1 from pg_attribute where attrelid in (to_regclass('public.app_suborganization_updates'),
         to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
         and attname = 'deleted_at' and not attisdropped)
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_suborganization_updates'),
         to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
         and polname in ('app_suborganization_updates_trash_hidden', 'app_suborganization_status_items_trash_hidden',
                         'app_suborganization_timeline_trash_hidden'))
     -- RLS 켜짐(force 꺼짐)이고 소유자 정책이 표마다 하나씩 있어야 한다(restrictive 정책은 허용 정책이 있어야 뜻이 있다).
     or (select count(*) from pg_class where oid in (to_regclass('public.app_suborganization_updates'),
         to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
         and relrowsecurity and not relforcerowsecurity) <> 3
     or (select count(*) from pg_policy where polrelid in (to_regclass('public.app_suborganization_updates'),
         to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
         and polname = 'task12a_owner_all' and polpermissive and polcmd = '*'
         and polroles = array['authenticated'::regrole]::oid[]) <> 3
     -- 세 표를 읽는 SECURITY DEFINER 함수·보기가 없어야 한다(숨김 정책을 건너뛰는 길).
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('public', 'private') and p.prosecdef
           and p.prosrc ~ 'app_suborganization_(updates|status_items|timeline)([^a-z0-9_]|$)')
     or exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname in ('public', 'private') and c.relkind in ('v', 'm')
           and pg_get_viewdef(c.oid) ~ 'app_suborganization_(updates|status_items|timeline)([^a-z0-9_]|$)')
     -- 세 표를 읽는 알려진 함수는 모두 INVOKER여야 한다(호출한 사람 권한 = 숨김 정책이 거름).
     or (select count(*) from pg_proc where oid in (
           to_regprocedure('public.app_mcp_org_status(text)'), to_regprocedure('public.app_mcp_write(text,jsonb)'),
           to_regprocedure('public.app_mcp_write_undo(uuid)'),
           to_regprocedure('public.app_search_records(text,text[],integer,integer,text)'),
           to_regprocedure('private.app_record_overlap_guard()'), to_regprocedure('private.app_weekly_org_lines_guard()'),
           to_regprocedure('private.app_report_line_marks_guard()'))
         and not prosecdef) <> 7 then
    raise exception 'ORG_RECORD_TRASH_COLS_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

alter table public.app_suborganization_updates add column deleted_at timestamptz;
alter table public.app_suborganization_status_items add column deleted_at timestamptz;
alter table public.app_suborganization_timeline add column deleted_at timestamptz;

-- 화면·INVOKER 함수(authenticated)에서 휴지통 행을 숨기고, 표시 칸을 직접 채우지 못하게 한다. 좁히기만 하는 restrictive 정책이다.
create policy app_suborganization_updates_trash_hidden on public.app_suborganization_updates as restrictive for all to authenticated
  using (deleted_at is null) with check (deleted_at is null);
create policy app_suborganization_status_items_trash_hidden on public.app_suborganization_status_items as restrictive for all to authenticated
  using (deleted_at is null) with check (deleted_at is null);
create policy app_suborganization_timeline_trash_hidden on public.app_suborganization_timeline as restrictive for all to authenticated
  using (deleted_at is null) with check (deleted_at is null);

-- 적용 뒤 모양 확인(읽기만).
do $$
begin
  if (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_suborganization_updates'),
        to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
        and attname = 'deleted_at' and atttypid = 'timestamptz'::regtype and not attnotnull and not atthasdef and not attisdropped) <> 3
     or (select count(*) from pg_policy where polrelid in (to_regclass('public.app_suborganization_updates'),
        to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
        and polname like 'app_suborganization_%_trash_hidden' and not polpermissive and polcmd = '*'
        and polroles = array['authenticated'::regrole]::oid[]
        and pg_get_expr(polqual, polrelid) = '(deleted_at IS NULL)' and pg_get_expr(polwithcheck, polrelid) = '(deleted_at IS NULL)') <> 3
     or exists (select 1 from pg_class where oid in (to_regclass('public.app_suborganization_updates'),
        to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'))
        and (not relrowsecurity or relforcerowsecurity)) then
    raise exception 'ORG_RECORD_TRASH_COLS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261208100000', 'org_record_trash_cols', array['TRASH-조직기록 ①: app_suborganization_updates/status_items/timeline add deleted_at (nullable, no default) and restrictive authenticated hide policies (deleted_at is null); no functions, triggers, grants or row changes']);
commit;
