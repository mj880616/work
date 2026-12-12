// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// HAB-DB(요청 #4184) DB(20261212110000_repeat_tracks): '꾸준히' 챙길 것·했음·기록 줄 — through the approved DB workflow runner.
// 지킬 것: 세 표 모두 주인만(남의 작업공간 0·anon·service_role 없음), 클라이언트가 보낸 작업공간이 챙길 것과 다르면 거절,
// 모양과 kind가 다르면 거절, data 남는 키·범위 밖 거절, 기록 줄 넣으면 그날 '했음' 저절로, 하루 50줄 상한,
// 챙길 것·기록 줄 지우기 없음(보관·휴지통만), 모양 고치기 없음, 출처는 서버 기본값, 되돌리기 = snapshot 그대로.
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
const version='20261212110000',name='repeat_tracks',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;

test('repeat tracks db: plan, dry-run, apply, owner only, shapes, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'repeat-tracks-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  const track=(who,ws,nm,shape='check',cadence='daily',extra={})=>who(c=>c.query(
   'insert into public.app_repeat_tracks(workspace_id,name,shape,cadence,per_week,weekdays,fields) values ($1,$2,$3,$4,$5,$6,$7) returning id',
   [ws,nm,shape,cadence,extra.per_week??null,extra.weekdays??null,JSON.stringify(extra.fields??{})])).then(r=>r.rows[0].id);
  const check=(who,ws,tr,day='2026-12-12')=>who(c=>c.query('insert into public.app_repeat_checks(track_id,workspace_id,day) values ($1,$2,$3)',[tr,ws,day]));
  const entry=(who,ws,tr,kind,data,day='2026-12-12')=>who(c=>c.query('insert into public.app_repeat_entries(workspace_id,track_id,day,kind,data) values ($1,$2,$3,$4,$5) returning id,source,updated_at',[ws,tr,day,kind,JSON.stringify(data)])).then(r=>r.rows[0]);
  const count=(who,table)=>who(c=>c.query(`select count(*)::int n from public.${table}`)).then(r=>r.rows[0].n);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, no definer function',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration.replace(/--[^\n]*/g,''),/create\s+extension|security\s+definer|\brtw_/i);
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

  let walk,weights,run5,meal,drink;
  await t.test('tracks: owner creates; cadence, name, fields checks; shape cannot change; no delete',async()=>{
   walk=await track(owner,WS_A,'걷기','check','daily',{fields:{minutes:true,memo:true}});
   weights=await track(owner,WS_A,'웨이트','sets','weekly_n',{per_week:3});
   run5=await track(owner,WS_A,'달리기','distance','weekdays',{weekdays:[1,3,5]});
   meal=await track(owner,WS_A,'식사','meal','log');
   drink=await track(owner,WS_A,'음주','drink','log');
   assert.equal(await count(owner,'app_repeat_tracks'),5);
   for(const [nm,cad,extra] of [['', 'daily',{}],[' 앞칸','daily',{}],['x'.repeat(21),'daily',{}],['가','weekly_n',{}],['가','weekly_n',{per_week:8}],['가','daily',{per_week:2}],
     ['가','weekdays',{weekdays:[]}],['가','weekdays',{weekdays:[0]}],['가','weekdays',{weekdays:[8]}],['가','monthly',{}],
     ['가','daily',{fields:{number_unit:'km',minutes:true,memo:true}}],['가','daily',{fields:{photo:true}}],['가','daily',{fields:{number_unit:'x'.repeat(7)}}],['가','daily',{fields:{minutes:1}}]])
    await assert.rejects(track(owner,WS_A,nm,'check',cad,extra),{code:'23514'},nm+cad+JSON.stringify(extra));
   await assert.rejects(track(owner,WS_A,'가','sets','daily',{fields:{memo:true}}),{code:'23514'});
   await assert.rejects(track(owner,WS_A,'가','sleep'),{code:'23514'});
   await assert.rejects(owner(c=>c.query("update public.app_repeat_tracks set shape='meal' where id=$1",[walk])),{code:'42501'});
   await assert.rejects(owner(c=>c.query('delete from public.app_repeat_tracks where id=$1',[walk])),{code:'42501'});
   await owner(c=>c.query("update public.app_repeat_tracks set name='산책', archived_at=now() where id=$1",[walk]));
   await owner(c=>c.query("update public.app_repeat_tracks set archived_at=null where id=$1",[walk]));
   await assert.rejects(owner(c=>c.query("update public.app_repeat_tracks set updated_at='2000-01-01' where id=$1",[walk])),{code:'42501'});
  });
  await t.test('checks: one per track and day, toggle by delete, numbers in range, workspace must match the track',async()=>{
   await check(owner,WS_A,walk);
   await assert.rejects(check(owner,WS_A,walk),{code:'23505'});
   await owner(c=>c.query("update public.app_repeat_checks set minutes=30, memo='공원' where track_id=$1",[walk]));
   await assert.rejects(owner(c=>c.query('update public.app_repeat_checks set minutes=2000 where track_id=$1',[walk])),{code:'23514'});
   await assert.rejects(owner(c=>c.query("update public.app_repeat_checks set day='2026-12-01' where track_id=$1",[walk])),{code:'42501'});
   assert.equal((await owner(c=>c.query('delete from public.app_repeat_checks where track_id=$1',[walk]))).rowCount,1);
   await check(owner,WS_A,walk,'2026-12-11');
   // 남의 작업공간 이름표를 붙여도: 주인이 아니면 RLS, 주인이라도 챙길 것과 작업공간이 다르면 외래 키.
   await assert.rejects(check(owner,WS_B,walk,'2026-12-10'),e=>['42501','23503'].includes(e.code));
  });
  await t.test('entries: shapes accepted, auto check row, source fixed to app, kind must match shape, extra keys refused',async()=>{
   const e1=await entry(owner,WS_A,weights,'sets',{exercise:'스쿼트',sets:[{kg:60,reps:8},{kg:62.5,reps:6}]});
   assert.equal(e1.source,'app');
   await entry(owner,WS_A,weights,'sets',{exercise:'턱걸이',sets:[{kg:0,reps:10}]});
   await entry(owner,WS_A,run5,'distance',{sport:'run',meters:5020,seconds:1683,avg_hr:150,start:'06:30'});
   await entry(owner,WS_A,meal,'meal',{slot:'lunch',items:[{name:'비빔밥',amount:'1인분',kcal:600,carb_g:90,protein_g:20,fat_g:15}]});
   await entry(owner,WS_A,drink,'drink',{items:[{type:'beer',unit:'glass',n:1.5}]});
   const days=(await owner(c=>c.query("select track_id from public.app_repeat_checks where day='2026-12-12'"))).rows.map(r=>r.track_id).sort();
   assert.deepEqual(days,[weights,run5,meal,drink].sort());
   const bad=[
    [weights,'distance',{sport:'run',meters:1,seconds:1}],
    [weights,'sets',{exercise:'스쿼트',sets:[{kg:60,reps:8}],x:1}],
    [weights,'sets',{exercise:'',sets:[]}],
    [weights,'sets',{exercise:'스쿼트',sets:[{kg:60.3,reps:8}]}],
    [weights,'sets',{exercise:'스쿼트',sets:[{kg:501,reps:8}]}],
    [weights,'sets',{exercise:'스쿼트',sets:[{kg:60,reps:0}]}],
    [weights,'sets',{exercise:'스쿼트',sets:[{kg:'60',reps:8}]}],
    [weights,'sets',{exercise:'스쿼트',sets:Array.from({length:31},()=>({kg:1,reps:1}))}],
    [run5,'distance',{sport:'bike',meters:100,seconds:60}],
    [run5,'distance',{sport:'run',meters:0,seconds:60}],
    [run5,'distance',{sport:'run',meters:100,seconds:60,avg_hr:300}],
    [run5,'distance',{sport:'run',meters:100,seconds:60,start:'25:00'}],
    [meal,'meal',{slot:'brunch',items:[]}],
    [meal,'meal',{slot:'lunch',items:[{name:'',kcal:1}]}],
    [meal,'meal',{slot:'lunch',items:[{name:'밥',kcal:9000}]}],
    [meal,'meal',{slot:'lunch',items:[{name:'밥',sugar_g:1}]}],
    [drink,'drink',{items:[]}],
    [drink,'drink',{items:[{type:'beer',unit:'glass',n:0.3}]}],
    [drink,'drink',{items:[{type:'vodka',unit:'glass',n:1}]}],
   ];
   for(const [tr,kind,data] of bad)await assert.rejects(entry(owner,WS_A,tr,kind,data,'2026-12-13'),e=>['23514','23503'].includes(e.code),JSON.stringify(data));
   await assert.rejects(owner(c=>c.query("insert into public.app_repeat_entries(workspace_id,track_id,day,kind,data,source) values ($1,$2,'2026-12-12','drink',$3,'garmin')",[WS_A,drink,JSON.stringify({items:[{type:'beer',unit:'glass',n:1}]})])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("update public.app_repeat_entries set photo=$2 where id=$1",[e1.id,JSON.stringify({src:'web',id:'x'})])),{code:'23514'});
   await owner(c=>c.query("update public.app_repeat_entries set photo=$2 where id=$1",[e1.id,JSON.stringify({src:'gd',id:'abc'})]));
  });
  await t.test('entries: edit bumps updated_at, trash only (no delete), day limit 50',async()=>{
   const e=await entry(owner,WS_A,drink,'drink',{items:[{type:'soju',unit:'bottle',n:0.5}]},'2026-12-14');
   await new Promise(r=>setTimeout(r,15));
   const after=(await owner(c=>c.query("update public.app_repeat_entries set data=$2 where id=$1 returning updated_at",[e.id,JSON.stringify({items:[{type:'soju',unit:'bottle',n:1}]})]))).rows[0].updated_at;
   assert.ok(after>e.updated_at);
   await assert.rejects(owner(c=>c.query('delete from public.app_repeat_entries where id=$1',[e.id])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("update public.app_repeat_entries set day='2026-12-01' where id=$1",[e.id])),{code:'42501'});
   await owner(c=>c.query('update public.app_repeat_entries set deleted_at=now() where id=$1',[e.id]));
   for(let i=0;i<50;i++)await entry(owner,WS_A,drink,'drink',{items:[{type:'beer',unit:'can',n:1}]},'2026-12-15');
   await assert.rejects(entry(owner,WS_A,drink,'drink',{items:[{type:'beer',unit:'can',n:1}]},'2026-12-15'),{code:'23514'});
  });
  await t.test('stranger sees 0 and cannot write into the owner workspace; anon and service_role have nothing',async()=>{
   for(const table of ['app_repeat_tracks','app_repeat_checks','app_repeat_entries']){
    assert.equal(await count(stranger,table),0,table);
    assert.equal((await stranger(c=>c.query(`update public.${table} set ${table==='app_repeat_checks'?'memo':'sort'}=${table==='app_repeat_checks'?"'x'":'1'}`))).rowCount,0,table);
    await assert.rejects(as('anon','',c=>c.query(`select 1 from public.${table}`)),{code:'42501'});
    await assert.rejects(as('service_role','',c=>c.query(`select 1 from public.${table}`)),{code:'42501'});
   }
   assert.equal((await stranger(c=>c.query('delete from public.app_repeat_checks'))).rowCount,0);
   await assert.rejects(track(stranger,WS_A,'몰래'),{code:'42501'});
   await assert.rejects(check(stranger,WS_A,walk,'2026-12-01'),{code:'42501'});
   await assert.rejects(entry(stranger,WS_A,drink,'drink',{items:[{type:'beer',unit:'can',n:1}]},'2026-12-01'),{code:'42501'});
   // 남의 챙길 것 id를 자기 작업공간 이름표로: 외래 키가 막음(작업공간이 그 챙길 것과 다름).
   await assert.rejects(check(stranger,WS_B,walk,'2026-12-01'),{code:'23503'});
   await assert.rejects(entry(stranger,WS_B,drink,'drink',{items:[{type:'beer',unit:'can',n:1}]},'2026-12-01'),{code:'23503'});
   const mine=await track(stranger,WS_B,'물 마시기');
   await check(stranger,WS_B,mine);
   assert.equal(await count(stranger,'app_repeat_tracks'),1);
   assert.equal(await count(owner,'app_repeat_tracks'),5);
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
