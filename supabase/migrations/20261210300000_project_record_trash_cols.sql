begin;
-- TRASH-사업기록 ①(Expand, 이슈 #3636 3단계): 사업 기록 세 표에 휴지통 칸을 먼저 더하고, 그 표를 읽는 모든 길이 휴지통 행을 거르게 한다.
--   세 표: app_business_records(사업 기록 줄) · app_project_progress_updates(사업영역 진행 기록) · app_project_workstreams(사업영역 진행상황).
-- 틀은 조직 기록 ①(20261208100000_org_record_trash_cols)과 같다. 칸과 숨김 정책만 더하고, 아직 아무도 deleted_at을 채우지 않으므로 화면·동작 변화가 없다.
-- 삭제 가로채기 트리거·app_trash_list/restore/purge의 새 종류 'project_record'·화면은 다음 PR ②에서 한다.
--  1) 칸 1개씩: deleted_at(휴지통에 넣은 시각, null 허용·기본값 없음 — 표를 다시 쓰지 않는 칸 추가). 다른 휴지통 표와 같은 이름. 평평한 목록이라 묶음 칸은 없다.
--  2) 숨김 정책(restrictive, 대상 PUBLIC = 모든 역할): using/with check 모두 deleted_at is null. 기존 허용 정책은 그대로 두고 좁히기만 한다.
--     대상을 authenticated가 아니라 PUBLIC으로 두는 까닭(TRASH4-fix, 2026-12-10 dry-run 사전 확인 멈춤): 진행상황 표(app_project_workstreams)의
--     허용 정책은 저장소 migration에 정의가 없고 운영에만 있으며 대상이 PUBLIC으로 남아 있다고 본다(docs/ed3-precheck-public-policy.md 6절, SEC-PUBLIC정책표).
--     restrictive 정책은 대상 역할에만 걸리므로 authenticated 대상으로는 'PUBLIC 대상 허용 정책 + 다른 역할' 조합을 거르지 못한다. PUBLIC 대상 restrictive는
--     모든 역할에 '휴지통 행 아님' 조건을 더할 뿐이라 권한을 넓히지 않는다(좁히기만). 기존 PUBLIC 허용 정책 자체는 이 파일에서 바꾸지 않는다(정책 ALTER는 별도 정지 지점).
--     대신 사전 확인이 그 PUBLIC 정책이 실제로 넓지 않은지 본다: 진행상황 표에만 있고, 대상이 PUBLIC 하나뿐이며, 조건식이 주인 검사 함수(auth.uid() 기반)를 쓰고
--     항상 참이 아니며, 그 표에 anon·PUBLIC 표 권한이 없어야 한다(비로그인은 표 권한 단계에서 막힘). 다른 두 표의 PUBLIC 정책·어느 표든 anon 대상 정책은 계속 멈춘다.
--     세 표를 읽는 DB 함수 8개는 모두 SECURITY INVOKER(사업 기록 지킴이·보고 표시 지킴이·Claude 연결 읽기 2·쓰기·되돌리기·겹침 검사·찾기)라 이 정책이 거른다.
--     SECURITY DEFINER로 세 표를 읽는 함수는 둘뿐이고 둘 다 내용을 내보내지 않는다:
--       private.app_workstream_in_context — 참조 검사(참/거짓만), private.app_unlink_retained_project_records — 사업 삭제 때 연결 비우기(휴지통 행도 비워야 맞음).
--     그 밖의 DEFINER 함수·보기가 운영 DB에서 세 표를 읽으면 아래 사전 확인이 멈춘다.
--  3) 서버 키(service_role)는 RLS를 건너뛴다. 세 표를 서버 키로 읽는 Edge는 drive-summary 하나(진행 기록·진행상황)라 같은 PR에서 deleted_at=is.null을 더한다.
--     그 Edge는 이 칸이 생긴 뒤에 배포한다. ai-assist·record-backup은 사용자 토큰으로 읽어 2)가 거른다. app_business_records는 service_role 표 권한이 없다.
-- anon·PUBLIC 권한·새 함수·새 트리거·행 변경 없음. 새 칸의 권한은 표 단위 기존 권한을 따른다(칸 단위 grant 없음 — 사업 기록 줄의 칸 단위 insert/update 권한에 deleted_at은 들어가지 않는다).
-- 짝 파일: docs/20261210300000_project_record_trash_cols.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_business_records, public.app_project_progress_updates, public.app_project_workstreams in share row exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210300000')
     or to_regclass('public.app_business_records') is null
     or to_regclass('public.app_project_progress_updates') is null
     or to_regclass('public.app_project_workstreams') is null
     -- 칸·정책이 아직 없어야 한다.
     or exists (select 1 from pg_attribute where attrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
         and attname = 'deleted_at' and not attisdropped)
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
         and polname in ('app_business_records_trash_hidden','app_project_progress_updates_trash_hidden','app_project_workstreams_trash_hidden'))
     -- RLS 켜짐(force 꺼짐)이고, 표마다 허용 정책이 있어야 한다(restrictive 정책은 허용 정책이 있어야 뜻이 있다).
     -- anon 대상 정책은 없어야 하고, PUBLIC 대상 정책은 진행상황 표(정의가 운영에만 있는 표)에서만, 아래 '실제로 넓지 않음' 조건을 모두 맞출 때만 받는다.
     or (select count(*) from pg_class where oid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
         and relrowsecurity and not relforcerowsecurity) <> 3
     or (select count(distinct polrelid) from pg_policy where polrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams')) and polpermissive) <> 3
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
         and 'anon'::regrole::oid = any(polroles))
     or exists (select 1 from pg_policy where polrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'))
         and 0::oid = any(polroles))
     or exists (select 1 from pg_policy where polrelid = to_regclass('public.app_project_workstreams') and 0::oid = any(polroles)
         and (polroles <> array[0::oid] or not polpermissive
              -- 명령에 맞는 조건식이 있고(select·update·delete·all은 using, insert는 with check), 항상 참이 아니며, 주인 검사 함수를 쓴다.
              or (polcmd in ('r','w','d','*') and polqual is null) or (polcmd = 'a' and polwithcheck is null)
              or lower(btrim(coalesce(pg_get_expr(polqual, polrelid), ''))) in ('true', '(true)')
              or lower(btrim(coalesce(pg_get_expr(polwithcheck, polrelid), ''))) in ('true', '(true)')
              or (polqual is not null and pg_get_expr(polqual, polrelid) !~ 'app_(can_(view|edit|manage)_space|is_workspace_owner)\(')
              or (polwithcheck is not null and pg_get_expr(polwithcheck, polrelid) !~ 'app_(can_(view|edit|manage)_space|is_workspace_owner)\(')))
     -- PUBLIC 정책이 있을 수 있는 진행상황 표에는 anon·PUBLIC 표 권한이 없어야 한다(비로그인은 표 권한 단계에서 막힌다).
     or exists (select 1 from pg_class where oid = to_regclass('public.app_project_workstreams') and coalesce(relacl::text ~ '(^|[{,])(anon)?=', false))
     -- 세 표를 읽는 SECURITY DEFINER 함수는 내용을 내보내지 않는 알려진 둘뿐이어야 하고, 보기(view)는 없어야 한다.
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('public', 'private') and p.prosecdef
           and p.prosrc ~ 'app_(business_records|project_progress_updates|project_workstreams)([^a-z0-9_]|$)'
           and p.oid not in (to_regprocedure('private.app_workstream_in_context(uuid,uuid,uuid)'),to_regprocedure('private.app_unlink_retained_project_records()')))
     or exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname in ('public', 'private') and c.relkind in ('v', 'm')
           and pg_get_viewdef(c.oid) ~ 'app_(business_records|project_progress_updates|project_workstreams)([^a-z0-9_]|$)')
     -- 세 표를 읽는 알려진 함수 8개는 모두 INVOKER여야 한다(호출한 사람 권한 = 숨김 정책이 거름).
     or (select count(*) from pg_proc where oid in (to_regprocedure('private.app_business_records_guard()'),to_regprocedure('private.app_report_line_marks_guard()'),to_regprocedure('public.app_mcp_business_reports(date,date,text)'),to_regprocedure('public.app_mcp_write(text,jsonb)'),to_regprocedure('public.app_mcp_write_undo(uuid)'),to_regprocedure('private.app_record_overlap_guard()'),to_regprocedure('public.app_mcp_project_status(text)'),to_regprocedure('public.app_search_records(text,text[],integer,integer,text)'))
         and not prosecdef) <> 8 then
    raise exception 'PROJECT_RECORD_TRASH_COLS_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

