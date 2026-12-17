// Fresh local PostgreSQL only. No Supabase, Google, OpenAI or production credentials. All data synthetic.
// ORGNOW-수정(요청 #4608): 20261217100000_org_now_edited — '지금' 문단 사용자 글 칸 3개(now_edited·now_edited_at·now_edited_seen) + 검사,
// 'brief·now_text·now_edited 중 하나' 검사, 새 칸에만 authenticated 칸 권한. 정책·RLS·트리거 그대로. AI 칸을 고쳐도 사용자 글은 그대로.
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
import {fixture,OWNER,STRANGER,WS_A,WS_B,ORG_A,ORG_B} from './basket4-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261217100000',name='org_now_edited',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const ORG_A2='23000000-0000-4000-8000-000000000021',ORG_A3='23000000-0000-4000-8000-000000000022';

const prerequisites=`
  revoke all on public.app_suborganizations from public, anon;
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  insert into public.app_suborganizations values ('${ORG_A2}','${WS_A}'), ('${ORG_A3}','${WS_A}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;`;

test('org now edited db: plan, dry-run, apply, owner boundary, AI write keeps user text, checks, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'org-now-edited-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261029014700_org_key_people.sql'));
  await pool.query(await read('supabase/migrations/20261215230000_org_now_columns.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const refused=e=>['42501','23514'].includes(e.code);
  // Rows written before the change (AI paragraph only; brief only) must survive unchanged.
  await owner(c=>c.query("insert into public.app_org_key_people_briefs(organization_id,workspace_id,day,brief) values ($1,$2,'2026-12-14','가상 요즘 문장.')",[ORG_A3,WS_A]));
  await owner(c=>c.query("insert into public.app_org_key_people_briefs(organization_id,workspace_id,day,now_text,now_key,now_at,now_day,now_count) values ($1,$2,'2026-12-15','가상 AI 문단.','v1.a','2026-12-15T01:00:00Z','2026-12-15',1)",[ORG_A,WS_A]));
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  // The user's own text: insert a new row when there is none, otherwise only the three edited columns are written.
  const writeMine=(sub,ws,org,o={})=>as('authenticated',sub,c=>c.query(
   `insert into public.app_org_key_people_briefs(organization_id,workspace_id,day,now_edited,now_edited_at,now_edited_seen)
    values ($1,$2,'2026-12-17',$3,$4,$5)
    on conflict (organization_id) do update set now_edited=excluded.now_edited,now_edited_at=excluded.now_edited_at,now_edited_seen=excluded.now_edited_seen`,
   [org,ws,'text' in o?o.text:'내가 쓴 가상 문단.\n둘째 줄.','at' in o?o.at:'2026-12-17T01:00:00Z',o.seen??null]));

  await t.test('approval plan: expanded rules, full flow, no definer function, summary three lines',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).flow,'full');
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.equal(summary.trim().split('\n').length,3);
   for(const head of ['무엇이 바뀌나:','잘못되면:','되돌리는 법:'])assert.ok(summary.includes(head),head);
  });
  await t.test('precheck: all yes before apply; user columns absent',async()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   await assert.rejects(writeMine(OWNER,WS_A,ORG_A2),{code:'42703'});
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9901');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused; old rows kept',async()=>{
   const apply=await run('apply','9902');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   const pre=Object.fromEntries(beforeCheck.map(r=>[r.item,r.value])),post=Object.fromEntries((await readOnly(postcheck)).map(r=>[r.item,r.value]));
   for(const k of ['briefs table grants','briefs policies hash','briefs triggers'])assert.equal(post[k],pre[k],k);
   assert.equal((await run('apply','9903')).ok,false);
   assert.deepEqual((await pool.query('select organization_id::text o,brief,now_text,now_edited from public.app_org_key_people_briefs order by 1')).rows,
    [{o:ORG_A,brief:null,now_text:'가상 AI 문단.',now_edited:null},{o:ORG_A3,brief:'가상 요즘 문장.',now_text:null,now_edited:null}].sort((a,b)=>a.o<b.o?-1:1));
  });
  await t.test('owner only: owner adds and edits; stranger, anon and other workspace refused',async()=>{
   // Add on a row that has the AI paragraph (AI columns untouched) and on an organization with no row.
   await writeMine(OWNER,WS_A,ORG_A,{seen:'2026-12-15T01:00:00Z'});
   await writeMine(OWNER,WS_A,ORG_A2,{text:'AI 문단 없이 내가 더한 글.'});
   const rows=(await owner(c=>c.query('select organization_id::text o,now_text,now_edited,now_edited_seen from public.app_org_key_people_briefs where organization_id in ($1,$2) order by 1',[ORG_A,ORG_A2]))).rows;
   assert.equal(rows.find(r=>r.o===ORG_A).now_text,'가상 AI 문단.');
   assert.equal(rows.find(r=>r.o===ORG_A).now_edited,'내가 쓴 가상 문단.\n둘째 줄.');
   assert.equal(rows.find(r=>r.o===ORG_A2).now_text,null);
   assert.equal(rows.find(r=>r.o===ORG_A2).now_edited,'AI 문단 없이 내가 더한 글.');
   assert.equal((await stranger(c=>c.query('select count(*)::int n from public.app_org_key_people_briefs'))).rows[0].n,0);
   assert.equal((await stranger(c=>c.query("update public.app_org_key_people_briefs set now_edited='가로채기',now_edited_at=now() where organization_id=$1",[ORG_A]))).rowCount,0);
   await assert.rejects(writeMine(STRANGER,WS_A,ORG_A3),refused);
   await assert.rejects(writeMine(STRANGER,WS_B,ORG_A3),refused);
   await assert.rejects(writeMine(OWNER,WS_A,ORG_B),{code:'23514'});
   await assert.rejects(as('anon','',c=>c.query('select now_edited from public.app_org_key_people_briefs')),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query("update public.app_org_key_people_briefs set now_edited='x'")),{code:'42501'});
   assert.equal((await pool.query('select now_edited from public.app_org_key_people_briefs where organization_id=$1',[ORG_A])).rows[0].now_edited,'내가 쓴 가상 문단.\n둘째 줄.');
  });
  await t.test('an AI rewrite of the now columns leaves the user text and its seen time as they are',async()=>{
   assert.equal((await owner(c=>c.query("update public.app_org_key_people_briefs set now_text='새 AI 문단.',now_key='v1.b',now_at='2026-12-17T05:00:00Z',now_day='2026-12-17',now_count=1 where organization_id=$1",[ORG_A]))).rowCount,1);
   const r=(await pool.query('select now_text,now_edited,now_edited_seen,now_at from public.app_org_key_people_briefs where organization_id=$1',[ORG_A])).rows[0];
   assert.equal(r.now_text,'새 AI 문단.');assert.equal(r.now_edited,'내가 쓴 가상 문단.\n둘째 줄.');
   assert.ok(r.now_at>r.now_edited_seen,'the newer AI time is what shows "새 정리 있음"');
   // [그대로]: seen moves to the AI time. [바꾸기]: user text cleared, AI paragraph stays.
   await owner(c=>c.query('update public.app_org_key_people_briefs set now_edited_seen=now_at where organization_id=$1',[ORG_A]));
   await owner(c=>c.query('update public.app_org_key_people_briefs set now_edited=null,now_edited_at=null,now_edited_seen=null where organization_id=$1',[ORG_A]));
   assert.deepEqual((await pool.query('select now_text,now_edited from public.app_org_key_people_briefs where organization_id=$1',[ORG_A])).rows[0],{now_text:'새 AI 문단.',now_edited:null});
  });
  await t.test('checks: length, control chars, written-at, one of brief, AI or user text',async()=>{
   for(const o of [{text:''},{text:'가'.repeat(601)},{text:'줄\t탭'},{text:'벨\u0007'},{at:null}])
    await assert.rejects(writeMine(OWNER,WS_A,ORG_A3,o),{code:'23514'},JSON.stringify(o).slice(0,40));
   await writeMine(OWNER,WS_A,ORG_A3,{text:'가'.repeat(600)});
   // Clearing the user text on a user-only row is refused (nothing left); deleting the row is the way back.
   await assert.rejects(owner(c=>c.query('update public.app_org_key_people_briefs set now_edited=null,now_edited_at=null where organization_id=$1',[ORG_A2])),{code:'23514'});
   assert.equal((await owner(c=>c.query('delete from public.app_org_key_people_briefs where organization_id=$1 and brief is null and now_text is null',[ORG_A2]))).rowCount,1);
   await assert.rejects(owner(c=>c.query("insert into public.app_org_key_people_briefs(organization_id,workspace_id,day) values ($1,$2,'2026-12-17')",[ORG_A2,WS_A])),{code:'23514'});
   // Scope columns still fixed; the whole-table update right is still absent.
   await assert.rejects(owner(c=>c.query('update public.app_org_key_people_briefs set workspace_id=$1 where organization_id=$2',[WS_B,ORG_A3])),{code:'42501'});
  });
  await t.test('rollback removes user-only rows and returns to the snapshot',async()=>{
   await writeMine(OWNER,WS_A,ORG_A2,{text:'되돌리기 전 내 글.'});
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.deepEqual((await pool.query('select organization_id::text o from public.app_org_key_people_briefs order by 1')).rows.map(r=>r.o),[ORG_A,ORG_A3].sort());
   for(const r of await readOnly(precheck))if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
