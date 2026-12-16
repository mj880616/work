// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// PHO3 ③(요청 #4092) DB(20261211082000_photo_word_skips): 거절한 '추천' 찾는 말 기록 — through the approved DB workflow runner.
// 지킬 것: 주인만 넣고·읽고·지움(남의 작업공간 0·anon·service_role 없음), 고치기 없음, 낱말은 작은 글자 한 모양, 되돌리기 = snapshot 그대로.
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
import {fixture,OWNER,STRANGER,WS_A,WS_B} from './basket4-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261211082000',name='photo_word_skips',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;

test('photo word skips db: plan, dry-run, apply, owner only, shape, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'photo-word-skips-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261130150000_photo_words.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const skip=(who,ws,word='가짜말',key='ms:1',source='phone')=>who(c=>c.query('insert into public.app_photo_word_skips(workspace_id,source,item_key,word) values ($1,$2,$3,$4)',[ws,source,key,word]));
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  await t.test('approval plan: expanded rules, full flow, no definer function',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });
  await t.test('precheck: all yes before apply',()=>{for(const r of beforeCheck)assert.equal(r.value,'예',r.item);});
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused',async()=>{
   const apply=await run('apply','9992');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.value,'예',r.item);
   assert.equal((await run('apply','9993')).ok,false);
  });
  await t.test('owner adds, reads, deletes; no update; duplicates refused; lower-case word shape',async()=>{
   await skip(owner,WS_A);await skip(owner,WS_A,'fake','gd:x','gdrive');
   assert.equal((await owner(c=>c.query('select count(*)::int n from public.app_photo_word_skips'))).rows[0].n,2);
   await assert.rejects(skip(owner,WS_A),{code:'23505'});
   for(const word of ['','Fake',' 가짜','가'.repeat(31),'가\n짜'])await assert.rejects(skip(owner,WS_A,word,'ms:2'),{code:'23514'},JSON.stringify(word));
   await assert.rejects(skip(owner,WS_A,'가짜','ms:2','upload'),{code:'23514'});
   await assert.rejects(owner(c=>c.query("update public.app_photo_word_skips set word='가짜2'")),{code:'42501'});
   await assert.rejects(owner(c=>c.query("insert into public.app_photo_word_skips(workspace_id,source,item_key,word,created_at) values ($1,'phone','ms:3','가짜',now())",[WS_A])),{code:'42501'});
   assert.equal((await owner(c=>c.query("delete from public.app_photo_word_skips where item_key='gd:x'"))).rowCount,1);
  });
  await t.test('stranger sees 0 and cannot write into the owner workspace; anon and service_role have nothing',async()=>{
   assert.equal((await stranger(c=>c.query('select count(*)::int n from public.app_photo_word_skips'))).rows[0].n,0);
   await assert.rejects(skip(stranger,WS_A,'가짜다른'),{code:'42501'});
   assert.equal((await stranger(c=>c.query('delete from public.app_photo_word_skips'))).rowCount,0);
   await assert.rejects(skip(owner,WS_B,'가짜다른'),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query('select 1 from public.app_photo_word_skips')),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query('select 1 from public.app_photo_word_skips')),{code:'42501'});
  });
  await t.test('rollback returns to the snapshot',async()=>{
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