alter table public.app_business_records add column deleted_at timestamptz;
alter table public.app_project_progress_updates add column deleted_at timestamptz;
alter table public.app_project_workstreams add column deleted_at timestamptz;

-- 화면·INVOKER 함수(authenticated, 그리고 PUBLIC 대상 허용 정책을 타는 모든 역할)에서 휴지통 행을 숨기고, 표시 칸을 직접 채우지 못하게 한다. 좁히기만 하는 restrictive 정책이다.
create policy app_business_records_trash_hidden on public.app_business_records as restrictive for all to public
  using (deleted_at is null) with check (deleted_at is null);
create policy app_project_progress_updates_trash_hidden on public.app_project_progress_updates as restrictive for all to public
  using (deleted_at is null) with check (deleted_at is null);
create policy app_project_workstreams_trash_hidden on public.app_project_workstreams as restrictive for all to public
  using (deleted_at is null) with check (deleted_at is null);

-- 적용 뒤 모양 확인(읽기만).
do $$
begin
  if (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
        and attname = 'deleted_at' and atttypid = 'timestamptz'::regtype and not attnotnull and not atthasdef and attacl is null and not attisdropped) <> 3
     or (select count(*) from pg_policy where polrelid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
        and polname in ('app_business_records_trash_hidden','app_project_progress_updates_trash_hidden','app_project_workstreams_trash_hidden') and not polpermissive and polcmd = '*'
        and polroles = array[0::oid]
        and pg_get_expr(polqual, polrelid) = '(deleted_at IS NULL)' and pg_get_expr(polwithcheck, polrelid) = '(deleted_at IS NULL)') <> 3
     or exists (select 1 from pg_class where oid in (to_regclass('public.app_business_records'),to_regclass('public.app_project_progress_updates'),to_regclass('public.app_project_workstreams'))
        and (not relrowsecurity or relforcerowsecurity)) then
    raise exception 'PROJECT_RECORD_TRASH_COLS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261210300000', 'project_record_trash_cols', array['TRASH-사업기록 ①: app_business_records/app_project_progress_updates/app_project_workstreams add deleted_at (nullable, no default) and restrictive hide policies for PUBLIC (all roles; deleted_at is null); no functions, triggers, grants or row changes']);
commit;
