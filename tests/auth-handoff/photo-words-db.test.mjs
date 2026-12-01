// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// S73-127 PHOTO-찾는말 ① DB(20261130150000_photo_words): 사진마다 찾는 말 표 — through the approved DB workflow runner.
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
const version='20261130150000',name='photo_words',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;

test('photo words db: plan, dry-run, apply, owner boundary, column grants, hidden auto words stay, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'photo-words-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const add=(sub,ws,{source='phone',key='ms:101',word='가짜말',origin='me',label=null,score=null,day=null}={})=>as('authenticated',sub,c=>c.query(
   'insert into public.app_photo_words(workspace_id,source,item_key,word,origin,label,score,taken_day) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id',
   [ws,source,key,word,origin,label,score,day]).then(r=>r.rows[0].id));
  // 폰 앱이 하는 넣기: 겹침 무시(PostgREST resolution=ignore-duplicates와 같은 on conflict do nothing).
  const addAuto=(key,word)=>owner(c=>c.query("insert into public.app_photo_words(workspace_id,source,item_key,word,origin,label,score) values ($1,'phone',$2,$3,'auto','mlkit:1',0.9) on conflict (workspace_id,source,item_key,word) do nothing",[WS_A,key,word]));
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, no definer function',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });
  await t.test('precheck: all yes before apply',()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused',async()=>{
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.ok,'예',r.item);
   assert.equal((await run('apply','9973')).ok,false);
  });
  await t.test('owner adds, reads, edits a word, deletes own word',async()=>{
   const id=await add(OWNER,WS_A);
   await add(OWNER,WS_A,{source:'gdrive',key:'gd:fake1',word:'가짜말2',day:'2026-10-01'});
   await add(OWNER,WS_A,{source:'onedrive',key:'od:fake2',word:'가짜말3'});
   assert.equal((await owner(c=>c.query('select count(*)::int n from public.app_photo_words'))).rows[0].n,3);
   assert.equal((await owner(c=>c.query("update public.app_photo_words set word='가짜말4',updated_at=now() where id=$1",[id]))).rowCount,1);
   assert.equal((await owner(c=>c.query('delete from public.app_photo_words where id=$1',[id]))).rowCount,1);
  });
  await t.test('hidden auto word: owner hides it, the phone adding the same word again does not bring it back; re-adding by hand turns it into mine',async()=>{
   await addAuto('ms:201','가짜개');
   assert.equal((await owner(c=>c.query("update public.app_photo_words set hidden_at=now() where item_key='ms:201' and word='가짜개'"))).rowCount,1);
   await addAuto('ms:201','가짜개');
   const r=(await owner(c=>c.query("select origin,hidden_at is not null hidden from public.app_photo_words where item_key='ms:201'"))).rows;
   assert.deepEqual(r,[{origin:'auto',hidden:true}]);
   assert.equal((await owner(c=>c.query("update public.app_photo_words set hidden_at=null,origin='me' where item_key='ms:201' and word='가짜개'"))).rowCount,1);
   await assert.rejects(owner(c=>c.query("update public.app_photo_words set hidden_at=now() where item_key='ms:201'")),{code:'23514'},'my own word is deleted, not hidden');
  });
  await t.test('column grants: no id, hidden_at on insert; no workspace, source, key, label, score change',async()=>{
   await assert.rejects(owner(c=>c.query("insert into public.app_photo_words(id,workspace_id,source,item_key,word) values (gen_random_uuid(),$1,'phone','ms:1','가짜')",[WS_A])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("insert into public.app_photo_words(workspace_id,source,item_key,word,origin,label,hidden_at) values ($1,'phone','ms:1','가짜','auto','mlkit:1',now())",[WS_A])),{code:'42501'});
   for(const set of ['workspace_id=$1','source=\'gdrive\'','item_key=\'ms:9\'','label=\'x\'','score=0.1','created_at=now()'])
    await assert.rejects(owner(c=>c.query('update public.app_photo_words set '+set+(set.includes('$1')?'':' where $1::uuid is not null'),[WS_B])),{code:'42501'},set);
  });
  await t.test('anon and service_role have nothing; a stranger sees nothing and cannot write into or change the owner workspace',async()=>{
   await assert.rejects(as('anon','',c=>c.query('select 1 from public.app_photo_words')),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query("insert into public.app_photo_words(workspace_id,source,item_key,word) values ($1,'phone','ms:1','가짜')",[WS_A])),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query('select 1 from public.app_photo_words')),{code:'42501'});
   assert.equal((await stranger(c=>c.query('select count(*)::int n from public.app_photo_words'))).rows[0].n,0);
   await assert.rejects(add(STRANGER,WS_A),{code:'42501'});
   assert.equal((await stranger(c=>c.query("update public.app_photo_words set word='가짜'"))).rowCount,0);
   assert.equal((await stranger(c=>c.query('delete from public.app_photo_words'))).rowCount,0);
   await assert.rejects(add(OWNER,WS_B),{code:'42501'});
  });
  await t.test('shape guard: source, key length, word shape, origin, auto needs label, score range, duplicates',async()=>{
   await assert.rejects(add(OWNER,WS_A,{source:'upload'}),{code:'23514'});
   await assert.rejects(add(OWNER,WS_A,{key:''}),{code:'23514'});
   await assert.rejects(add(OWNER,WS_A,{key:'k'.repeat(301)}),{code:'23514'});
   for(const word of ['',' 가짜','가짜 ','가\n짜','가'.repeat(31)])await assert.rejects(add(OWNER,WS_A,{word}),{code:'23514'},JSON.stringify(word));
   await assert.rejects(add(OWNER,WS_A,{origin:'ai'}),{code:'23514'});
   await assert.rejects(add(OWNER,WS_A,{origin:'auto'}),{code:'23514'},'auto without label');
   await assert.rejects(add(OWNER,WS_A,{origin:'auto',label:'mlkit:1',score:1.5}),{code:'23514'});
   await assert.rejects(add(OWNER,WS_A,{origin:'auto',label:'a b'}),{code:'23514'});
   await add(OWNER,WS_A,{key:'ms:301',word:'가짜말'});
   await assert.rejects(add(OWNER,WS_A,{key:'ms:301',word:'가짜말'}),{code:'23505'});
   await add(OWNER,WS_A,{key:'ms:302',word:'가짜',origin:'auto',label:'gd:fake-file_1'});
  });
  await t.test('rollback returns to the snapshot',async()=>{
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   for(const r of await readOnly(postcheck))assert.equal(r.ok,'예',r.item);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
