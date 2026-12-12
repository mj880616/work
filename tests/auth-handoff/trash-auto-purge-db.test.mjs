// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real names or record text).
// TRASH-30일자동비우기(20261212100000_trash_auto_purge, 이슈 #3636 · docs/design/trash-standard.md 6-3절).
// 시험 PostgreSQL에는 pg_cron이 없다 → 같은 이름·같은 모양의 가짜 cron 스키마(cron-history-trim-db.test.mjs와 같음).
// 휴지통 여덟 종류의 삭제 가로채기 트리거(사업 기록 ①②는 진짜 migration)·자료 폴더 lift는 저장소 migration 원문을 그대로 잘라 만든다(운영과 같은 본문이라야 사전 확인의 본문 해시가 맞는다).
// - plan(확장 규칙·cron 예약 등록)·사전 확인 모두 예·사전 조건 멈춤(트리거 본문 다름·같은 이름 예약 있음·조직 기록 휴지통 없음)·dry-run·apply·사후 확인(해시 같음)·두 번째 apply 거절.
// - 30일 지난 휴지통 행만 지움: 29일 행·휴지통 아닌 행은 그대로. 묶음은 뿌리 날짜만(하위가 30일 안 됐어도 함께, 뿌리가 29일이면 하위가 오래돼도 남음).
//   공유 페이지는 사진 기록이 남으면 건너뜀. 자료 폴더 안 자료 연결은 위 폴더로 올라감. 다른 작업공간도 날짜로만(돌려주는 것은 개수 하나).
// - authenticated·anon·service_role은 함수를 실행할 수 없음. 예약 1개(이름·시각·명령 한 줄).
// - rollback(SQL Editor): 예약·함수·기록만 걷어 냄(snapshot 같음), 다시 적용 가능.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import {trackPool,closePool} from './pg-close.mjs';
import {fixture,OWNER,STRANGER,WS_A,WS_B,ORG_A,ORG_B} from './basket4-fixture.mjs';
import {prerequisites,UPD_A} from './record-one-fixture.mjs';
import {orgShapes,readerShapes,previousFunctions,tid} from './org-record-trash-fixture.mjs';
import {projectTables,readerShapes as projectReaderShapes,pid} from './project-record-trash-fixture.mjs';
import {PROJECT_A,PROJECT_B} from './basket4-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261212100000',name='trash_auto_purge',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const readSync=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const cronSetup=`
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
const trashShapes=()=>`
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
const id=(p,n)=>`${p}000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const B=n=>id('4b',n),P=n=>id('3a',n),O=n=>id('3b',n),M=n=>id('3c',n),F=n=>id('3d',n),N=n=>id('3e',n),S=n=>id('3f',n);

test('trash auto purge: plan, guards, dry-run, apply, cron job, 30-day rows only, groups by root, skips, boundary, no API execute, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'trash-auto-purge-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false,options:'-c cron.timezone=GMT'}));
  await pool.query(cronSetup);
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query('grant service_role to postgres');
  await pool.query(await read('supabase/migrations/20261109100000_record_one_org.sql'));
  await pool.query(await read('supabase/migrations/20261109110000_record_one_biz.sql'));
  await pool.query(orgShapes);await pool.query(readerShapes);await pool.query(previousFunctions());
  await pool.query(projectTables);await pool.query(projectReaderShapes);
  await pool.query(await read('supabase/migrations/20261208100000_org_record_trash_cols.sql'));
  await pool.query(await read('supabase/migrations/20261208200000_org_record_trash_db.sql'));
  // 사업 기록 휴지통 ①②(진짜 migration) — 자동 비우기의 열두째 표들과 가로채기 트리거.
  await pool.query(await read('supabase/migrations/20261210300000_project_record_trash_cols.sql'));
  await pool.query(await read('supabase/migrations/20261212003000_project_record_trash_db.sql'));
  await pool.query(trashShapes());
  const q=(sql,p)=>pool.query(sql,p);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,rid)=>runMigrationPlan(prepareMigration({mode,version,runId:rid,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn2){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn2(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const history=async()=>(await q('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  const present=async(table,ids)=>(await q(`select id from public.${table} where id = any($1::uuid[]) order by id`,[ids])).rows.map(r=>r.id);
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck));

  await t.test('approval plan: expanded rules, full flow, one definer, no grants/policies/triggers, cron job web2_trash_auto_purge',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,['private.app_trash_auto_purge']);
   assert.equal(plan.review.policies,0);assert.equal(plan.review.grants,0);assert.equal(plan.review.triggers,0);
   assert.deepEqual(plan.review.cron,['web2_trash_auto_purge']);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });

  await t.test('cron SQL shape: one schedule, fixed name, daily dawn Seoul in UTC, one-line command; no grant to any API role',()=>{
   const schedules=[...migration.matchAll(/^select cron\.(\w+)\(/gm)].map(m=>m[1]);
   assert.deepEqual(schedules,['schedule']);
   assert.match(migration,/^select cron\.schedule\('web2_trash_auto_purge', '27 19 \* \* \*', \$cmd\$select private\.app_trash_auto_purge\(\)\$cmd\$\);$/m);
   assert.match(migration,/^revoke all on function private\.app_trash_auto_purge\(\) from public, anon, authenticated, service_role;$/m);
   assert.doesNotMatch(migration,/^\s*grant\s/im);
   assert.match(migration,/security definer\nset search_path = ''/);
   // 앱 휴지통 화면에 보이는 종류는 모두 넣는다(화면 안내 '30일 지나면 저절로 삭제돼요'와 맞게). 자료실 자료는 아직 앱 휴지통이 없다.
   const code=migration.replace(/--[^\n]*/g,'');
   for(const table of ['app_business_records','app_project_progress_updates','app_project_workstreams'])
    assert.match(code,new RegExp(`delete from public\\.${table} \\w where \\w\\.id = r\\.id and \\w\\.deleted_at is not null;`),table);
   assert.doesNotMatch(code,/app_documents/,'자료실 자료는 아직 앱 휴지통이 없다');
  });

  await t.test('precheck: every yes/no item is yes; hashes recorded',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   for(const k of ['other cron jobs hash','delete triggers hash'])assert.match(beforeCheck[k],/^[0-9a-f]{32}$/,k);
   assert.equal(beforeCheck['cron jobs'],'2');
  });

  await t.test('guard stops: a trash trigger body drifted, a job with the same name exists, org record trash missing, lift drifted',async()=>{
   for(const change of [
    `create or replace function private.app_trash_note_before_delete() returns trigger language plpgsql security definer set search_path = '' as $f$ begin return old; end $f$`,
    `select cron.schedule('web2_trash_auto_purge','0 0 * * *','select 1')`,
    `delete from supabase_migrations.schema_migrations where version = '20261208200000'`,
    `delete from supabase_migrations.schema_migrations where version = '20261212003000'`,
    `create or replace function private.app_trash_project_record_before_delete() returns trigger language plpgsql security definer set search_path = '' as $f$ begin return old; end $f$`,
    `alter table public.app_project_workstreams disable trigger app_project_workstreams_a_trash_before_delete`,
    `create or replace function private.app_library_folder_lift() returns trigger language plpgsql security invoker set search_path = '' as $f$ begin return old; end $f$`,
    `alter table public.app_meetings disable trigger app_meetings_a_trash_before_delete`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/TRASH_AUTO_PURGE_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
  });

  await t.test('dry-run changes nothing; apply passes; postcheck yes and hashes equal precheck; second apply refused',async()=>{
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
   const applied=await run('apply','9972');assert.equal(applied.ok,true,applied.summary);
   assert.equal(await history(),1);
   const after=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(after))if(item!=='auto purge ran ok (next day)'&&/^(예|아니오)/.test(value))assert.equal(value,'예',item);
   for(const k of ['other cron jobs hash','delete triggers hash'])assert.equal(after[k],beforeCheck[k],k);
   const job=(await q("select schedule, command, active from cron.job where jobname='web2_trash_auto_purge'")).rows;
   assert.deepEqual(job,[{schedule:'27 19 * * *',command:'select private.app_trash_auto_purge()',active:true}]);
   const again=await run('apply','9973');assert.equal(again.ok,false);
  });

  await t.test('no API role can run the function (authenticated, anon, service_role)',async()=>{
   for(const [role,sub] of [['authenticated',OWNER],['authenticated',STRANGER],['anon',''],['service_role','']])
    await assert.rejects(as(role,sub,c=>c.query('select private.app_trash_auto_purge()')),/permission denied/,role);
   for(const role of ['anon','authenticated','service_role'])
    assert.equal((await q("select has_function_privilege($1,'private.app_trash_auto_purge()','execute') ok",[role])).rows[0].ok,false,role);
  });

  await t.test('purge: only trash rows older than 30 days, by root for groups, share pages with media kept, other workspace by date, count only',async()=>{
   const ago=d=>`now() - interval '${d} days'`;
   await q(`
    insert into public.app_spaces(id, workspace_id, name, parent_id) values
      ('${P(1)}','${WS_A}','가상 사업 1',null),('${P(2)}','${WS_A}','가상 사업 1-1','${P(1)}'),('${P(3)}','${WS_A}','가상 사업 2',null),
      ('${P(4)}','${WS_A}','가상 사업 2-1','${P(3)}'),('${P(5)}','${WS_A}','보이는 사업',null),('${P(6)}','${WS_B}','남의 사업',null);
    update public.app_spaces set deleted_at = ${ago(31)}, deleted_root_id = '${P(1)}' where id = '${P(1)}';
    update public.app_spaces set deleted_at = ${ago(10)}, deleted_root_id = '${P(1)}' where id = '${P(2)}';
    update public.app_spaces set deleted_at = ${ago(29)}, deleted_root_id = '${P(3)}' where id = '${P(3)}';
    update public.app_spaces set deleted_at = ${ago(45)}, deleted_root_id = '${P(3)}' where id = '${P(4)}';
    update public.app_spaces set deleted_at = ${ago(40)}, deleted_root_id = '${P(6)}' where id = '${P(6)}';
    insert into public.app_suborganizations(id, workspace_id, name, deleted_at) values
      ('${O(1)}','${WS_A}','지운 가상지부',${ago(31)}),('${O(2)}','${WS_A}','최근 지운 가상지부',${ago(29)}),('${O(3)}','${WS_B}','남의 지운 가상지부',${ago(60)});
    insert into public.app_meetings(id, workspace_id, title, deleted_at) values
      ('${M(1)}','${WS_A}','지운 보고',${ago(31)}),('${M(2)}','${WS_A}','최근 지운 보고',${ago(29)}),('${M(3)}','${WS_A}','보이는 보고',null);
    insert into public.app_library_folders(id, workspace_id, name, parent_id) values
      ('${F(0)}','${WS_A}','보이는 폴더',null),('${F(1)}','${WS_A}','지운 폴더','${F(0)}'),('${F(2)}','${WS_A}','지운 폴더 안','${F(1)}'),
      ('${F(3)}','${WS_A}','지운 폴더 안 안','${F(2)}'),('${F(4)}','${WS_A}','먼저 지운 폴더','${F(2)}'),
      ('${F(5)}','${WS_A}','최근 지운 폴더',null),('${F(6)}','${WS_A}','최근 지운 폴더 안','${F(5)}');
    update public.app_library_folders set deleted_at = ${ago(35)}, deleted_root_id = '${F(4)}' where id = '${F(4)}';
    update public.app_library_folders set deleted_at = ${ago(31)}, deleted_root_id = '${F(1)}' where id in ('${F(1)}','${F(2)}','${F(3)}');
    update public.app_library_folders set deleted_at = ${ago(29)}, deleted_root_id = '${F(5)}' where id = '${F(5)}';
    update public.app_library_folders set deleted_at = ${ago(50)}, deleted_root_id = '${F(5)}' where id = '${F(6)}';
    insert into public.app_library_folder_items(id, workspace_id, folder_id, document_id) values
      ('${F(91)}','${WS_A}','${F(3)}','${F(81)}'),('${F(92)}','${WS_A}','${F(6)}','${F(82)}');
    insert into public.app_notes(id, workspace_id, raw_text, kind, deleted_at, parent_note_id) values
      ('${N(1)}','${WS_A}','지운 노트','note',${ago(31)},null),('${N(3)}','${WS_A}','최근 지운 노트','note',${ago(29)},null),
      ('${N(4)}','${WS_A}','보이는 노트','note',null,null),('${N(5)}','${WS_B}','남의 지운 노트','basket',${ago(90)},null);
    insert into public.app_notes(id, workspace_id, raw_text, kind, deleted_at, parent_note_id) values ('${N(2)}','${WS_A}','지운 하위 노트','note',${ago(31)},'${N(1)}');
    insert into public.app_share_pages(id, workspace_id, deleted_at) values
      ('${S(1)}','${WS_A}',${ago(31)}),('${S(2)}','${WS_A}',${ago(31)}),('${S(3)}','${WS_A}',${ago(29)}),('${S(4)}','${WS_A}',null);
    insert into public.app_share_page_media(id, page_id) values ('${S(92)}','${S(2)}');
    update public.app_suborganization_status_items set deleted_at = ${ago(31)} where id = '${tid(1)}';
    update public.app_suborganization_status_items set deleted_at = ${ago(29)} where id = '${tid(2)}';
    update public.app_suborganization_status_items set deleted_at = ${ago(40)} where id = '${tid(3)}';
    update public.app_suborganization_timeline set deleted_at = ${ago(31)} where id = '${tid(11)}';
    update public.app_suborganization_updates set deleted_at = ${ago(31)} where id = '${tid(21)}';
    insert into public.app_business_records(id, workspace_id, space_id, day, body, source_kind, deleted_at) values
      ('${B(1)}','${WS_A}','${PROJECT_A}','2026-12-01','지운 합성 사업 기록','user',${ago(31)}),
      ('${B(2)}','${WS_A}','${PROJECT_A}','2026-12-01','최근 지운 합성 사업 기록','user',${ago(29)}),
      ('${B(3)}','${WS_A}','${PROJECT_A}','2026-12-01','보이는 합성 사업 기록','user',null),
      ('${B(4)}','${WS_B}','${PROJECT_B}','2026-12-01','남의 지운 합성 사업 기록','user',${ago(45)});
    update public.app_project_progress_updates set deleted_at = ${ago(31)} where id = '${pid(11)}';
    update public.app_project_progress_updates set deleted_at = ${ago(29)} where id = '${pid(12)}';
    update public.app_project_workstreams set deleted_at = ${ago(31)} where id = '${pid(1)}';
    update public.app_project_workstreams set deleted_at = ${ago(29)} where id = '${pid(3)}';`);
   const got=(await q('select private.app_trash_auto_purge() n')).rows[0];
   assert.deepEqual(Object.keys(got),['n']);
   // 지운 맨 위 개수: 사업영역 뿌리 2 · 조직 2 · 보고 1 · 폴더 뿌리 2 · 노트 3 · 공유 1 · 조직 기록 4 · 사업 기록 4(사업 기록 줄 2·진행 기록 1·진행상황 1).
   assert.equal(got.n,19);
   assert.deepEqual(await present('app_spaces',[P(1),P(2),P(3),P(4),P(5),P(6)]),[P(3),P(4),P(5)]);
   assert.deepEqual(await present('app_suborganizations',[O(1),O(2),O(3),ORG_A,ORG_B]),[ORG_A,ORG_B,O(2)].sort());
   assert.deepEqual(await present('app_meetings',[M(1),M(2),M(3)]),[M(2),M(3)]);
   assert.deepEqual(await present('app_library_folders',[F(0),F(1),F(2),F(3),F(4),F(5),F(6)]),[F(0),F(5),F(6)]);
   assert.deepEqual((await q('select id, folder_id from public.app_library_folder_items order by id')).rows,[{id:F(91),folder_id:F(0)},{id:F(92),folder_id:F(6)}]);
   assert.deepEqual(await present('app_notes',[N(1),N(2),N(3),N(4),N(5)]),[N(3),N(4)]);
   assert.deepEqual(await present('app_share_pages',[S(1),S(2),S(3),S(4)]),[S(2),S(3),S(4)]);
   assert.deepEqual(await present('app_suborganization_status_items',[tid(1),tid(2),tid(3)]),[tid(2)]);
   assert.deepEqual(await present('app_suborganization_timeline',[tid(11),tid(12),tid(13)]),[tid(12),tid(13)]);
   assert.deepEqual(await present('app_suborganization_updates',[tid(21),UPD_A]),[UPD_A]);
   assert.deepEqual(await present('app_business_records',[B(1),B(2),B(3),B(4)]),[B(2),B(3)]);
   assert.deepEqual(await present('app_project_progress_updates',[pid(11),pid(12),pid(13)]),[pid(12),pid(13)]);
   assert.deepEqual(await present('app_project_workstreams',[pid(1),pid(2),pid(3)]),[pid(2),pid(3)]);
   // 다시 돌리면 지울 것이 없다(남은 휴지통 행은 30일이 안 됐거나 사진이 남은 공유 페이지).
   assert.equal((await q('select private.app_trash_auto_purge() n')).rows[0].n,0);
  });

  await t.test('limit: at most 500 rows per kind in one run, the rest next run (oldest first)',async()=>{
   await q(`insert into public.app_meetings(id, workspace_id, title, deleted_at)
     select ('3c100000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid, '${WS_A}', '가상 보고', now() - interval '40 days' - (g || ' minutes')::interval from generate_series(1,503) g`);
   assert.equal((await q('select private.app_trash_auto_purge() n')).rows[0].n,500);
   assert.equal((await q("select count(*)::int n from public.app_meetings where id::text like '3c100000-%'")).rows[0].n,3);
   assert.equal((await q('select private.app_trash_auto_purge() n')).rows[0].n,3);
  });

  await t.test('rollback (SQL Editor): job, function and history removed (snapshot same); re-apply works',async()=>{
   await q(rollbackSQL);
   assert.equal(await history(),0);
   assert.equal((await q("select to_regprocedure('private.app_trash_auto_purge()') is null gone")).rows[0].gone,true);
   assert.deepEqual((await q(snapshot)).rows,before);
   await q(rollbackSQL);
   const again=await run('apply','9974');assert.equal(again.ok,true,again.summary);
   assert.equal(await history(),1);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
