// TRASH-30일자동비우기(20261212100000_trash_auto_purge) 시험의 바탕 schema(합성, 운영 자료 없음). trash-auto-purge-db.test.mjs에서 옮겨 왔고,
// 그 migration 위에 올라가는 다음 휴지통(저장한 글 reading-trash-db.test.mjs)도 같은 바탕을 쓴다. pg 없이 SQL 글 목록만 돌려준다.
// 시험 PostgreSQL에는 pg_cron이 없다 → 같은 이름·같은 모양의 가짜 cron 스키마(cron-history-trim-db.test.mjs와 같음).
// 휴지통 여덟 종류의 삭제 가로채기 트리거(사업 기록 ①②는 진짜 migration)·자료 폴더 lift는 저장소 migration 원문을 그대로 잘라 만든다(운영과 같은 본문이라야 사전 확인의 본문 해시가 맞는다).
import {readFileSync} from 'node:fs';
import {fixture} from './basket4-fixture.mjs';
import {prerequisites} from './record-one-fixture.mjs';
import {orgShapes,readerShapes,previousFunctions} from './org-record-trash-fixture.mjs';
import {projectTables,readerShapes as projectReaderShapes} from './project-record-trash-fixture.mjs';
const readSync=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
export const cronSetup=`
  create schema cron;
  create table cron.job(jobid bigserial primary key, schedule text not null, command text not null, nodename text default 'localhost', nodeport int default 5432,
    database text default current_database(), username text default current_user, active boolean default true, jobname text unique);
  create table cron.job_run_details(jobid bigint, runid bigserial primary key, job_pid int, database text, username text, command text,
    status text, return_message text, start_time timestamptz, end_time timestamptz);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as
    $f$ insert into cron.job(jobname,schedule,command) values(job_name,schedule,command)
        on conflict (jobname) do update set schedule=excluded.schedule, command=excluded.command returning jobid $f$;
  create function cron.unschedule(job_name text) returns boolean language plpgsql as
    $f$ begin delete from cron.job where jobname=job_name; if not found then raise exception 'could not find valid entry for job %', job_name; end if; return true; end $f$;
  select cron.schedule('web2_feed_tick','* * * * *','select 1');
  select cron.schedule('web2_cron_history_trim','43 18 * * *',$c$delete from cron.job_run_details where end_time < now() - interval '3 days'$c$);`;

// 저장소 migration에서 함수 하나(create [or replace] function … 부터 그 함수의 revoke 줄까지)를 그대로 자른다.
function fn(file,qualified){
 const sql=readSync('supabase/migrations/'+file+'.sql');
 let start=sql.indexOf(`create or replace function ${qualified}(`);
 if(start<0)start=sql.indexOf(`create function ${qualified}(`);
 if(start<0)throw new Error(`${qualified} not in ${file}`);
 const revoke=sql.indexOf(`revoke all on function ${qualified}(`,start);
 return sql.slice(start,sql.indexOf('\n',revoke)+1);
}
const trig=(table,name,fname,when='before delete')=>`create trigger ${name} ${when} on public.${table} for each row execute function ${fname}();\n`;
// 휴지통 종류 여섯(조직 기록은 진짜 migration 20261208200000이 만든다)의 운영 모양. 이름·글은 모두 가짜.
export const trashShapes=()=>`
  alter table public.app_spaces add constraint synthetic_spaces_parent foreign key (parent_id) references public.app_spaces(id) on delete cascade;
  ${fn('20261024193000_trash_projects_db','private.app_trash_space_before_delete')}
  ${trig('app_spaces','app_spaces_a_trash_before_delete','private.app_trash_space_before_delete')}
  alter table public.app_meetings add column deleted_at timestamptz;
  ${fn('20261025100000_trash_org_report_db','private.app_trash_org_before_delete')}
  ${fn('20261025100000_trash_org_report_db','private.app_trash_report_before_delete')}
  ${trig('app_suborganizations','app_suborganizations_a_trash_before_delete','private.app_trash_org_before_delete')}
  ${trig('app_meetings','app_meetings_a_trash_before_delete','private.app_trash_report_before_delete')}
  alter table public.app_library_folders add constraint synthetic_folders_parent foreign key (parent_id) references public.app_library_folders(id) on delete cascade;
  create table public.app_library_folder_items(id uuid primary key, workspace_id uuid not null, folder_id uuid not null references public.app_library_folders(id) on delete cascade,
    document_id uuid not null);
  alter table public.app_library_folder_items enable row level security;
  ${fn('20261028113000_library_folder_depth_100','private.app_library_folder_tree_guard')}
  ${fn('20261026170000_library_folders_free','private.app_library_folder_lift')}
  ${fn('20261028113000_library_folder_depth_100','private.app_trash_library_folder_before_delete')}
  ${trig('app_library_folders','app_library_folders_tree_guard','private.app_library_folder_tree_guard','before insert or update of parent_id')}
  ${trig('app_library_folders','app_library_folders_lift_on_delete','private.app_library_folder_lift')}
  ${trig('app_library_folders','app_library_folders_a_trash_before_delete','private.app_trash_library_folder_before_delete')}
  alter table public.app_notes add column kind text not null default 'note', add column deleted_at timestamptz,
    add column parent_note_id uuid references public.app_notes(id) on delete set null;
  ${fn('20261026100000_trash_notes_db','private.app_trash_note_before_delete')}
  ${trig('app_notes','app_notes_a_trash_before_delete','private.app_trash_note_before_delete')}
  create table public.app_share_pages(id uuid primary key, workspace_id uuid not null, status text not null default 'published', deleted_at timestamptz, deleted_status text);
  create table public.app_share_page_media(id uuid primary key, page_id uuid not null references public.app_share_pages(id) on delete cascade);
  alter table public.app_share_pages enable row level security;
  alter table public.app_share_page_media enable row level security;
  ${fn('20261027050000_trash_share_pages_db','private.app_trash_share_page_before_delete')}
  ${trig('app_share_pages','app_share_pages_a_trash_before_delete','private.app_trash_share_page_before_delete')}`;

// 자동 비우기 migration(20261212100000)을 올리기 직전까지의 SQL 글 목록(차례대로 실행).
export const trashAutoPurgeBase=()=>[cronSetup,fixture,prerequisites,'grant service_role to postgres',
  readSync('supabase/migrations/20261109100000_record_one_org.sql'),readSync('supabase/migrations/20261109110000_record_one_biz.sql'),
  orgShapes,readerShapes,previousFunctions(),projectTables,projectReaderShapes,
  readSync('supabase/migrations/20261208100000_org_record_trash_cols.sql'),readSync('supabase/migrations/20261208200000_org_record_trash_db.sql'),
  // 사업 기록 휴지통 ①②(진짜 migration) — 자동 비우기의 열두째 표들과 가로채기 트리거.
  readSync('supabase/migrations/20261210300000_project_record_trash_cols.sql'),readSync('supabase/migrations/20261212003000_project_record_trash_db.sql'),
  trashShapes()];
