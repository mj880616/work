// Synthetic shapes for the TRASH-조직기록 ② DB test (20261208200000_org_record_trash_db). No production connection, no real names or record text.
// 앞 단계 ①(20261208100000)이 기대하는 모양 위에, 이번 파일이 바꾸는 함수 4개의 "바로 앞 원문"을 저장소 migration에서 그대로 잘라 만든다
// (운영과 같은 본문이라야 migration 사전 확인의 본문 해시가 맞는다).
import {readFileSync} from 'node:fs';
import {ORG_A,ORG_B,WS_A,OWNER} from './basket4-fixture.mjs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
export const tid = n => `2b000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ORG_A2 = '23000000-0000-4000-8000-0000000000a2';

// create or replace function <name>(… 부터 그 함수의 grant execute … to authenticated; 줄까지(revoke·grant 포함) 그대로.
export function sliceFunction(path, name) {
  const sql = read(path);
  const start = sql.indexOf(`create or replace function ${name}(`);
  if (start < 0) throw new Error(`${name} not found in ${path}`);
  const grant = sql.indexOf(`grant execute on function ${name}(`, start);
  const end = sql.indexOf('\n', grant);
  return sql.slice(start, end + 1);
}
export const previousFunctions = () => [
  sliceFunction('supabase/migrations/20261027050000_trash_share_pages_db.sql', 'public.app_trash_list'),
  sliceFunction('supabase/migrations/20261028113000_library_folder_depth_100.sql', 'public.app_trash_restore'),
  sliceFunction('supabase/migrations/20261027050000_trash_share_pages_db.sql', 'public.app_trash_purge'),
  sliceFunction('supabase/migrations/20261128120000_mcp_claude_attach.sql', 'public.app_mcp_write_undo'),
].join('\n');

// 담당조직 휴지통(운영의 앞 단계 모양): deleted_at + restrictive 숨김 정책. 휴지통 함수가 %rowtype으로 쓰는 표(사업영역·자료실 폴더)는 칸만.
// Claude 연결 기록 표(되돌리기 함수가 읽음)는 주인만 읽고 고치는 모양. 이름·글은 모두 가짜.
export const orgShapes = `
  create function auth.jwt() returns jsonb language sql stable
    as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
  alter table public.app_suborganizations add column deleted_at timestamptz;
  create policy app_suborganizations_trash_hidden on public.app_suborganizations as restrictive for all to authenticated
    using (deleted_at is null) with check (deleted_at is null);
  alter table public.app_spaces add column name text, add column parent_id uuid, add column deleted_at timestamptz, add column deleted_root_id uuid;
  create table public.app_library_folders(id uuid primary key, workspace_id uuid not null, name text, project_id uuid, parent_id uuid,
    deleted_at timestamptz, deleted_root_id uuid);
  alter table public.app_library_folders enable row level security;
  create table public.app_mcp_write_log(id uuid primary key, workspace_id uuid not null, tool text, kind text not null, action text not null,
    target_id uuid, after_version timestamptz, undone_at timestamptz, called_at timestamptz not null default now());
  create table public.app_mcp_write_before(log_id uuid primary key references public.app_mcp_write_log(id) on delete cascade, vals jsonb);
  ${['app_mcp_write_log', 'app_mcp_write_before'].map(t => `
  alter table public.${t} enable row level security;
  revoke all on public.${t} from public, anon, authenticated, service_role;`).join('')}
  grant select, update on public.app_mcp_write_log to authenticated;
  grant select on public.app_mcp_write_before to authenticated;
  create policy synthetic_owner on public.app_mcp_write_log for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy synthetic_owner on public.app_mcp_write_before for select to authenticated
    using (exists (select 1 from public.app_mcp_write_log l where l.id = log_id and private.app_is_workspace_owner(l.workspace_id)));
  create table public.app_suborganization_status_items(id uuid primary key, organization_id uuid not null references public.app_suborganizations(id) on delete cascade,
    title text not null, body text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  create table public.app_suborganization_timeline(id uuid primary key, organization_id uuid not null references public.app_suborganizations(id) on delete cascade,
    title text not null, summary text, event_date date, event_year text, created_at timestamptz not null default now());
  ${['app_suborganization_status_items', 'app_suborganization_timeline'].map(t => `
  alter table public.${t} enable row level security;
  revoke all on public.${t} from public, anon, authenticated, service_role;
  grant select, insert, update, delete on public.${t} to authenticated, service_role;
  create policy task12a_owner_all on public.${t} for all to authenticated
    using (private.app_is_owner_organization(organization_id)) with check (private.app_is_owner_organization(organization_id));`).join('')}
  grant select on public.app_suborganization_updates to service_role;
  insert into public.app_suborganizations(id, workspace_id, name) values ('${ORG_A2}', '${WS_A}', '가상지부 둘');
  update public.app_suborganizations set name = '가상지부' where id = '${ORG_A}';
  update public.app_suborganizations set name = '남의 가상지부' where id = '${ORG_B}';
  insert into public.app_suborganization_status_items(id, organization_id, title, body) values
    ('${tid(1)}', '${ORG_A}', '합성 메모 제목', '합성 메모   본문'), ('${tid(2)}', '${ORG_A}', '합성 메모 둘', null), ('${tid(3)}', '${ORG_B}', '남의 메모', '남의 본문');
  insert into public.app_suborganization_timeline(id, organization_id, title, summary, event_date, event_year) values
    ('${tid(11)}', '${ORG_A}', '합성 사건', '합성 사건 요약', '2026-11-02', '2026'), ('${tid(12)}', '${ORG_A}', '합성 사건 둘', null, null, '2025'),
    ('${tid(13)}', '${ORG_B}', '남의 사건', null, null, '2026');
  insert into public.app_suborganization_updates(id, workspace_id, organization_id, raw_text, occurred_at) values
    ('${tid(21)}', '${WS_A}', '${ORG_A2}', '둘째 조직 합성 기록', '2026-11-04T12:00:00+09:00');`;

// 앞 단계 ①이 사전 확인에서 요구하는 읽기 함수 중 이 시험 틀에 원문이 없는 넷은 같은 서명·INVOKER 모양으로만 둔다.
// (보고 표시 지킴이는 진짜 migration 20261109100000, Claude 되돌리기는 위 previousFunctions가 진짜 원문으로 만든다.)
export const readerShapes = `
  create function public.app_mcp_org_status(p_organization text default null) returns jsonb language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_suborganization_updates)) $f$;
  create function public.app_mcp_write(p_tool text, p_args jsonb) returns jsonb language sql security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_suborganization_updates)) $f$;
  create function public.app_search_records(p_query text, p_kinds text[], p_per_kind integer, p_offset integer, p_kind text) returns jsonb
    language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_suborganization_timeline)) $f$;
  create function private.app_record_overlap_guard() returns trigger language plpgsql security invoker set search_path = '' as $f$
    begin perform 1 from public.app_suborganization_updates limit 1; return new; end $f$;
  create function private.app_weekly_org_lines_guard() returns trigger language plpgsql security invoker set search_path = '' as $f$
    begin perform 1 from public.app_suborganization_updates limit 1; return new; end $f$;
  revoke all on function public.app_mcp_org_status(text), public.app_mcp_write(text,jsonb),
    public.app_search_records(text,text[],integer,integer,text) from public, anon, service_role;
  grant execute on function public.app_mcp_org_status(text), public.app_mcp_write(text,jsonb),
    public.app_search_records(text,text[],integer,integer,text) to authenticated;
  revoke all on function private.app_record_overlap_guard(), private.app_weekly_org_lines_guard() from public, anon, authenticated, service_role;`;

export {OWNER};
