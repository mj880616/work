// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// HAB-식사음주(요청 #4184) DB(20261212160000_food_ref): 공용 영양 참고 표 — through the approved DB workflow runner.
// 지킬 것: 로그인 사용자 읽기만(넣기·고치기·지우기 권한 없음, 주인이어도), anon·service_role 없음, 칸 범위 검사, 되돌리기 = snapshot 그대로.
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
import {fixture,OWNER,STRANGER} from './basket4-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261212160000',name='food_ref',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;

test('food ref db: plan, dry-run, apply, signed-in read only, ranges, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'food-ref-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, no definer function, no always-true policy',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const code=migration.replace(/--[^\n]*/g,'');
   assert.doesNotMatch(code,/create\s+extension|security\s+definer|create\s+function|\brtw_|using\s*\(\s*true\s*\)/i);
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
  await t.test('rows go in only by SQL (as the migration owner); ranges checked',async()=>{
   await pool.query("insert into public.app_food_ref(code,name,base_g,serving_g,kcal,carb_g,protein_g,fat_g) values ('D001','가상 볶음밥',100,300,180,28,5,5),('D002','가상 국수',100,400,120,22,4,1)");
   for(const bad of [
    "('x y','가',100,null,1,0,0,0)","('D9','',100,null,1,0,0,0)","('D9',' 앞칸',100,null,1,0,0,0)","('D9','가',0,null,1,0,0,0)",
    "('D9','가',100,5000,1,0,0,0)","('D9','가',100,null,1001,0,0,0)","('D9','가',100,null,1,-1,0,0)","('D9','가',100,null,1,0,2000,0)"])
    await assert.rejects(pool.query('insert into public.app_food_ref(code,name,base_g,serving_g,kcal,carb_g,protein_g,fat_g) values '+bad),{code:'23514'},bad);
  });
  await t.test('signed-in users read; nobody writes through the API roles; anon and service_role have nothing',async()=>{
   for(const who of [owner,stranger]){
    const rows=(await who(c=>c.query("select code,kcal from public.app_food_ref where name ilike '%볶음%'"))).rows;
    assert.deepEqual(rows.map(r=>r.code),['D001']);
    await assert.rejects(who(c=>c.query("insert into public.app_food_ref(code,name,kcal) values ('Z1','몰래',1)")),{code:'42501'});
    await assert.rejects(who(c=>c.query("update public.app_food_ref set kcal=1 where code='D001'")),{code:'42501'});
    await assert.rejects(who(c=>c.query("delete from public.app_food_ref where code='D001'")),{code:'42501'});
   }
   // 로그인 이름표 없는 authenticated(=auth.uid() 없음)는 0줄.
   assert.equal((await as('authenticated','',c=>c.query('select count(*)::int n from public.app_food_ref'))).rows[0].n,0);
   await assert.rejects(as('anon','',c=>c.query('select 1 from public.app_food_ref')),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query('select 1 from public.app_food_ref')),{code:'42501'});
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
