// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (가짜사람1·합성 숫자값).
// PHOTO-사람 ② DB(20261212040000_photo_people): 사람·묶음·얼굴 표 + 운영자 기능 키 photo_people — through the approved DB workflow runner.
// 지킬 것: 세 표 모두 주인만 읽고 지움(남의 작업공간 0·anon·service_role 없음), 넣기·고치기는 주인 + photo_people 허용(허용 없으면 거절, 이름 없는 묶음 포함),
// 남의 사람·묶음을 가리킬 수 없음(겹 열쇠), 상태별 연결 모양·숨김 얼굴은 숫자값 없음·이름 모양, 사람·묶음 지우면 그 얼굴 줄도, 작업공간 지우면 세 표 0,
// 함수·트리거·확장 없음, 허용 행은 넣지 않음, 되돌리기 = snapshot 그대로.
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
import {blogPrerequisites} from './blog-tables-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261212040000',name='photo_people',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;
// 앞 단계 brief_plus_feature(20261128130000)가 남기는 운영자 표 모양: 키 검사에 brief_plus까지, 기록 1행.
const briefPlusState=`
  alter table public.app_operator_features drop constraint app_operator_features_feature_check;
  alter table public.app_operator_features add constraint app_operator_features_feature_check
   check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus'));
  insert into supabase_migrations.schema_migrations(version,name) values ('20261128130000','brief_plus_feature');`;
const VEC='\\x'+'01'.repeat(128);

