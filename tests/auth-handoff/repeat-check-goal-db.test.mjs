// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// HABFIX(요청 #4424) DB(20261214150000_repeat_check_goal) — through the approved DB workflow runner.
// 지킬 것: 숫자 칸(number_unit)이 있는 했다·안 했다 습관만 하루 목표 {num} 1~1,000,000, 식사 목표 규칙 그대로(num 못 받음),
// 정책·권한 그대로(남의 작업공간 거절), 되돌리기 = snapshot 그대로(걸음 목표가 있으면 멈춤).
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
const version='20261214150000',name='repeat_check_goal',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;
const MEAL={slot:'lunch',items:[{name:'비빔밥',amount:'1인분',kcal:600,carb_g:90,protein_g:20,fat_g:15}]};
const NOTE='00000000-0000-4000-8000-0000000000aa';

test('repeat check goal db: plan, dry-run, apply, check goal, meal goal unchanged, owner only, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'repeat-checkgoal-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261212110000_repeat_tracks.sql'));
  await pool.query(await read('supabase/migrations/20261213120000_repeat_meal_photo_goal.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const track=(who,ws,nm,shape,cadence='log',fields={})=>who(c=>c.query(
   'insert into public.app_repeat_tracks(workspace_id,name,shape,cadence,fields) values ($1,$2,$3,$4,$5) returning id',[ws,nm,shape,cadence,JSON.stringify(fields)])).then(r=>r.rows[0].id);
  const entry=(who,ws,tr,photo=null)=>who(c=>c.query('insert into public.app_repeat_entries(workspace_id,track_id,day,kind,data,photo) values ($1,$2,$3,$4,$5,$6) returning id',
   [ws,tr,'2026-12-13','meal',JSON.stringify(MEAL),photo===null?null:JSON.stringify(photo)])).then(r=>r.rows[0].id);
  const setPhoto=(who,id,photo)=>who(c=>c.query('update public.app_repeat_entries set photo=$2 where id=$1 returning id',[id,photo===null?null:JSON.stringify(photo)])).then(r=>r.rowCount);
  const setFields=(who,id,fields)=>who(c=>c.query('update public.app_repeat_tracks set fields=$2 where id=$1 returning id',[id,JSON.stringify(fields)])).then(r=>r.rowCount);
  const bad=p=>assert.rejects(p,{code:'23514'});

  const meal=await track(owner,WS_A,'식사','meal');
  const walk=await track(owner,WS_A,'걷기','check','daily',{number_unit:'보'});
  const plain=await track(owner,WS_A,'독서','check','daily');
  const sets=await track(owner,WS_A,'웨이트','sets','weekly_n');
  await setFields(owner,meal,{goal:{kcal:2000}}); // 앞 판 식사 목표 — 적용 뒤에도 그대로여야 한다
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, no definer function',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer||[],[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration.replace(/--[^\n]*/g,''),/create\s+extension|\brtw_|\bto\s+anon\b|\bto\s+public\b|create\s+policy|disable\s+row|security\s+definer/i);
  });
  await t.test('precheck: all yes before apply',()=>{
   for(const r of beforeCheck)if(r.item!=='recent migrations')assert.equal(r.value,'예',r.item);
  });
  await t.test('before apply: a check-shape goal is refused (needs this change)',async()=>{
   await bad(setFields(owner,walk,{number_unit:'보',goal:{num:10000}}));
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply: postcheck all yes, old meal goal kept',async()=>{
   const r=await run('apply','9992');assert.equal(r.ok,true,r.summary);
   for(const row of await readOnly(postcheck))assert.equal(row.ok,'예',row.item);
   const got=(await owner(c=>c.query('select fields from public.app_repeat_tracks where id=$1',[meal]))).rows[0].fields;
   assert.deepEqual(got,{goal:{kcal:2000}});
  });
  await t.test('check goal: only on check shape with a number_unit, one number 1~1,000,000',async()=>{
   assert.equal(await setFields(owner,walk,{number_unit:'보',goal:{num:10000}}),1);
   assert.equal(await setFields(owner,walk,{number_unit:'보',goal:{num:7500.5}}),1);
   assert.equal(await setFields(owner,walk,{number_unit:'보',minutes:true,goal:{num:1}}),1); // goal은 기록 칸 2개에 안 센다
   assert.equal(await setFields(owner,walk,{number_unit:'보',goal:{num:1000000}}),1);
   assert.equal(await setFields(owner,walk,{number_unit:'보'}),1);
   await bad(setFields(owner,walk,{number_unit:'보',goal:{num:0}}));
   await bad(setFields(owner,walk,{number_unit:'보',goal:{num:1000001}}));
   await bad(setFields(owner,walk,{number_unit:'보',goal:{num:'10000'}}));
   await bad(setFields(owner,walk,{number_unit:'보',goal:{}}));
   await bad(setFields(owner,walk,{number_unit:'보',goal:10000}));
   await bad(setFields(owner,walk,{number_unit:'보',goal:'num'}));
   await bad(setFields(owner,walk,{number_unit:'보',goal:{num:10000,kcal:2000}}));
   await bad(setFields(owner,walk,{number_unit:'보',goal:{kcal:2000}})); // 식사 목표 칸은 식사만
   await bad(setFields(owner,walk,{minutes:true,goal:{num:10000}})); // 숫자 칸 없이는 목표 없음
   await bad(setFields(owner,walk,{number_unit:'보',minutes:true,memo:true,goal:{num:10000}})); // 기록 칸 규칙 그대로
   await bad(setFields(owner,plain,{goal:{num:10000}}));
   await bad(setFields(owner,sets,{goal:{num:10000}}));
   await bad(setFields(owner,meal,{goal:{num:10000}})); // 식사는 num 못 받음
   assert.equal(await setFields(owner,meal,{goal:{kcal:1800,protein_g:90}}),1); // 식사 목표 규칙 그대로
   await bad(setFields(owner,meal,{goal:{kcal:10001}}));
  });
  await t.test('owner only: stranger cannot touch the track; anon/service_role cannot run the check',async()=>{
   assert.equal(await setFields(stranger,walk,{number_unit:'보',goal:{num:1}}),0);
   await assert.rejects(as('anon','',c=>c.query("select private.app_repeat_check_goal_ok('{}'::jsonb)")),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query("select private.app_repeat_check_goal_ok('{}'::jsonb)")),{code:'42501'});
  });
  await t.test('rollback is blocked while a check goal is in use, then returns to the snapshot',async()=>{
   await setFields(owner,walk,{number_unit:'보',goal:{num:10000}});
   const c=await pool.connect();
   try{await assert.rejects(c.query(rollbackSQL),/REPEAT_CHECK_GOAL_ROLLBACK_BLOCKED/);}finally{await c.query('rollback').catch(()=>{});c.release();}
   await setFields(owner,walk,{number_unit:'보'});
   await setFields(owner,meal,{goal:{kcal:2000}});
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   for(const row of await readOnly(postcheck))assert.equal(row.ok,'예',row.item);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
