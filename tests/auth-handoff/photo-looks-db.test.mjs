// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// PHO5 ⑤(요청 #4092 ④) DB(20261211230000_photo_looks): 사진 생김새 숫자 묶음·닮은 사진 줄 — through the approved DB workflow runner.
// 지킬 것: 두 표 모두 주인만 넣고·읽고·지움(남의 작업공간 0·anon·service_role 없음), 고치기 없음, 숫자 묶음 길이·짝수, 닮음 종류·점수·자기 자신 금지, 확장 없음, 되돌리기 = snapshot 그대로. 숫자 묶음은 합성 값.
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
const version='20261211230000',name='photo_looks',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;

test('photo looks db: plan, dry-run, apply, owner only, shape, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'photo-looks-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  const look=(who,ws,key='ms:1',vec='\\x0000003c',ver='clip:3',source='phone')=>who(c=>c.query('insert into public.app_photo_looks(workspace_id,source,item_key,model_ver,vec) values ($1,$2,$3,$4,$5::bytea)',[ws,source,key,ver,vec]));
  const alike=(who,ws,key='ms:1',other='ms:2',score=0.9,kind='look',source='phone',otherSource='phone')=>who(c=>c.query('insert into public.app_photo_alikes(workspace_id,source,item_key,kind,other_source,other_key,score,model_ver) values ($1,$2,$3,$4,$5,$6,$7,$8)',[ws,source,key,kind,otherSource,other,score,'clip:3']));
  const count=(who,table)=>who(c=>c.query(`select count(*)::int n from public.${table}`)).then(r=>r.rows[0].n);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  await t.test('approval plan: expanded rules, full flow, no definer function',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration,/create\s+extension|security\s+definer|create\s+(or\s+replace\s+)?function|create\s+trigger/i);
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
  await t.test('looks: owner adds, reads back bytes, deletes; no update; shape checks',async()=>{
   await look(owner,WS_A);await look(owner,WS_A,'gd:x','\\x00000000','clip:3','gdrive');await look(owner,WS_A,'ms:1','\\x0000','clip:4');
   assert.equal(await count(owner,'app_photo_looks'),3);
   const back=(await owner(c=>c.query("select vec from public.app_photo_looks where item_key='ms:1' and model_ver='clip:3'"))).rows[0].vec;
   assert.deepEqual([...back],[0,0,0,0x3c]);
   await assert.rejects(look(owner,WS_A),{code:'23505'});
   for(const vec of ['\\x','\\x00','\\x000000','\\x'+'00'.repeat(8194)])await assert.rejects(look(owner,WS_A,'ms:9',vec),{code:'23514'},vec.slice(0,12));
   for(const ver of ['','Clip:3','clip 3','clip:3:4:5','x'.repeat(13)])await assert.rejects(look(owner,WS_A,'ms:9','\\x0000',ver),{code:'23514'},ver);
   await assert.rejects(look(owner,WS_A,'ms:9','\\x0000','clip:3','upload'),{code:'23514'});
   await assert.rejects(look(owner,WS_A,'','\\x0000'),{code:'23514'});
   await assert.rejects(owner(c=>c.query("update public.app_photo_looks set vec='\\x0000'::bytea")),{code:'42501'});
   await assert.rejects(owner(c=>c.query("insert into public.app_photo_looks(workspace_id,source,item_key,model_ver,vec,created_at) values ($1,'phone','ms:3','clip:3','\\x0000'::bytea,now())",[WS_A])),{code:'42501'});
   assert.equal((await owner(c=>c.query("delete from public.app_photo_looks where model_ver='clip:4'"))).rowCount,1);
  });
  await t.test('alikes: owner adds, reads, deletes; no update; kind, score, self checks',async()=>{
   await alike(owner,WS_A);await alike(owner,WS_A,'ms:1','gd:y',0.5,'look','phone','gdrive');await alike(owner,WS_A,'ms:1','ms:2',1,'face');
   assert.equal(await count(owner,'app_photo_alikes'),3);
   await assert.rejects(alike(owner,WS_A),{code:'23505'});
   await assert.rejects(alike(owner,WS_A,'ms:1','ms:1'),{code:'23514'});
   for(const score of [-0.01,1.01])await assert.rejects(alike(owner,WS_A,'ms:1','ms:3',score),{code:'23514'},String(score));
   await assert.rejects(alike(owner,WS_A,'ms:1','ms:3',0.9,'name'),{code:'23514'});
   await assert.rejects(alike(owner,WS_A,'ms:1','ms:3',0.9,'look','phone','upload'),{code:'23514'});
   await assert.rejects(owner(c=>c.query('update public.app_photo_alikes set score=0.1')),{code:'42501'});
   assert.equal((await owner(c=>c.query("delete from public.app_photo_alikes where kind='face'"))).rowCount,1);
  });
  await t.test('stranger sees 0 and cannot write into the owner workspace; anon and service_role have nothing',async()=>{
   for(const table of ['app_photo_looks','app_photo_alikes']){
    assert.equal(await count(stranger,table),0,table);
    assert.equal((await stranger(c=>c.query(`delete from public.${table}`))).rowCount,0,table);
    await assert.rejects(as('anon','',c=>c.query(`select 1 from public.${table}`)),{code:'42501'});
    await assert.rejects(as('service_role','',c=>c.query(`select 1 from public.${table}`)),{code:'42501'});
   }
   await assert.rejects(look(stranger,WS_A,'ms:7'),{code:'42501'});
   await assert.rejects(alike(stranger,WS_A,'ms:7'),{code:'42501'});
   await assert.rejects(look(owner,WS_B,'ms:7'),{code:'42501'});
   await assert.rejects(alike(owner,WS_B,'ms:7'),{code:'42501'});
   assert.equal(await count(owner,'app_photo_looks'),2);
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
