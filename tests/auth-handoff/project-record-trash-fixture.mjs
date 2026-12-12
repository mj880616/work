// Synthetic shapes for the TRASH-사업기록 ② DB test (20261212003000_project_record_trash_db). No production connection, no real names or record text.
// 앞 단계 ①(20261210300000)이 기대하는 모양(진행상황·진행 기록 표, 세 표를 읽는 함수 모양) 위에, 이번 파일이 바꾸는 함수 4개의
// "바로 앞 원문"(저장소 마지막 정의 20261208200000)을 그대로 잘라 만든다(운영과 같은 본문이라야 migration 사전 확인의 본문 해시가 맞는다).
import {sliceFunction} from './org-record-trash-fixture.mjs';
import {PROJECT_A,PROJECT_B} from './basket4-fixture.mjs';

export const pid = n => `2c000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const previousFunctions = () => ['public.app_trash_list', 'public.app_trash_restore', 'public.app_trash_purge', 'public.app_mcp_write_undo']
  .map(name => sliceFunction('supabase/migrations/20261208200000_org_record_trash_db.sql', name)).join('\n');

// 진행상황·진행 기록: 운영처럼 사업(공간) 소유자 허용 정책·표 단위 권한(운영에만 있는 정책을 같은 뜻으로 흉내 — ① 시험과 같은 모양). 이름·내용은 가짜.
// 사업영역 표에는 휴지통 함수가 쓰는 칸(이름·deleted_at)이 org-record-trash-fixture의 orgShapes로 이미 더해져 있다.
export const projectTables = `
  grant select on public.app_spaces to authenticated; alter table public.app_spaces enable row level security;
  create policy synthetic_owner on public.app_spaces for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create table public.app_project_workstreams(id uuid primary key, project_id uuid not null references public.app_spaces(id) on delete cascade,
    title text not null, phase text, sort_order int not null default 0);
  create table public.app_project_progress_updates(id uuid primary key, project_id uuid not null references public.app_spaces(id) on delete cascade,
    workstream_id uuid references public.app_project_workstreams(id) on delete set null, effective_on date not null default current_date, summary text not null);
  ${['app_project_workstreams', 'app_project_progress_updates'].map(t => `
  alter table public.${t} enable row level security;
  revoke all on public.${t} from public, anon, authenticated, service_role;
  grant select, insert, update, delete on public.${t} to authenticated, service_role;`).join('')}
  create policy synthetic_space_owner_write on public.app_project_progress_updates for all to authenticated
    using (exists (select 1 from public.app_spaces s where s.id = project_id and private.app_is_workspace_owner(s.workspace_id)))
    with check (exists (select 1 from public.app_spaces s where s.id = project_id and private.app_is_workspace_owner(s.workspace_id)));
  create function private.app_can_view_space(p_space uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $f$
    select coalesce((select private.app_is_workspace_owner(s.workspace_id) from public.app_spaces s where s.id = p_space), false) $f$;
  create function private.app_can_edit_space(p_space uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $f$
    select coalesce((select private.app_is_workspace_owner(s.workspace_id) from public.app_spaces s where s.id = p_space), false) $f$;
  revoke all on function private.app_can_view_space(uuid), private.app_can_edit_space(uuid) from public, anon;
  grant execute on function private.app_can_view_space(uuid), private.app_can_edit_space(uuid) to authenticated;
  create policy synthetic_ws_select on public.app_project_workstreams for select using (private.app_can_view_space(project_id));
  create policy synthetic_ws_insert on public.app_project_workstreams for insert with check (private.app_can_edit_space(project_id));
  create policy synthetic_ws_update on public.app_project_workstreams for update using (private.app_can_edit_space(project_id)) with check (private.app_can_edit_space(project_id));
  create policy synthetic_ws_delete on public.app_project_workstreams for delete using (private.app_can_edit_space(project_id));
  update public.app_spaces set name = '가상 사업' where id = '${PROJECT_A}';
  update public.app_spaces set name = '남의 가상 사업' where id = '${PROJECT_B}';
  insert into public.app_project_workstreams(id, project_id, title) values ('${pid(1)}', '${PROJECT_A}', '합성 진행상황'), ('${pid(2)}', '${PROJECT_A}', '합성 진행상황 둘'), ('${pid(3)}', '${PROJECT_B}', '남의 진행상황');
  insert into public.app_project_progress_updates(id, project_id, workstream_id, summary, effective_on) values
    ('${pid(11)}', '${PROJECT_A}', '${pid(1)}', '합성   진행 기록', '2026-12-01'), ('${pid(12)}', '${PROJECT_A}', null, '합성 진행 기록 둘', '2026-12-02'),
    ('${pid(13)}', '${PROJECT_B}', null, '남의 진행 기록', '2026-12-03');`;

// 앞 단계 ①이 사전 확인에서 요구하는 읽기 함수 중 이 시험 틀에 원문이 없는 것은 같은 서명·같은 권한 모양으로만 둔다.
// (사업 기록 지킴이·보고 표시 지킴이는 진짜 migration, Claude 되돌리기는 위 previousFunctions가 진짜 원문으로 만든다.
//  app_mcp_write·app_search_records·겹침 검사는 org-record-trash-fixture의 readerShapes가 만든다.)
export const readerShapes = `
  create function public.app_mcp_business_reports(p_from date default null, p_to date default null, p_project text default null) returns jsonb language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_business_records)) $f$;
  create function public.app_mcp_project_status(p_project text default null) returns jsonb language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.jsonb_build_object('workstreams', (select count(*) from public.app_project_workstreams), 'progress', (select count(*) from public.app_project_progress_updates)) $f$;
  create function private.app_workstream_in_context(p_workstream uuid, p_project uuid, p_workspace uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $f$
    select p_workstream is null or exists (select 1 from public.app_project_workstreams w where w.id = p_workstream and w.project_id = p_project) $f$;
  create function private.app_unlink_retained_project_records() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $f$
    begin perform 1 from public.app_project_workstreams w where w.project_id = old.id; return old; end $f$;
  revoke all on function public.app_mcp_business_reports(date,date,text), public.app_mcp_project_status(text) from public, anon, service_role;
  grant execute on function public.app_mcp_business_reports(date,date,text), public.app_mcp_project_status(text) to authenticated;
  revoke all on function private.app_workstream_in_context(uuid,uuid,uuid), private.app_unlink_retained_project_records() from public, anon, authenticated, service_role;`;