test('photo people db: plan, dry-run, apply, owner + feature, shape, cascade, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'photo-people-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261020005000_share_pages_links.sql'));
  await pool.query(blogPrerequisites);
  await pool.query(await read('supabase/migrations/20261130150000_photo_words.sql'));
  await pool.query(await read('supabase/migrations/20261211230000_photo_looks.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const person=(who,ws,nm='가짜사람1')=>who(c=>c.query('insert into public.app_photo_people(workspace_id,name) values ($1,$2) returning id',[ws,nm])).then(r=>r.rows[0].id);
  const group=(who,ws)=>who(c=>c.query('insert into public.app_photo_clusters(workspace_id) values ($1) returning id',[ws])).then(r=>r.rows[0].id);
  const face=(who,ws,f={})=>who(c=>c.query(`insert into public.app_photo_faces(workspace_id,source,item_key,face_no,box,embedding,model_ver,quality,state,person_id,cluster_id,cand_person_id,taken_day)
    values ($1,$2,$3,$4,$5::smallint[],$6::bytea,$7,$8,$9,$10,$11,$12,$13) returning id`,
    [ws,f.source??'phone',f.key??'ms:1',f.no??0,f.box??'{100,100,300,300}',f.vec===undefined?VEC:f.vec,f.ver??'mfn:1',f.quality??0.8,f.state??'cluster',f.person??null,f.cluster??null,f.cand??null,f.day??null])).then(r=>r.rows[0].id);
  const count=(who,table)=>who(c=>c.query(`select count(*)::int n from public.${table}`)).then(r=>r.rows[0].n);
  const allow=()=>pool.query(`insert into public.app_operator_features(workspace_id,feature) values ('${WS_A}','photo_people')`);
  const disallow=()=>pool.query(`delete from public.app_operator_features where feature='photo_people'`);
  // 앞 단계 기록이 없으면 바꾸지 않고 멈춘다.
  {const c=await pool.connect();try{await assert.rejects(c.query(migration),/PHOTO_PEOPLE_PREREQUISITE_CHANGED/);await c.query('rollback');}finally{c.release();}}
  await pool.query(briefPlusState);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  await t.test('approval plan: expanded rules, full flow, no definer function, no function/trigger/extension',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration,/create\s+extension|security\s+definer|create\s+(or\s+replace\s+)?function|create\s+trigger|insert\s+into\s+public\.app_operator_features/i);
   assert.match(summary,/^무엇이 바뀌나:/m);assert.match(summary,/^잘못되면:/m);assert.match(summary,/^되돌리는 법:/m);
  });
  await t.test('precheck: all yes before apply',()=>{for(const r of beforeCheck)assert.equal(r.value,'예',r.item);});
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused; no allow row yet',async()=>{
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.value,'예',r.item);
   assert.equal((await run('apply','9983')).ok,false);
   assert.equal((await pool.query("select count(*)::int n from public.app_operator_features where feature='photo_people'")).rows[0].n,0);
  });
  await t.test('without photo_people the server refuses every write (unnamed groups too)',async()=>{
   await assert.rejects(person(owner,WS_A),{code:'42501'});
   await assert.rejects(group(owner,WS_A),{code:'42501'});
   await assert.rejects(face(owner,WS_A,{state:'ignored',vec:null}),{code:'42501'});
  });
  let p1,p2,g1;
  await t.test('with photo_people the owner adds people, groups and faces; shape checks',async()=>{
   await allow();
   p1=await person(owner,WS_A);p2=await person(owner,WS_A,'가짜사람2');g1=await group(owner,WS_A);
   await face(owner,WS_A,{cluster:g1});
   await face(owner,WS_A,{key:'ms:2',state:'auto',person:p1,day:'2026-12-01'});
   await face(owner,WS_A,{key:'ms:2',no:1,state:'me',person:p2});
   await face(owner,WS_A,{key:'ms:3',state:'pending',cand:p1});
   await face(owner,WS_A,{key:'ms:4',state:'rejected',cand:p1});
   await face(owner,WS_A,{key:'ms:5',state:'ignored',vec:null});
   await face(owner,WS_A,{key:'ms:6',state:'cluster',cluster:g1,vec:null});
   assert.equal(await count(owner,'app_photo_faces'),7);
   const back=(await owner(c=>c.query("select embedding from public.app_photo_faces where item_key='ms:1'"))).rows[0].embedding;
   assert.equal(back.length,128);
   await assert.rejects(face(owner,WS_A,{cluster:g1}),{code:'23505'});
   // 상태와 연결 모양이 맞지 않으면 거절
   for(const f of [{state:'cluster'},{state:'cluster',cluster:g1,person:p1},{state:'auto'},{state:'auto',person:p1,cluster:g1},{state:'pending'},{state:'rejected'},
     {state:'ignored'},{state:'ignored',vec:null,person:p1},{state:'odd',person:p1},{state:'me',person:p1,cand:p2}])
    await assert.rejects(face(owner,WS_A,{key:'ms:9',...f}),{code:'23514'},JSON.stringify(f));
   // 상자·숫자값·판·출처·열쇠·순번·점수 모양
   for(const f of [{box:'{1,2,3}'},{box:'{1,2,3,1001}'},{box:'{-1,2,3,4}'},{box:'{1,2,3,null}'},{box:'{{1,2},{3,4}}'},{vec:'\\x'+'00'.repeat(63)},{vec:'\\x'+'00'.repeat(2049)},
     {ver:'Mfn:1'},{ver:''},{source:'upload'},{key:''},{no:32},{no:-1},{quality:1.5}])
    await assert.rejects(face(owner,WS_A,{key:'ms:9',cluster:g1,...f}),{code:'23514'},JSON.stringify(f).slice(0,40));
   // 이름 모양
   for(const nm of ['',' 가짜사람3','가짜사람3 ','가'.repeat(31),'가짜\n사람'])await assert.rejects(person(owner,WS_A,nm),{code:'23514'},JSON.stringify(nm));
   // 동명이인은 막지 않음
   await person(owner,WS_A,'가짜사람1');
  });
  await t.test('owner updates only allowed columns; name a group = move faces to a person',async()=>{
   await owner(c=>c.query("update public.app_photo_people set name='가짜사람9' where id=$1",[p2]));
   await owner(c=>c.query("update public.app_photo_faces set state='auto',person_id=$1,cluster_id=null where cluster_id=$2",[p1,g1]));
   assert.equal((await owner(c=>c.query('delete from public.app_photo_clusters where id=$1',[g1]))).rowCount,1);
   assert.equal((await owner(c=>c.query("select count(*)::int n from public.app_photo_faces where person_id=$1",[p1]))).rows[0].n,3);
   // 숨김: 숫자값 비우기
   await owner(c=>c.query("update public.app_photo_faces set state='ignored',embedding=null,cand_person_id=null where item_key='ms:4'"));
   for(const sql of ["update public.app_photo_faces set item_key='ms:99'","update public.app_photo_faces set workspace_id=workspace_id","update public.app_photo_people set workspace_id=workspace_id",
     "update public.app_photo_faces set created_at=now()","update public.app_photo_clusters set created_at=now()"])
    await assert.rejects(owner(c=>c.query(sql)),{code:'42501'},sql);
  });
  await t.test('nobody can point at another workspace person or group (composite keys)',async()=>{
   await pool.query(`insert into public.app_operator_features(workspace_id,feature) values ('${WS_B}','photo_people')`);
   const theirs=await person(stranger,WS_B,'가짜사람5');
   await assert.rejects(face(owner,WS_A,{key:'ms:20',state:'auto',person:theirs}),{code:'23503'});
   await assert.rejects(owner(c=>c.query("update public.app_photo_faces set person_id=$1 where item_key='ms:2' and face_no=0",[theirs])),{code:'23503'});
   assert.equal((await stranger(c=>c.query('delete from public.app_photo_people where id=$1',[theirs]))).rowCount,1);
   await pool.query(`delete from public.app_operator_features where workspace_id='${WS_B}' and feature='photo_people'`);
  });
  await t.test('stranger sees 0 and cannot write into the owner workspace; anon and service_role have nothing',async()=>{
   for(const table of ['app_photo_people','app_photo_clusters','app_photo_faces']){
    assert.equal(await count(stranger,table),0,table);
    assert.equal((await stranger(c=>c.query(`delete from public.${table}`))).rowCount,0,table);
    await assert.rejects(as('anon','',c=>c.query(`select 1 from public.${table}`)),{code:'42501'});
    await assert.rejects(as('service_role','',c=>c.query(`select 1 from public.${table}`)),{code:'42501'});
   }
   await assert.rejects(person(stranger,WS_A),{code:'42501'});
   await assert.rejects(group(stranger,WS_A),{code:'42501'});
   await assert.rejects(face(stranger,WS_A,{key:'ms:30',state:'ignored',vec:null}),{code:'42501'});
   await assert.rejects(person(owner,WS_B),{code:'42501'});
   assert.equal((await stranger(c=>c.query("update public.app_photo_people set name='가짜사람7'"))).rowCount,0);
  });
  await t.test('feature off: owner still reads and deletes own rows, cannot add or change',async()=>{
   await disallow();
   assert.ok(await count(owner,'app_photo_faces')>0);
   await assert.rejects(owner(c=>c.query("update public.app_photo_people set name='가짜사람8' where id=$1",[p1])),{code:'42501'});
   await assert.rejects(person(owner,WS_A),{code:'42501'});
   assert.equal((await owner(c=>c.query("delete from public.app_photo_faces where item_key='ms:5'"))).rowCount,1);
   await allow();
  });
  await t.test('deleting a person deletes its faces and candidate faces (no leftover vectors)',async()=>{
   await owner(c=>c.query('delete from public.app_photo_people where id=$1',[p1]));
   assert.equal((await owner(c=>c.query("select count(*)::int n from public.app_photo_faces where item_key in ('ms:1','ms:3','ms:6') or (item_key='ms:2' and face_no=0)"))).rows[0].n,0);
   assert.equal((await owner(c=>c.query("select count(*)::int n from public.app_photo_faces where person_id=$1",[p2]))).rows[0].n,1);
  });
  await t.test('deleting the workspace empties all three tables (cascade from app_workspaces)',async()=>{
   // 시험 바탕(fixture)의 다른 표들이 작업공간을 cascade로 묶지 않아 작업공간 줄 자체는 지울 수 없다 → 세 표의 작업공간 열쇠가 모두 cascade인지 카탈로그로,
   // 그리고 같은 cascade 경로(사람 → 얼굴)가 실제로 지우는 것은 앞 시험에서 확인했다.
   const rows=(await pool.query(`select conrelid::regclass::text t, confdeltype d from pg_constraint
     where contype='f' and confrelid='public.app_workspaces'::regclass and conrelid in ('public.app_photo_people'::regclass,'public.app_photo_clusters'::regclass,'public.app_photo_faces'::regclass)`)).rows;
   assert.equal(rows.length,3);
   for(const r of rows)assert.equal(r.d,'c',r.t);
   const inner=(await pool.query(`select conname, confdeltype d from pg_constraint where contype='f' and conrelid='public.app_photo_faces'::regclass and confrelid<>'public.app_workspaces'::regclass`)).rows;
   assert.equal(inner.length,3);
   for(const r of inner)assert.equal(r.d,'c',r.conname);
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
