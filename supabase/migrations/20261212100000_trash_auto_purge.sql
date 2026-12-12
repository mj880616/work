begin;
-- TRASH-30일자동비우기(이슈 #3636 '30일 자동 비우기', 설계 docs/design/trash-standard.md 6-3절): 앱 서버 휴지통(deleted_at)에 들어간 지
-- 30일이 지난 것을 하루 한 번 저절로 영구 삭제한다.
-- 하는 것:
--  1) 함수 private.app_trash_auto_purge() 하나. SECURITY DEFINER·search_path ''·어떤 API 역할에도 실행권 없음(예약 전용 — 예약은 함수 주인으로 돈다).
--     종류마다 deleted_at < now() - 30일인 휴지통 행만, 한 번에 종류마다 500개까지(나머지는 다음 날) 지운다. 지운 개수만 돌려준다(이름·내용·작업공간 없음).
--     지우기는 사람이 휴지통에서 [영구 삭제]를 누를 때(public.app_trash_purge)와 같은 길이다: 이미 휴지통 행이라 삭제 가로채기 트리거
--     (<표>_a_trash_before_delete, 본문 첫 줄 `if old.deleted_at is not null ... then return old`)가 실제 삭제를 통과시키고, 딸린 행은 외래키대로 지워진다.
--     종류(운영에 적용된 휴지통만): 사업영역(app_spaces) · 담당조직(app_suborganizations) · 사업 보고(app_meetings) · 업무 자료 폴더(app_library_folders)
--       · 노트·잊지 말기(app_notes) · 공유 페이지(app_share_pages) · 조직 기록 세 표(app_suborganization_updates·_status_items·_timeline)
--       · 사업 기록 세 표(app_business_records·app_project_progress_updates·app_project_workstreams — 사업 기록 휴지통 ② 20261212003000, 먼저 적용).
--     묶음(사업영역·자료 폴더)은 뿌리 행(deleted_root_id = id)의 날짜만 본다. 사업영역은 뿌리를 지우면 하위가 외래키 cascade로 함께 지워진다.
--       자료 폴더는 같은 묶음의 하위 폴더를 깊은 것부터 지운 뒤 뿌리를 지운다(지금의 폴더 지우기 lift 트리거가 안의 자료 연결을 한 단 위로 올린다 —
--       자료 원본·Drive 파일은 그대로, 묶음 밖의 더 오래된 휴지통 폴더는 지우지 않고 올라가기만 한다).
--     건너뛰는 것: 공유 페이지에 사진 기록(app_share_page_media)이 남은 것(사진 파일은 서버 함수 share-page-media가 먼저 지워야 한다 —
--       app_trash_purge('share_page')의 TRASH_SHARE_PAGE_FILES와 같은 조건), 묶음의 하위 행(뿌리와 함께 지워짐).
--     넣지 않은 것: 자료실 자료(document — 아직 앱 휴지통이 없다. 생기면 Drive 휴지통이 필요해 Edge 예약으로 따로).
--     그래서 앱 휴지통 화면에 보이는 모든 종류가 30일 뒤 저절로 비워진다(화면 안내 '30일 지나면 저절로 삭제돼요'와 같음).
--  2) 예약 하나 'web2_trash_auto_purge'(UTC '27 19 * * *' = 서울 04:27, 다른 예약 web2_cron_history_trim 03:43·web2_feed_* 7·22분과 겹치지 않음),
--     명령 = select private.app_trash_auto_purge() 한 줄.
--     같은 이름 다시 등록: pg_cron의 cron.unschedule은 이름이 없으면 오류를 내므로 첫 적용에 쓸 수 없고(조건부 unschedule은 DO 안이라 승인형 workflow가 거절),
--     cron.schedule은 같은 이름이 있으면 그 예약을 바꿔 쓴다. 이 파일은 같은 이름 예약이 이미 있으면 바꾸지 않고 멈춘다(사전 확인).
-- 안 하는 것: 표·칸·정책·RLS·표 권한·기존 함수·기존 트리거·다른 예약 변경, anon·PUBLIC 권한, 확장 켜기·끄기, rtw 객체.
-- 사전 조건이 다르면(바꾸려는 대상·삭제 가로채기 트리거 본문·lift 본문·예약 환경) 아무것도 바꾸지 않고 멈춘다.
-- 짝: docs/20261212100000_trash_auto_purge.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212100000')
     -- 조직 기록 휴지통 ②·사업 기록 휴지통 ②가 적용돼 있어야 한다(대상 종류 org_record·project_record).
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261208200000' and name = 'org_record_trash_db') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261212003000' and name = 'project_record_trash_db') <> 1
     -- 이번에 만들 것이 아직 없어야 한다.
     or to_regprocedure('private.app_trash_auto_purge()') is not null
     or to_regprocedure('cron.schedule(text,text,text)') is null
     or to_regclass('cron.job') is null
     or coalesce(current_setting('cron.timezone', true), '') not in ('GMT', 'UTC', 'Etc/UTC')
     or exists (select 1 from cron.job where jobname = 'web2_trash_auto_purge')
     -- 휴지통 칸: 12개 표의 deleted_at, 묶음 두 표의 deleted_root_id, 사진 기록 표의 page_id.
     or (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_spaces'), to_regclass('public.app_suborganizations'),
         to_regclass('public.app_meetings'), to_regclass('public.app_library_folders'), to_regclass('public.app_notes'), to_regclass('public.app_share_pages'),
         to_regclass('public.app_suborganization_updates'), to_regclass('public.app_suborganization_status_items'), to_regclass('public.app_suborganization_timeline'),
         to_regclass('public.app_business_records'), to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
         and attname = 'deleted_at' and atttypid = 'timestamptz'::regtype and not attisdropped) <> 12
     or (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_spaces'), to_regclass('public.app_library_folders'))
         and attname = 'deleted_root_id' and atttypid = 'uuid'::regtype and not attisdropped) <> 2
     or (select count(*) from pg_attribute where attrelid in (to_regclass('public.app_spaces'), to_regclass('public.app_library_folders'))
         and attname in ('parent_id', 'workspace_id') and atttypid = 'uuid'::regtype and not attisdropped) <> 4
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_share_page_media') and attname = 'page_id' and not attisdropped) <> 1
     -- 삭제 가로채기 트리거 12개(조직 기록·사업 기록은 각각 세 표)가 그 표에 켜져 있고(BEFORE DELETE FOR EACH ROW), 함수 본문이 저장소 마지막 원문 그대로다(이미 휴지통 행은 통과).
     or (select count(*) from pg_trigger t join pg_proc p on p.oid = t.tgfoid
         where t.tgenabled = 'O' and (t.tgtype::integer & 11) = 11 and p.prosecdef and p.proconfig = array['search_path=""']
           and ((t.tgrelid = to_regclass('public.app_spaces') and t.tgname = 'app_spaces_a_trash_before_delete'
                 and p.oid = to_regprocedure('private.app_trash_space_before_delete()') and pg_catalog.md5(p.prosrc) = 'd2daa1ee70e63eebced078b04081d220')
             or (t.tgrelid = to_regclass('public.app_suborganizations') and t.tgname = 'app_suborganizations_a_trash_before_delete'
                 and p.oid = to_regprocedure('private.app_trash_org_before_delete()') and pg_catalog.md5(p.prosrc) = '71323189e2b93a11c30598a34f1988b8')
             or (t.tgrelid = to_regclass('public.app_meetings') and t.tgname = 'app_meetings_a_trash_before_delete'
                 and p.oid = to_regprocedure('private.app_trash_report_before_delete()') and pg_catalog.md5(p.prosrc) = '4635231874e06957fb17c543f576c2a9')
             or (t.tgrelid = to_regclass('public.app_library_folders') and t.tgname = 'app_library_folders_a_trash_before_delete'
                 and p.oid = to_regprocedure('private.app_trash_library_folder_before_delete()') and pg_catalog.md5(p.prosrc) = '286573f7efa657275d0160a6cfec7b3f')
             or (t.tgrelid = to_regclass('public.app_notes') and t.tgname = 'app_notes_a_trash_before_delete'
                 and p.oid = to_regprocedure('private.app_trash_note_before_delete()') and pg_catalog.md5(p.prosrc) = '07f8d3e314a94de60c3119392fe737c8')
             or (t.tgrelid = to_regclass('public.app_share_pages') and t.tgname = 'app_share_pages_a_trash_before_delete'
                 and p.oid = to_regprocedure('private.app_trash_share_page_before_delete()') and pg_catalog.md5(p.prosrc) = '61aada1515ae4d6d9c31f425cda0d0e9')
             or (t.tgrelid in (to_regclass('public.app_suborganization_updates'), to_regclass('public.app_suborganization_status_items'),
                   to_regclass('public.app_suborganization_timeline'))
                 and t.tgname in ('app_suborganization_updates_a_trash_before_delete', 'app_suborganization_status_items_a_trash_before_delete',
                   'app_suborganization_timeline_a_trash_before_delete')
                 and p.oid = to_regprocedure('private.app_trash_org_record_before_delete()') and pg_catalog.md5(p.prosrc) = '39a8345c6faed068cbff08405d0f5258')
             or (t.tgrelid in (to_regclass('public.app_business_records'), to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
                 and t.tgname in ('app_business_records_a_trash_before_delete', 'app_project_progress_updates_a_trash_before_delete',
                   'app_project_workstreams_a_trash_before_delete')
                 and p.oid = to_regprocedure('private.app_trash_project_record_before_delete()') and pg_catalog.md5(p.prosrc) = '5410f86e7bcd17c001383515072c826a'))) <> 12
     -- 자료 폴더 지우기의 lift 트리거(안의 것을 한 단 위로)가 저장소 마지막 원문 그대로다.
     or (select count(*) from pg_trigger t join pg_proc p on p.oid = t.tgfoid
         where t.tgrelid = to_regclass('public.app_library_folders') and t.tgname = 'app_library_folders_lift_on_delete' and t.tgenabled = 'O'
           and p.oid = to_regprocedure('private.app_library_folder_lift()') and pg_catalog.md5(p.prosrc) = '7f19d33fb581fe5dec4483c38ce14ec2') <> 1
     -- 적용하는 역할이 12개 표의 소유자이거나 RLS를 건너뛴다(함수 주인이 되어 휴지통 행을 지운다).
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid in (to_regclass('public.app_spaces'), to_regclass('public.app_suborganizations'), to_regclass('public.app_meetings'),
           to_regclass('public.app_library_folders'), to_regclass('public.app_notes'), to_regclass('public.app_share_pages'),
           to_regclass('public.app_suborganization_updates'), to_regclass('public.app_suborganization_status_items'),
           to_regclass('public.app_suborganization_timeline'), to_regclass('public.app_business_records'),
           to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))) <> 12 then
    raise exception 'TRASH_AUTO_PURGE_PREREQUISITE_CHANGED: schema, trash triggers or pg_cron differ; stop';
  end if;
