// Fresh local PostgreSQL only. No Supabase, Edge or production credentials. All data synthetic.
// HLS1 요약·시사점 칸 형광펜 DB(20261209230000_news_highlights_part): 밑줄 표에 '어느 칸' 칸(source_part) 하나.
// - 승인형 DB workflow 규칙(기존 표의 새 칸 권한)을 통과하고, apply 뒤 사후 확인이 모두 예. 앞 단계(20261125113000 marks)가 없으면 멈춘다.
// - 옛 줄은 그대로(비움 = 본문). 칸 값은 summary·implications만. 넣을 때만 정하고 고치지 못한다.
// - 권한을 넓히지 않는다: 자기 작업공간 주인만 넣고 읽는다. 남의 작업공간 주인은 못 보고 못 넣는다. 익명·service_role은 못 본다.
// - 되돌리기: 요약·시사점 줄이 있으면 자료를 지우지 않고 멈추고, 없으면 칸·검사·칸 권한·기록을 원래대로.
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
import {askSchema,askChain} from './ask-web2-fixture.mjs';
import {prepareMigration,toDryRun,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
const version='20261209230000',name='news_highlights_part',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;
const SRC='31000000-0000-4000-8000-000000000001';
const BEFORE=['20261029061500_ask_web2.sql','20261108070000_news_highlights.sql','20261115194000_news_highlights_note.sql','20261122100000_reading_items.sql','20261125010000_news_highlights_brief.sql'];

test('news highlights part: summary/implications column, owner only, insert only, guarded rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'news-hl-part-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false,max:8}));
  await pool.query(fixture);await pool.query(prerequisites);await pool.query(askSchema);
  for(const file of [...askChain,...BEFORE])await pool.query(await read('supabase/migrations/'+file));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  async function as(role,user,fn){const c=await pool.connect();try{await c.query('begin');await c.query('set local role '+role);if(user)await c.query(`select set_config('request.jwt.claim.sub',$1,true)`,[user]);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const allYes=async sql=>{for(const r of await readOnly(sql))assert.equal(r.ok,'예',r.item);};
  const cols='workspace_id,source_type,source_id,quote,quote_prefix,quote_suffix,memo,source_title,source_media,source_date,source_url';
  const addPen=(user,ws,{part,color='yellow'}={})=>as('authenticated',user,c=>c.query(`insert into public.app_news_highlights(${cols},mark_kind,mark_color${part===undefined?'':',source_part'}) values($1,'news',$2,'칠한 문장','앞','뒤',null,null,null,null,null,'highlight',$3${part===undefined?'':',$4'}) returning id`,part===undefined?[ws,SRC,color]:[ws,SRC,color,part]).then(r=>r.rows[0].id));
  const guardFails=async pattern=>{const c=await pool.connect();try{await assert.rejects(c.query(migration),pattern);await c.query('rollback');}finally{c.release();}};

  await t.test('guard: stops without changes before the marks step (20261125113000)',async()=>{
   await guardFails(/NEWS_HIGHLIGHTS_PART_PREREQUISITE_CHANGED/);
   await pool.query(await read('supabase/migrations/20261125113000_news_highlights_marks.sql'));
  });
  const oldId=await addPen(OWNER,WS_A);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('files: rules pass (new column grant), summary 3 lines, no policies/functions/tables',()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const mode of ['apply','dry-run']){
    const plan=prepareMigration({mode,version,runId:'1',root});
    assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
    assert.deepEqual(plan.newColumnGrantTables,['app_news_highlights']);
    assert.deepEqual([...plan.createdTables],[]);
   }
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/create (or replace )?(function|policy|trigger|table)|drop policy|disable row level security|security definer|rtw_|app_collab|\bto (anon|public|service_role)\b|using \(true\)|with check \(true\)|grant update/i);
   assert.match(code,/commit;\s*$/);
  });
  await t.test('precheck yes, apply passes postcheck, old row stays body (empty), second apply refused',async()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   await allYes(postcheck); // 적용 전에도 기록·칸이 함께 없음
   await pool.query(migration);
   await allYes(postcheck);
   assert.equal((await pool.query('select source_part from public.app_news_highlights where id=$1',[oldId])).rows[0].source_part,null);
   await guardFails(/NEWS_HIGHLIGHTS_PART_PREREQUISITE_CHANGED/);
  });
  let sum;
  await t.test('owner marks summary/implications; values checked; part fixed; others blocked',async()=>{
   sum=await addPen(OWNER,WS_A,{part:'summary'});
   const imp=await addPen(OWNER,WS_A,{part:'implications',color:'blue'});
   const got=(await owner(c=>c.query('select id,source_part from public.app_news_highlights where id = any($1) order by source_part',[[sum,imp]]))).rows;
   assert.deepEqual(got.map(r=>r.source_part),['implications','summary']);
   for(const part of ['body','SUMMARY','','memo'])await assert.rejects(addPen(OWNER,WS_A,{part}),{code:'23514'},part);
   await assert.rejects(owner(c=>c.query("update public.app_news_highlights set source_part='implications' where id=$1",[sum])),/permission denied/);
   await assert.rejects(owner(c=>c.query("update public.app_news_highlights set source_part=null where id=$1",[sum])),/permission denied/);
   // 색 바꾸기·지우기는 그대로 된다.
   await owner(c=>c.query("update public.app_news_highlights set mark_color='pink',updated_at=now() where id=$1",[sum]));
   // 남의 작업공간: 내 줄을 못 보고 못 지우고, 내 작업공간에 칠하지도 못한다.
   assert.equal((await stranger(c=>c.query('select id from public.app_news_highlights where id=$1',[sum]))).rowCount,0);
   assert.equal((await stranger(c=>c.query('delete from public.app_news_highlights where id=$1',[sum]))).rowCount,0);
   await assert.rejects(addPen(STRANGER,WS_A,{part:'summary'}),/row-level security/);
   const theirs=await addPen(STRANGER,WS_B,{part:'summary'});
   assert.deepEqual((await owner(c=>c.query('select id from public.app_news_highlights where id=$1',[theirs]))).rows,[]);
   await assert.rejects(as('anon','',c=>c.query('select source_part from public.app_news_highlights')),/permission denied/);
   await assert.rejects(as('service_role','',c=>c.query('select source_part from public.app_news_highlights')),/permission denied/);
   assert.equal((await owner(c=>c.query('delete from public.app_news_highlights where id=$1',[imp]))).rowCount,1);
  });
  await t.test('rollback: blocked while summary rows exist (no data lost); then restores snapshot',async()=>{
   {const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),/NEWS_HIGHLIGHTS_PART_ROLLBACK_BLOCKED/);await c.query('rollback');}finally{c.release();}}
   assert.equal((await pool.query('select count(*)::int as n from public.app_news_highlights where source_part is not null')).rows[0].n,2);
   await pool.query('delete from public.app_news_highlights where source_part is not null');
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   await allYes(postcheck);
   assert.deepEqual((await pool.query('select id from public.app_news_highlights where id=$1',[oldId])).rows.map(r=>r.id),[oldId]);
   await pool.query(migration);
   await allYes(postcheck);
  });
 }finally{
  await closePool(pool);
  await cluster?.stop();
 }
});
