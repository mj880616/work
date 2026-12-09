// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// V93-BR6(이슈 #3881) DB(20261209110000_business_now_auto_lines): 사업 지금 상황 표(app_business_now)에 '덧붙인 자동 줄' 칸(auto_lines) 하나.
// 앞 변경(O-2 20261109100000·B-1 20261109110000)을 승인형 DB workflow 실행기로 먼저 적용한 뒤, 이 변경의 plan·dry-run·apply·사후 확인·
// 주인만 쓰고 읽음(남·로그인 없음은 0줄·거절)·모양 검사·고칠 수 없는 칸 그대로·rollback(칸 글은 그대로)·다시 적용을 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import {trackPool,closePool} from './pg-close.mjs';
import {fixture,OWNER,STRANGER,WS_A,WS_B,PROJECT_A,PROJECT_B} from './basket4-fixture.mjs';
import {prerequisites} from './record-one-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261209110000',name='business_now_auto_lines',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const M1='33000000-0000-4000-8000-000000000001';

test('business now auto lines db: plan, dry-run, apply, owner only, shape check, rollback keeps body, re-apply',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'biz-now-auto-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(`grant select on public.app_spaces to authenticated; alter table public.app_spaces enable row level security;
    create policy synthetic_owner on public.app_spaces for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id,v=version)=>runMigrationPlan(prepareMigration({mode,version:v,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value??r.ok]));
  const auto=JSON.stringify([{k:'m:'+M1,t:'- 가상 보고 제목'}]);

  await t.test('without the business now table the precheck says no and apply stops',async()=>{
   assert.equal(values(await readOnly(precheck))['record_one_biz migration recorded'],'아니오');
   const stopped=await run('apply','9940');assert.equal(stopped.ok,false);
   assert.equal(await pool.query('select 1 from supabase_migrations.schema_migrations where version=$1',[version]).then(r=>r.rowCount),0);
   for(const [v,id] of [['20261109100000','9941'],['20261109110000','9942']]){const r=await run('apply',id,v);assert.equal(r.ok,true,r.summary)}
  });
  // 적용 전부터 있던 칸 글(사람 글) — 적용·되돌리기 뒤에도 그대로여야 한다.
  const kept=await owner(async c=>(await c.query("insert into public.app_business_now(workspace_id,space_id,week_start,body,owner_text) values ($1,$2,'2026-12-07','사람이 쓴 글','가 담당') returning id",[WS_A,PROJECT_A])).rows[0].id);
  const before=(await pool.query(snapshot)).rows;

  await t.test('approval plan: expanded rules, new column grant only, no definer function, dry-run ends with rollback',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const grants=migration.match(/^\s*grant\b[^;]*;/gim)||[];
   assert.equal(grants.length,2);
   for(const g of grants)assert.match(g,/^\s*grant (insert|update) \(auto_lines\) on table public\.app_business_now to authenticated;$/);
  });
  await t.test('precheck: all yes before apply',async()=>{
   for(const [item,value] of Object.entries(values(await readOnly(precheck))))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
  });
  await t.test('before apply the app cannot write auto_lines (column missing — screen falls back)',async()=>{
   await assert.rejects(owner(c=>c.query('update public.app_business_now set auto_lines=$2::jsonb where id=$1',[kept,auto])),{code:'42703'});
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9943');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; existing rows keep body and start with null; second apply refused',async()=>{
   const apply=await run('apply','9944');assert.equal(apply.ok,true,apply.summary);
   for(const [item,value] of Object.entries(values(await readOnly(postcheck))))assert.equal(value,'예',item);
   const r=(await pool.query('select body,owner_text,auto_lines from public.app_business_now where id=$1',[kept])).rows[0];
   assert.deepEqual(r,{body:'사람이 쓴 글',owner_text:'가 담당',auto_lines:null});
   const again=await run('apply','9945');assert.equal(again.ok,false);
  });
  await t.test('owner writes auto_lines with body (insert and update) and reads it back',async()=>{
   const id=await owner(async c=>(await c.query("insert into public.app_business_now(workspace_id,space_id,week_start,body,owner_text,auto_lines) values ($1,$2,'2026-12-14','- 가상 보고 제목','',$3::jsonb) returning id",[WS_A,PROJECT_A,auto])).rows[0].id);
   const rows=await owner(async c=>(await c.query('update public.app_business_now set body=$2,auto_lines=$3::jsonb where id=$1 returning auto_lines',[id,'',auto])).rows);
   assert.deepEqual(rows[0].auto_lines,[{k:'m:'+M1,t:'- 가상 보고 제목'}]);
   assert.equal((await owner(c=>c.query('select auto_lines from public.app_business_now where id=$1',[id]))).rows.length,1);
  });
  await t.test('stranger and anonymous: cannot read or change the owner row, cannot insert into the owner workspace',async()=>{
   assert.equal((await stranger(c=>c.query('select auto_lines from public.app_business_now where id=$1',[kept]))).rowCount,0);
   assert.equal((await stranger(c=>c.query('update public.app_business_now set auto_lines=$2::jsonb where id=$1',[kept,auto]))).rowCount,0);
   await assert.rejects(stranger(c=>c.query("insert into public.app_business_now(workspace_id,space_id,week_start,body,owner_text,auto_lines) values ($1,$2,'2026-12-21','','',$3::jsonb)",[WS_A,PROJECT_A,auto])),e=>['42501','23514'].includes(e.code));
   await assert.rejects(as('anon','',c=>c.query('select auto_lines from public.app_business_now')),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query('update public.app_business_now set auto_lines=null')),{code:'42501'});
   // 남은 자기 작업공간 행만 — 주인 행은 그대로.
   assert.equal((await pool.query('select auto_lines from public.app_business_now where id=$1',[kept])).rows[0].auto_lines,null);
   assert.ok(PROJECT_B&&WS_B);
  });
  await t.test('shape check: array only, at most 200 items; rows cannot be moved',async()=>{
   for(const bad of ['{"k":"x"}','"text"',JSON.stringify(Array.from({length:201},(_,i)=>({k:'r:'+i,t:''})))])
    await assert.rejects(owner(c=>c.query('update public.app_business_now set auto_lines=$2::jsonb where id=$1',[kept,bad])),{code:'23514'});
   assert.equal((await owner(c=>c.query("update public.app_business_now set auto_lines='[]'::jsonb where id=$1",[kept]))).rowCount,1);
   await assert.rejects(owner(c=>c.query('update public.app_business_now set workspace_id=$2 where id=$1',[kept,WS_B])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("update public.app_business_now set week_start='2026-12-14' where id=$1",[kept])),{code:'42501'});
  });
  await t.test('rollback drops only the column (body stays), returns to the snapshot; re-apply works',async()=>{
   await pool.query(rollbackSQL);
   const after=(await pool.query(snapshot)).rows;
   assert.deepEqual(after,before);
   assert.equal((await pool.query('select body from public.app_business_now where id=$1',[kept])).rows[0].body,'사람이 쓴 글');
   for(const [item,value] of Object.entries(values(await readOnly(postcheck))))assert.equal(value,'예',item);
   const again=await run('apply','9946');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