end
$$;

-- 30일 지난 휴지통 비우기. 예약 전용(실행권 없음). 날짜로만 고르고, 지운 개수만 돌려준다.
-- 종류를 더할 때는 아래 한 묶음(고르기 500개 → 줄마다 휴지통 행만 지우기)을 같은 모양으로 더한다.
create function private.app_trash_auto_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cut timestamptz := pg_catalog.now() - interval '30 days';
  v_total integer := 0;
  v_n integer;
  r record;
  c record;
begin
  -- 사업영역: 묶음 뿌리만. 하위는 외래키 cascade로 함께(트리거 깊이 2 — 가로채기 통과). 연결 해제 트리거는 지금의 영구 삭제와 같이 돈다.
  for r in select s.id from public.app_spaces s
            where s.deleted_at is not null and s.deleted_at < v_cut and s.deleted_root_id = s.id
            order by s.deleted_at, s.id limit 500 loop
    delete from public.app_spaces s where s.id = r.id and s.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 담당조직.
  for r in select o.id from public.app_suborganizations o
            where o.deleted_at is not null and o.deleted_at < v_cut
            order by o.deleted_at, o.id limit 500 loop
    delete from public.app_suborganizations o where o.id = r.id and o.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 사업 보고.
  for r in select m.id from public.app_meetings m
            where m.deleted_at is not null and m.deleted_at < v_cut
            order by m.deleted_at, m.id limit 500 loop
    delete from public.app_meetings m where m.id = r.id and m.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 업무 자료 폴더: 묶음 뿌리만 고른다. 같은 묶음의 하위 폴더를 깊은 것부터 하나씩 지운 뒤(한 번에 한 폴더 — lift가 같은 트리를 고친다) 뿌리를 지운다.
  -- 폴더 옮기기·휴지통 넣기와 겹치지 않게 그 작업공간의 폴더 잠금을 먼저 잡는다(app_trash_purge와 같은 잠금).
  for r in select f.id, f.workspace_id from public.app_library_folders f
            where f.deleted_at is not null and f.deleted_at < v_cut and f.deleted_root_id = f.id
            order by f.deleted_at, f.id limit 500 loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_library_folders_tree:' || r.workspace_id::text, 0));
    for c in
      with recursive tree(id, lvl, path) as (
        select r.id, 0, array[r.id]
        union all
        select f.id, t.lvl + 1, t.path || f.id
        from public.app_library_folders f join tree t on f.parent_id = t.id
        where f.deleted_root_id = r.id and f.deleted_at is not null and f.id <> all (t.path) and t.lvl < 101
      )
      select tree.id from tree where tree.id <> r.id order by tree.lvl desc, tree.id loop
      delete from public.app_library_folders f where f.id = c.id and f.deleted_at is not null and f.deleted_root_id = r.id;
    end loop;
    delete from public.app_library_folders f where f.id = r.id and f.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 노트·잊지 말기(휴지통 행은 basket·note 종류뿐). 연결 표는 cascade로 함께. Drive 파일은 건드리지 않는다.
  for r in select n.id from public.app_notes n
            where n.deleted_at is not null and n.deleted_at < v_cut
            order by n.deleted_at, n.id limit 500 loop
    delete from public.app_notes n where n.id = r.id and n.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 공유 페이지: 사진 기록이 남은 것은 건너뛴다(파일은 서버 함수가 먼저 지워야 한다). 링크·사진 기록은 cascade.
  for r in select g.id from public.app_share_pages g
            where g.deleted_at is not null and g.deleted_at < v_cut
              and not exists (select 1 from public.app_share_page_media m where m.page_id = g.id)
            order by g.deleted_at, g.id limit 500 loop
    delete from public.app_share_pages g where g.id = r.id and g.deleted_at is not null
      and not exists (select 1 from public.app_share_page_media m where m.page_id = g.id);
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 조직 기록 세 표(종류 org_record). 조직이 휴지통이어도 기록은 자기 날짜로 본다(조직이 지워지면 cascade로 함께).
  for r in select u.id from public.app_suborganization_updates u
            where u.deleted_at is not null and u.deleted_at < v_cut
            order by u.deleted_at, u.id limit 500 loop
    delete from public.app_suborganization_updates u where u.id = r.id and u.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  for r in select s.id from public.app_suborganization_status_items s
            where s.deleted_at is not null and s.deleted_at < v_cut
            order by s.deleted_at, s.id limit 500 loop
    delete from public.app_suborganization_status_items s where s.id = r.id and s.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  for r in select t.id from public.app_suborganization_timeline t
            where t.deleted_at is not null and t.deleted_at < v_cut
            order by t.deleted_at, t.id limit 500 loop
    delete from public.app_suborganization_timeline t where t.id = r.id and t.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- 사업 기록 세 표(종류 project_record: 사업 기록 줄·진행 기록·진행상황). 사업영역이 휴지통이어도 기록은 자기 날짜로 본다(사업영역이 지워지면 cascade로 함께).
  -- 진행상황을 지우면 거기 달린 진행 기록의 연결 칸은 외래키대로 비워진다(사람이 [영구 삭제]를 누를 때와 같음).
  for r in select b.id from public.app_business_records b
            where b.deleted_at is not null and b.deleted_at < v_cut
            order by b.deleted_at, b.id limit 500 loop
    delete from public.app_business_records b where b.id = r.id and b.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  for r in select u.id from public.app_project_progress_updates u
            where u.deleted_at is not null and u.deleted_at < v_cut
            order by u.deleted_at, u.id limit 500 loop
    delete from public.app_project_progress_updates u where u.id = r.id and u.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  for r in select w.id from public.app_project_workstreams w
            where w.deleted_at is not null and w.deleted_at < v_cut
            order by w.deleted_at, w.id limit 500 loop
    delete from public.app_project_workstreams w where w.id = r.id and w.deleted_at is not null;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  return v_total;
