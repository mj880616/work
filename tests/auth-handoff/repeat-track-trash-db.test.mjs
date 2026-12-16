// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real names or record text).
// HAB-지우기(요청 #4285) DB(20261213030000_repeat_track_trash) — through the approved DB workflow runner.
// 앞선 휴지통 틀(사업 기록 휴지통 ②·30일 자동 비우기)은 trash-auto-purge-db.test.mjs와 같은 길(저장소 migration 원문을 그대로 잘라·적용)로 만든다
// — 운영과 같은 본문이라야 사전 확인의 본문 해시가 맞는다.
// 지킬 것: 꾸준히 항목 [삭제] = 서버 함수 하나(주인만·살아 있는 항목만) → 항목과 딸린 '했음'·기록 줄이 함께 숨음,
// 휴지통 목록·되살리기·영구 삭제(종류 repeat_track, 딸린 줄 cascade)는 주인만, 남의 항목 거절, 휴지통 항목은 고치기·기록 넣기 거절,
// 30일 자동 비우기에 들어감, 다른 휴지통 종류는 그대로, rollback = snapshot 그대로(휴지통에 항목이 남으면 멈춤).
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
import {fixture,OWNER,STRANGER,WS_A,WS_B} from './basket4-fixture.mjs';
import {prerequisites} from './record-one-fixture.mjs';
import {orgShapes,readerShapes,previousFunctions} from './org-record-trash-fixture.mjs';
import {projectTables,readerShapes as projectReaderShapes} from './project-record-trash-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261213030000',name='repeat_track_trash',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const readSync=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const cronSetup=`
  create schema cron;
  create table cron.job(jobid bigserial primary key, schedule text not null, command text not null, nodename text default 'localhost', nodeport int default 5432,
    database text default current_database(), username text default current_user, active boolean default true, jobname text unique);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as
    $f$ insert into cron.job(jobname,schedule,command) values(job_name,schedule,command)
        on conflict (jobname) do update set schedule=excluded.schedule, command=excluded.command returning jobid $f$;`;
function fn(file,qualified){
 const sql=readSync('supabase/migrations/'+file+'.sql');
 let start=sql.indexOf(`create or replace function ${qualified}(`);
 if(start<0)start=sql.indexOf(`create function ${qualified}(`);
 if(start<0)throw new Error(`${qualified} not in ${file}`);
 const revoke=sql.indexOf(`revoke all on function ${qualified}(`,start);
 return sql.slice(start,sql.indexOf('\n',revoke)+1);
}
const trig=(table,tname,fname,when='before delete')=>`create trigger ${tname} ${when} on public.${table} for each row execute function ${fname}();\n`;
// 자동 비우기(20261212100000)가 사전 확인에서 보는 휴지통 종류의 운영 모양(trash-auto-purge-db.test.mjs와 같음).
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
const BEER={items:[{type:'beer',unit:'glass',n:1}]};
const SETS={exercise:'가상 운동',sets:[{kg:0,reps:10}]};

