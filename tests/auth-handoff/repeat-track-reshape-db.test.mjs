// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// HAB-모양바꾸기(요청 #4270) DB(20261212213000_repeat_track_reshape) — through the approved DB workflow runner.
// 지킬 것: 음주 = 기록만(한 번 정리 + 제약), 모양 바꾸기는 서버 함수 하나(주인만·판 확인·확인 개수·휴지통·되돌리기),
// 살아 있는 기록 줄의 kind = 모양(넣기·되살리기), 다른 작업공간 거절, 모양 칸 직접 고치기 여전히 없음, 되돌리기 = snapshot 그대로.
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
const version='20261212213000',name='repeat_track_reshape',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;
const RESHAPE='select public.app_repeat_track_reshape($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r';
const BEER={items:[{type:'beer',unit:'glass',n:1}]};

test('repeat track reshape db: plan, dry-run, apply, drink=log, reshape owner only, trash and restore, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'repeat-reshape-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261212110000_repeat_tracks.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const track=(who,ws,nm,shape='check',cadence='daily',extra={})=>who(c=>c.query(
   'insert into public.app_repeat_tracks(workspace_id,name,shape,cadence,per_week,weekdays,fields) values ($1,$2,$3,$4,$5,$6,$7) returning id',
   [ws,nm,shape,cadence,extra.per_week??null,extra.weekdays??null,JSON.stringify(extra.fields??{})])).then(r=>r.rows[0].id);
  const entry=(who,ws,tr,kind,data,day='2026-12-12')=>who(c=>c.query('insert into public.app_repeat_entries(workspace_id,track_id,day,kind,data) values ($1,$2,$3,$4,$5) returning id',[ws,tr,day,kind,JSON.stringify(data)])).then(r=>r.rows[0]);
  const row=(who,id)=>who(c=>c.query('select *,updated_at::text as updated_at from public.app_repeat_tracks where id=$1',[id])).then(r=>r.rows[0]);
  const reshape=(who,tr,{at,shape,name:nm='챙길 것',cadence='daily',per_week=null,weekdays=null,fields={},trash=null,restoreAt=null})=>who(c=>c.query(RESHAPE,[tr,at,shape,nm,cadence,per_week,weekdays,JSON.stringify(fields),trash,restoreAt])).then(r=>r.rows[0].r);
  const live=(who,tr)=>who(c=>c.query('select kind,(deleted_at is null) live from public.app_repeat_entries where track_id=$1 order by created_at',[tr])).then(r=>r.rows);

  // 적용 전 상태: 옛 화면이 만든 '주 2회 음주'(고장 재현)와 기록 줄.
  const oldDrink=await track(owner,WS_A,'음주','drink','weekly_n',{per_week:2});
  await entry(owner,WS_A,oldDrink,'drink',BEER);
  const strangerDrink=await track(stranger,WS_B,'음주','drink','weekdays',{weekdays:[5,6]});
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, one definer function (reshape) only',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,['public.app_repeat_track_reshape']);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration.replace(/--[^\n]*/g,''),/create\s+extension|\brtw_|\bto\s+anon\b|\bto\s+public\b|create\s+policy|disable\s+row/i);
  });
  await t.test('precheck: all yes before apply, drink tracks to fix counted only',()=>{
   for(const r of beforeCheck){
    if(r.item==='drink tracks to fix (count)')assert.equal(r.value,'2');
    else assert.equal(r.value,'예',r.item);
   }
  });
  await t.test('before apply: the database still lets a drink track have a weekly goal (the bug)',async()=>{
   assert.equal((await row(owner,oldDrink)).cadence,'weekly_n');
  });
  await t.test('dry-run leaves schema, history and rows unchanged',async()=>{
   const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await row(owner,oldDrink)).cadence,'weekly_n');
  });
  await t.test('apply passes postcheck; existing drink tracks become log; second apply refused',async()=>{
   const apply=await run('apply','9992');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.value,'예',r.item);
   for(const [who,id] of [[owner,oldDrink],[stranger,strangerDrink]]){const r=await row(who,id);assert.equal(r.cadence,'log');assert.equal(r.per_week,null);assert.equal(r.weekdays,null);}
   assert.equal((await live(owner,oldDrink)).length,1);
   assert.equal((await run('apply','9993')).ok,false);
  });
  await t.test('drink + anything but log is refused by the database (insert and update)',async()=>{
   for(const [cad,extra] of [['daily',{}],['weekly_n',{per_week:2}],['weekdays',{weekdays:[5]}]])
    await assert.rejects(track(owner,WS_A,'술','drink',cad,extra),{code:'23514'},cad);
   await assert.rejects(owner(c=>c.query("update public.app_repeat_tracks set cadence='weekly_n',per_week=2 where id=$1",[oldDrink])),{code:'23514'});
   const at=(await row(owner,oldDrink)).updated_at;
   await assert.rejects(reshape(owner,oldDrink,{at,shape:'drink',name:'음주',cadence:'weekly_n',per_week:2}),{code:'23514'});
  });

  let gym,gymRow;
  await t.test('no record lines: shape changes at once, check rows stay, fields follow the shape',async()=>{
   gym=await track(owner,WS_A,'근력 운동','check','daily',{fields:{minutes:true}});
   await owner(c=>c.query("insert into public.app_repeat_checks(track_id,workspace_id,day,minutes) values ($1,$2,'2026-12-11',30)",[gym,WS_A]));
   const at=(await row(owner,gym)).updated_at;
   const r=await reshape(owner,gym,{at,shape:'sets',name:'근력 운동',cadence:'weekly_n',per_week:3});
   assert.equal(r.status,'ok');assert.equal(r.trashed,0);assert.equal(r.track.shape,'sets');assert.equal(r.track.per_week,3);assert.deepEqual(r.track.fields,{});
   gymRow=await row(owner,gym);assert.equal(gymRow.shape,'sets');
   assert.equal((await owner(c=>c.query('select count(*)::int n from public.app_repeat_checks where track_id=$1',[gym]))).rows[0].n,1);
   await entry(owner,WS_A,gym,'sets',{exercise:'스쿼트',sets:[{kg:60,reps:8}]});
   await assert.rejects(entry(owner,WS_A,gym,'drink',BEER),{code:'23514'});
   // 체크가 아닌 모양에 기록 칸을 보내면 표 제약이 거절(모양에 맞는 칸만).
   await assert.rejects(reshape(owner,gym,{at:gymRow.updated_at,shape:'distance',name:'근력 운동',cadence:'daily',fields:{memo:true},trash:1}),{code:'23514'});
  });
  await t.test('stale version: nothing changes',async()=>{
   const r=await reshape(owner,gym,{at:'2000-01-01T00:00:00Z',shape:'check',name:'근력 운동'});
   assert.deepEqual(r,{status:'stale'});
   assert.equal((await row(owner,gym)).shape,'sets');
  });
  let trashedAt;
  await t.test('record lines present: confirm first (no change), cancel keeps everything, confirm trashes and changes',async()=>{
   const at=(await row(owner,gym)).updated_at;
   const ask=await reshape(owner,gym,{at,shape:'check',name:'근력 운동'});
   assert.deepEqual(ask,{status:'confirm',count:1});
   assert.equal((await row(owner,gym)).shape,'sets');
   assert.deepEqual(await live(owner,gym),[{kind:'sets',live:true}]);
   // 화면이 본 수와 다르면(그 사이 줄이 늘었으면) 다시 묻는다.
   assert.deepEqual(await reshape(owner,gym,{at,shape:'check',name:'근력 운동',trash:5}),{status:'confirm',count:1});
   const ok=await reshape(owner,gym,{at,shape:'check',name:'근력 운동',fields:{minutes:true},trash:1});
   assert.equal(ok.status,'ok');assert.equal(ok.trashed,1);assert.ok(ok.trashed_at);assert.equal(ok.track.shape,'check');
   trashedAt=ok.trashed_at;
   assert.deepEqual(await live(owner,gym),[{kind:'sets',live:false}]);
   // 옛 모양 줄을 그냥 되살리면 거절(살아 있는 줄의 kind = 모양).
   const old=(await owner(c=>c.query('select id from public.app_repeat_entries where track_id=$1',[gym]))).rows[0].id;
   await assert.rejects(owner(c=>c.query('update public.app_repeat_entries set deleted_at=null where id=$1',[old])),{code:'23514'});
  });
  await t.test('undo: back to the old shape restores exactly the lines trashed then',async()=>{
   const at=(await row(owner,gym)).updated_at;
   const r=await reshape(owner,gym,{at,shape:'sets',name:'근력 운동',cadence:'weekly_n',per_week:3,restoreAt:trashedAt});
   assert.equal(r.status,'ok');assert.equal(r.restored,1);assert.equal(r.track.shape,'sets');
   assert.deepEqual(await live(owner,gym),[{kind:'sets',live:true}]);
  });
  await t.test('another workspace: stranger cannot reshape, see or restore; direct shape update still refused',async()=>{
   const at=(await row(owner,gym)).updated_at;
   await assert.rejects(reshape(stranger,gym,{at,shape:'check',name:'몰래',trash:1}),{code:'42501'});
   await assert.rejects(reshape(stranger,'00000000-0000-4000-8000-000000000999',{at,shape:'check',name:'몰래'}),{code:'42501'});
   assert.equal((await row(owner,gym)).shape,'sets');
   assert.deepEqual(await live(owner,gym),[{kind:'sets',live:true}]);
   await assert.rejects(owner(c=>c.query("update public.app_repeat_tracks set shape='meal' where id=$1",[gym])),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query(RESHAPE,[gym,at,'check','x','daily',null,null,'{}',null,null])),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query(RESHAPE,[gym,at,'check','x','daily',null,null,'{}',null,null])),{code:'42501'});
   // 남의 챙길 것에 자기 작업공간 이름표로 줄 넣기: 외래 키(작업공간 다름) 그대로.
   await assert.rejects(entry(stranger,WS_B,gym,'sets',{exercise:'몰래',sets:[{kg:1,reps:1}]}),e=>['23503','23514','42501'].includes(e.code));
  });
  await t.test('rollback is blocked while old-shape lines sit in the trash, then returns to the snapshot',async()=>{
   const at=(await row(owner,gym)).updated_at;
   await reshape(owner,gym,{at,shape:'check',name:'근력 운동',trash:1});
   const c=await pool.connect();
   try{await assert.rejects(c.query(rollbackSQL),/REPEAT_TRACK_RESHAPE_ROLLBACK_BLOCKED/);}finally{await c.query('rollback').catch(()=>{});c.release();}
   await pool.query('delete from public.app_repeat_entries where track_id=$1',[gym]);
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