end
$$;
revoke all on function private.app_trash_auto_purge() from public, anon, authenticated, service_role;

select cron.schedule('web2_trash_auto_purge', '27 19 * * *', $cmd$select private.app_trash_auto_purge()$cmd$);

-- 적용 뒤 모양 확인(읽기만).
do $$
begin
  if (select count(*) from pg_proc where oid = to_regprocedure('private.app_trash_auto_purge()') and prosecdef
        and proconfig = array['search_path=""'] and coalesce(proacl::text, '') !~ '(^|[{,])=') <> 1
     or has_function_privilege('anon', 'private.app_trash_auto_purge()', 'execute')
     or has_function_privilege('authenticated', 'private.app_trash_auto_purge()', 'execute')
     or has_function_privilege('service_role', 'private.app_trash_auto_purge()', 'execute')
     or (select count(*) from cron.job where jobname = 'web2_trash_auto_purge') <> 1
     or not exists (select 1 from cron.job where jobname = 'web2_trash_auto_purge' and schedule = '27 19 * * *' and active
                      and command = $cmd$select private.app_trash_auto_purge()$cmd$) then
    raise exception 'TRASH_AUTO_PURGE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212100000', 'trash_auto_purge', array['TRASH auto purge (issue 3636): SECURITY DEFINER private.app_trash_auto_purge() with empty search_path and no execute grant for any API role; deletes app trash rows (deleted_at older than 30 days, up to 500 per kind) of project groups (root only, children by cascade), organizations, reports, library folder groups (members deepest first then root), notes, share pages without media rows, org records (three tables) and project records (three tables: business records, progress updates, workstreams), through the existing trash triggers like app_trash_purge; returns a count only; pg_cron job web2_trash_auto_purge daily 19:27 UTC (04:27 KST) calling it; stop if a job with that name exists; no table, column, policy, privilege, trigger, existing function or other job change']);
commit;