test('repeat track trash db: plan, guards, dry-run, apply, owner-only trash/list/restore/purge, hidden lines, guard, auto purge, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'repeat-trash-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  await pool.query(await read('supabase/migrations/20261210300000_project_record_trash_cols.sql'));
  await pool.query(await read('supabase/migrations/20261212003000_project_record_trash_db.sql'));
  await pool.query(trashShapes());
  await pool.query(await read('supabase/migrations/20261212100000_trash_auto_purge.sql'));
  await pool.query(await read('supabase/migrations/20261212110000_repeat_tracks.sql'));
  await pool.query(await read('supabase/migrations/20261212213000_repeat_track_reshape.sql'));
  const q=(sql,p)=>pool.query(sql,p);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,rid)=>runMigrationPlan(prepareMigration({mode,version,runId:rid,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn2){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn2(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=f=>as('authenticated',OWNER,f),stranger=f=>as('authenticated',STRANGER,f);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const history=async()=>(await q('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  const track=(who,ws,nm,shape='check',cadence='daily')=>who(c=>c.query('insert into public.app_repeat_tracks(workspace_id,name,shape,cadence) values ($1,$2,$3,$4) returning id',[ws,nm,shape,cadence])).then(r=>r.rows[0].id);
  const entry=(who,ws,tr,kind,data,day='2026-12-12')=>who(c=>c.query('insert into public.app_repeat_entries(workspace_id,track_id,day,kind,data) values ($1,$2,$3,$4,$5) returning id',[ws,tr,day,kind,JSON.stringify(data)])).then(r=>r.rows[0].id);
  const check=(who,ws,tr,day)=>who(c=>c.query('insert into public.app_repeat_checks(workspace_id,track_id,day) values ($1,$2,$3)',[ws,tr,day]));
  const rpc=(who,sql,p)=>who(c=>c.query(sql,p)).then(r=>r.rows[0]);
  const trash=(who,id)=>rpc(who,'select public.app_repeat_track_trash($1) r',[id]).then(r=>r.r);
  const list=who=>rpc(who,"select public.app_trash_list('repeat_track') r").then(r=>r.r);
  const restore=(who,id)=>rpc(who,"select public.app_trash_restore('repeat_track',$1) r",[id]).then(r=>r.r);
  const purge=(who,id)=>rpc(who,"select public.app_trash_purge('repeat_track',$1) r",[id]).then(r=>r.r);
  const seen=(who,table,tr)=>who(c=>c.query(`select count(*)::int n from public.${table} where ${table==='app_repeat_tracks'?'id':'track_id'}=$1`,[tr])).then(r=>r.rows[0].n);
  const raw=(table,tr)=>q(`select count(*)::int n from public.${table} where ${table==='app_repeat_tracks'?'id':'track_id'}=$1`,[tr]).then(r=>r.rows[0].n);

  // 적용 전 자료: 주인 항목 2개(체크·세트, 기록 줄·했음), 남의 항목 1개.
  const walk=await track(owner,WS_A,'걷기');
  await check(owner,WS_A,walk,'2026-12-10');await check(owner,WS_A,walk,'2026-12-11');
  const lift=await track(owner,WS_A,'운동','sets','daily');
  const liftE1=await entry(owner,WS_A,lift,'sets',SETS,'2026-12-11');
  const liftE2=await entry(owner,WS_A,lift,'sets',SETS,'2026-12-12');
  await owner(c=>c.query('update public.app_repeat_entries set deleted_at = now() where id = $1',[liftE2])); // 따로 휴지통에 든 기록 줄 하나
  const other=await track(stranger,WS_B,'남의 음주','drink','log');
  await entry(stranger,WS_B,other,'drink',BEER);
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck));

  await t.test('approval plan: expanded rules, full flow, definers listed, restrictive policies only, one trigger',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual([...plan.review.definer].sort(),['private.app_trash_auto_purge','public.app_repeat_track_trash','public.app_trash_list','public.app_trash_purge','public.app_trash_restore']);
   assert.equal(plan.review.policies,3);assert.equal(plan.review.restrictive,3);assert.equal(plan.review.triggers,1);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration.replace(/--[^\n]*/g,''),/\bto (anon|public)\b|grant [^;]* to (anon|public|service_role)/i);
  });

  await t.test('precheck: every yes/no item is yes; hashes recorded',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   for(const k of ['policies hash','table grants hash'])assert.match(beforeCheck[k],/^[0-9a-f]{32}$/,k);
  });

  await t.test('guard stops: a trash rpc body drifted, reshape or auto purge missing, column already there',async()=>{
   for(const change of [
    `create or replace function public.app_trash_list(p_kind text) returns jsonb language plpgsql stable security definer set search_path = '' as $f$ begin return '[]'::jsonb; end $f$`,
    `create or replace function private.app_trash_auto_purge() returns integer language plpgsql security definer set search_path = '' as $f$ begin return 0; end $f$`,
    `delete from supabase_migrations.schema_migrations where version = '20261212213000'`,
    `delete from supabase_migrations.schema_migrations where version = '20261212100000'`,
    `alter table public.app_repeat_tracks add column deleted_at timestamptz`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/REPEAT_TRACK_TRASH_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
  });

  await t.test('dry-run changes nothing; apply passes; postcheck yes and grants hash equal; second apply refused',async()=>{
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
   const applied=await run('apply','9982');assert.equal(applied.ok,true,applied.summary);
   assert.equal(await history(),1);
   const after=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(after))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   assert.equal(after['table grants hash'],beforeCheck['table grants hash']);
   const again=await run('apply','9983');assert.equal(again.ok,false);
  });

  await t.test('trash: owner only, live only; track and its lines hide together; list shows it with day count',async()=>{
   await assert.rejects(trash(stranger,walk),/TRASH_NOT_FOUND/);
   await assert.rejects(as('anon','',c=>c.query('select public.app_repeat_track_trash($1)',[walk])),/permission denied/);
   await assert.rejects(as('service_role','',c=>c.query('select public.app_repeat_track_trash($1)',[walk])),/permission denied/);
   assert.equal(await seen(owner,'app_repeat_tracks',walk),1);
   const r=await trash(owner,walk);
   assert.equal(r.ok,true);assert.equal(r.kind,'repeat_track');assert.equal(r.id,walk);assert.ok(r.deleted_at);
   await assert.rejects(trash(owner,walk),/TRASH_NOT_FOUND/,'already in trash');
   assert.equal(await seen(owner,'app_repeat_tracks',walk),0);
   assert.equal(await seen(owner,'app_repeat_checks',walk),0);
   assert.equal(await raw('app_repeat_checks',walk),2,'lines are hidden, not deleted');
   const rows=await list(owner);
   assert.deepEqual(rows.map(x=>[x.kind,x.id,x.name,x.shape,x.child_count]),[['repeat_track',walk,'걷기','check',2]]);
   assert.deepEqual(await list(stranger),[]);
   // 다른 휴지통 종류는 그대로 돈다.
   assert.deepEqual(await rpc(owner,"select public.app_trash_list('project_record') r").then(x=>x.r),[]);
   await assert.rejects(rpc(owner,"select public.app_trash_list('nothing') r"),/TRASH_KIND_UNKNOWN/);
  });

  await t.test('trash track: no direct write, no new lines, no reshape (guard); direct deleted_at write refused for a live track',async()=>{
   await assert.rejects(check(owner,WS_A,walk,'2026-12-12'),/row-level security|violates/);
   await assert.rejects(owner(c=>c.query('update public.app_repeat_tracks set name = $2 where id = $1 returning id',[walk,'바뀜'])).then(r=>{if(!r.rowCount)throw new Error('row-level security: hidden');}),/row-level security|hidden/);
   const at=(await q('select updated_at::text u from public.app_repeat_tracks where id=$1',[walk])).rows[0].u;
   await assert.rejects(owner(c=>c.query('select public.app_repeat_track_reshape($1,$2,$3,$4,$5,null,null,$6,null,null)',[walk,at,'check','걷기','daily','{}'])),/REPEAT_TRACK_IN_TRASH/);
   await assert.rejects(owner(c=>c.query('update public.app_repeat_tracks set deleted_at = now() where id = $1',[lift])),/permission denied/);
   await assert.rejects(owner(c=>c.query('insert into public.app_repeat_tracks(workspace_id,name,shape,cadence,deleted_at) values ($1,$2,$3,$4,now())',[WS_A,'숨김','check','daily'])),/permission denied/);
  });

  await t.test('restore: owner only; track and lines come back; a line trashed on its own stays trashed',async()=>{
   await trash(owner,lift);
   assert.equal(await seen(owner,'app_repeat_entries',lift),0);
   await assert.rejects(restore(stranger,lift),/TRASH_NOT_FOUND/);
   const r=await restore(owner,lift);
   assert.equal(r.ok,true);assert.equal(r.restored,1);
   await assert.rejects(restore(owner,lift),/TRASH_NOT_FOUND/,'not in trash any more');
   assert.equal(await seen(owner,'app_repeat_tracks',lift),1);
   const live=await owner(c=>c.query('select id from public.app_repeat_entries where track_id=$1 and deleted_at is null',[lift])).then(x=>x.rows.map(y=>y.id));
   assert.deepEqual(live,[liftE1]);
   assert.equal((await q('select deleted_at is not null t from public.app_repeat_entries where id=$1',[liftE2])).rows[0].t,true);
   // 되살린 뒤에는 다시 고치기·기록 넣기가 된다.
   await entry(owner,WS_A,lift,'sets',SETS,'2026-12-13');
  });

  await t.test('purge: owner only, trash rows only; track and all its lines are deleted',async()=>{
   await assert.rejects(purge(owner,lift),/TRASH_NOT_FOUND/,'live track cannot be purged');
   await trash(owner,lift);
   await assert.rejects(purge(stranger,lift),/TRASH_NOT_FOUND/);
   const r=await purge(owner,lift);assert.equal(r.ok,true);
   for(const table of ['app_repeat_tracks','app_repeat_checks','app_repeat_entries'])assert.equal(await raw(table,lift),0,table);
   // 남의 항목은 그대로.
   assert.equal(await raw('app_repeat_tracks',other),1);assert.equal(await raw('app_repeat_entries',other),1);
  });

  await t.test('auto purge: tracks in trash over 30 days go with their lines; newer and live tracks stay',async()=>{
   const old1=await track(owner,WS_A,'오래된 것');await check(owner,WS_A,old1,'2026-11-01');
   const new1=await track(owner,WS_A,'최근 것');
   // 휴지통에 든 날을 앞당겨 넣는다(살아 있는 항목에 바로 — 휴지통 항목은 지키기 트리거가 고치기를 막는다).
   await q("update public.app_repeat_tracks set deleted_at = now() - interval '31 days' where id = $1",[old1]);
   await q("update public.app_repeat_tracks set deleted_at = now() - interval '29 days' where id = $1",[new1]);
   const got=(await q('select private.app_trash_auto_purge() n')).rows[0].n;
   assert.equal(got,1);
   assert.equal(await raw('app_repeat_tracks',old1),0);assert.equal(await raw('app_repeat_checks',old1),0);
   assert.equal(await raw('app_repeat_tracks',new1),1);assert.equal(await raw('app_repeat_tracks',walk),1);
   for(const role of ['authenticated','anon','service_role'])
    assert.equal((await q("select has_function_privilege($1,'private.app_trash_auto_purge()','execute') ok",[role])).rows[0].ok,false,role);
   assert.equal((await q("select count(*)::int n from cron.job where jobname='web2_trash_auto_purge'")).rows[0].n,1);
  });

  await t.test('rollback (SQL Editor): blocked while tracks sit in the trash, then back to the snapshot; re-apply works',async()=>{
   await assert.rejects(q(rollbackSQL),/REPEAT_TRACK_TRASH_ROLLBACK_BLOCKED/);
   await q('rollback').catch(()=>{});
   assert.equal(await history(),1);
   for(const r of await list(owner))await restore(owner,r.id);
   await q(rollbackSQL);
   assert.equal(await history(),0);
   assert.deepEqual((await q(snapshot)).rows,before);
   assert.equal(await seen(owner,'app_repeat_tracks',walk),1);
   const again=await run('apply','9984');assert.equal(again.ok,true,again.summary);
   assert.equal(await history(),1);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
