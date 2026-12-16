// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// PHO3 ②(요청 #4092) DB(20261211081000_photo_word_fixes): 자동 찾는 말이 사람이 고친·지운 말을 배운다 — through the approved DB workflow runner.
// 지킬 것: 고친 짝 → 다음 자동 말은 고친 말로, 지운 자동 말은 같은 사진에 다시 안 붙음(글자 크기 달라도), 짝 없이 3장 지운 말은 안 붙음,
// 되돌리면 지운 수가 줄어듦, 배운 것은 작업공간 주인만(남의 작업공간 0·anon·service_role 없음), 되돌리기 = snapshot 그대로.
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
const version='20261211081000',name='photo_word_fixes',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;

test('photo word fixes db: plan, dry-run, apply, learned fix, hidden stays out, often removed stops, owner only, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'photo-word-fixes-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  // 폰 앱이 하는 넣기: 겹침 무시(PostgREST resolution=ignore-duplicates와 같은 on conflict do nothing).
  const addAuto=(key,word,ws=WS_A,who=owner)=>who(c=>c.query("insert into public.app_photo_words(workspace_id,source,item_key,word,origin,label,score) values ($1,'phone',$2,$3,'auto','clip:1:food-0001',0.9) on conflict (workspace_id,source,item_key,word) do nothing",[ws,key,word]));
  const addMe=(key,word)=>owner(c=>c.query("insert into public.app_photo_words(workspace_id,source,item_key,word,origin) values ($1,'phone',$2,$3,'me')",[WS_A,key,word]));
  const hide=(key,word)=>owner(c=>c.query("update public.app_photo_words set hidden_at=now(),updated_at=now() where item_key=$1 and word=$2",[key,word]));
  const unhide=(key,word)=>owner(c=>c.query("update public.app_photo_words set hidden_at=null,updated_at=now() where item_key=$1 and word=$2",[key,word]));
  const wordsOf=key=>owner(c=>c.query("select word,origin,hidden_at is not null hidden from public.app_photo_words where item_key=$1 order by word",[key])).then(r=>r.rows);
  const learn=(from,to,ws=WS_A,who=owner)=>who(c=>c.query('select public.app_photo_word_learn($1,$2,$3)',[ws,from,to]));
  const fixes=()=>owner(c=>c.query('select from_word,to_word,hides from public.app_photo_word_fixes order by from_word')).then(r=>r.rows);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, definer functions listed for review',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.equal(plan.review.definer.length,3);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });
  await t.test('precheck: all yes before apply',()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused',async()=>{
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   const pre=Object.fromEntries(beforeCheck.map(r=>[r.item,r.value])),post=Object.fromEntries((await readOnly(postcheck)).map(r=>[r.item,r.value]));
   assert.equal(post['photo words grants hash'],pre['photo words grants hash']);
   assert.equal(post['photo words policies hash'],pre['photo words policies hash']);
   assert.equal((await run('apply','9983')).ok,false);
  });
  await t.test('learned fix: an auto word the owner changed is attached as the changed word next time (still auto)',async()=>{
   await addAuto('ms:1','가짜개');
   await hide('ms:1','가짜개');await addMe('ms:1','가짜고양이');await learn('가짜개','가짜고양이');
   await addAuto('ms:2','가짜개');
   assert.deepEqual(await wordsOf('ms:2'),[{word:'가짜고양이',origin:'auto',hidden:false}]);
   // 그 사진에 고친 말이 이미 있으면 겹쳐 넣지 않는다.
   await addMe('ms:3','가짜고양이');await addAuto('ms:3','가짜개');
   assert.deepEqual(await wordsOf('ms:3'),[{word:'가짜고양이',origin:'me',hidden:false}]);
   // 같은 자동 말을 다시 고치면 마지막 짝으로.
   await learn('가짜개','가짜삵');await addAuto('ms:4','가짜개');
   assert.deepEqual(await wordsOf('ms:4'),[{word:'가짜삵',origin:'auto',hidden:false}]);
   // 같은 말로 '고침'(글자 크기만)은 짝이 아니다.
   await learn('Dog','dog');assert.equal((await fixes()).some(f=>f.from_word==='dog'),false);
  });
  await t.test('hidden auto word never comes back on the same photo, also with other letter case',async()=>{
   await addAuto('ms:10','Fake');await hide('ms:10','Fake');
   await addAuto('ms:10','fake');await addAuto('ms:10','Fake');
   assert.deepEqual(await wordsOf('ms:10'),[{word:'Fake',origin:'auto',hidden:true}]);
  });
  await t.test('removed without a fix on 3 photos: no more in this workspace; undo lowers the count',async()=>{
   for(const k of ['ms:21','ms:22','ms:23'])await addAuto(k,'가짜흐림');
   await hide('ms:21','가짜흐림');await hide('ms:22','가짜흐림');
   await addAuto('ms:24','가짜흐림');
   assert.deepEqual(await wordsOf('ms:24'),[{word:'가짜흐림',origin:'auto',hidden:false}],'2 removals still attach');
   await hide('ms:23','가짜흐림');
   assert.equal((await fixes()).find(f=>f.from_word==='가짜흐림').hides,3);
   await addAuto('ms:25','가짜흐림');
   assert.deepEqual(await wordsOf('ms:25'),[],'3 removals stop it');
   await unhide('ms:23','가짜흐림');
   assert.equal((await fixes()).find(f=>f.from_word==='가짜흐림').hides,2);
   await addAuto('ms:26','가짜흐림');
   assert.deepEqual(await wordsOf('ms:26'),[{word:'가짜흐림',origin:'auto',hidden:false}]);
   // 사람이 넣는 내 말은 막지 않는다.
   await hide('ms:23','가짜흐림');await addMe('ms:27','가짜흐림');
   assert.deepEqual(await wordsOf('ms:27'),[{word:'가짜흐림',origin:'me',hidden:false}]);
  });
  await t.test('fixes are owner only: stranger reads 0, cannot learn into or read the owner workspace, its own phone words are not changed by them',async()=>{
   assert.equal((await stranger(c=>c.query('select count(*)::int n from public.app_photo_word_fixes'))).rows[0].n,0);
   await assert.rejects(learn('가짜개','가짜말',WS_A,stranger),{code:'42501'});
   await assert.rejects(learn('가짜개','가짜말',WS_B,owner),{code:'42501'});
   assert.equal((await stranger(c=>c.query("update public.app_photo_words set hidden_at=now() where workspace_id=$1",[WS_A]))).rowCount,0);
   await assert.rejects(owner(c=>c.query("insert into public.app_photo_word_fixes(workspace_id,from_word,to_word) values ($1,'가짜','가짜2')",[WS_A])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("update public.app_photo_word_fixes set hides=0")),{code:'42501'});
   await assert.rejects(owner(c=>c.query("delete from public.app_photo_word_fixes")),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query('select 1 from public.app_photo_word_fixes')),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query("select public.app_photo_word_learn($1,'a','b')",[WS_A])),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query('select 1 from public.app_photo_word_fixes')),{code:'42501'});
   await assert.rejects(owner(c=>c.query('select private.app_photo_words_auto_fix()')),{code:'42501'});
   // 남의 작업공간에 자동 말을 넣으려 하면 기존 RLS가 거절(트리거가 다른 작업공간 짝을 쓰지 않음).
   await assert.rejects(addAuto('ms:90','가짜개',WS_A,stranger),{code:'42501'});
   await assert.rejects(learn(' ','가짜'),{code:'22023'});
  });
  await t.test('rollback returns to the snapshot and keeps photo words',async()=>{
   const n=(await pool.query('select count(*)::int n from public.app_photo_words')).rows[0].n;
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query('select count(*)::int n from public.app_photo_words')).rows[0].n,n);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
