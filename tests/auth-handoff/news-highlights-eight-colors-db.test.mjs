// Fresh local PostgreSQL only. No Supabase, Edge or production credentials. All data synthetic.
// V89-HL2 읽기 형광펜 8색 DB(20261208150000_news_highlights_eight_colors): 형광 색 검사를 다섯 색 → 여덟 색(새 셋 추가)으로 다시 만든다.
// - 승인형 DB workflow 확장 규칙(검사 교체)을 통과하고, apply 뒤 사후 확인이 모두 예. 앞 단계(20261125113000 marks)가 없으면 멈춘다.
// - 기존 다섯 색·옛 밑줄 줄은 그대로 유효(데이터 변경 없음). 새 세 색은 apply 전 거절, 뒤 받음. 모르는 색·메모 붙은 형광은 계속 거절.
// - 권한을 넓히지 않는다: 정책·표 권한·칸 권한 그대로. 남의 작업공간 주인은 내 형광을 못 보고 못 고친다. 익명·service_role은 못 본다.
// - 되돌리기는 새 세 색 줄이 있으면 멈추고(자료를 지우지 않음), 없으면 다섯 색 검사·기록을 원래대로.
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
const version='20261208150000',name='news_highlights_eight_colors',stem=version+'_'+name;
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
const OLD5=['yellow','green','blue','pink','orange'],NEW3=['deep_green','deep_blue','deep_pink'];

test('news highlights eight colors: three more colors, old rows and grants unchanged, guarded rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'news-hl-eight-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  const addOld=(user,ws)=>as('authenticated',user,c=>c.query(`insert into public.app_news_highlights(${cols}) values($1,'brief',$2,'옛 밑줄','앞','뒤','메모',null,null,null,null) returning id`,[ws,SRC]).then(r=>r.rows[0].id));
  const addPen=(user,ws,color,memo=null)=>as('authenticated',user,c=>c.query(`insert into public.app_news_highlights(${cols},mark_kind,mark_color) values($1,'brief',$2,'칠한 문장','앞','뒤',$4,null,null,null,null,'highlight',$3) returning id`,[ws,SRC,color,memo]).then(r=>r.rows[0].id));
  const guardFails=async pattern=>{const c=await pool.connect();try{await assert.rejects(c.query(migration),pattern);await c.query('rollback');}finally{c.release();}};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;

  await t.test('guard: stops without changes before the marks step (20261125113000)',async()=>{
   await guardFails(/NEWS_HIGHLIGHTS_EIGHT_COLORS_PREREQUISITE_CHANGED/);
   await pool.query(await read('supabase/migrations/20261125113000_news_highlights_marks.sql'));
  });
  const oldId=await addOld(OWNER,WS_A);
  const oldPens={};for(const c of OLD5)oldPens[c]=await addPen(OWNER,WS_A,c);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('files: rules pass (check swap only), summary 3 lines, no policies/functions/tables/grants',()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const mode of ['apply','dry-run']){
    const plan=prepareMigration({mode,version,runId:'1',root});
    assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
    assert.deepEqual(plan.newColumnGrantTables,[]);
    assert.deepEqual([...plan.createdTables],[]);
   }
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   for(const sql of [migration,rollbackSQL]){
    const code=sql.replace(/--.*$/gm,''),cut=code.indexOf('insert into supabase_migrations');
    assert.doesNotMatch(cut<0?code:code.slice(0,cut),/\bgrant\b|\brevoke\b|create (or replace )?(function|policy|trigger|table)|drop policy|disable row level security|security definer|rtw_|app_collab|\bto (anon|public|service_role)\b|using \(true\)|with check \(true\)/i);
    assert.match(code,/commit;\s*$/);
   }
  });
  await t.test('before: the five colors work, the three new ones are refused; precheck all 예',async()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   for(const c of NEW3)await assert.rejects(addPen(OWNER,WS_A,c),{code:'23514'},c);
  });
  await t.test('a changed previous step stops apply; dry-run leaves no trace',async()=>{
   await pool.query("update supabase_migrations.schema_migrations set name='x' where version='20261125113000'");
   await guardFails(/NEWS_HIGHLIGHTS_EIGHT_COLORS_PREREQUISITE_CHANGED/);
   await pool.query("update supabase_migrations.schema_migrations set name='news_highlights_marks' where version='20261125113000'");
   await pool.query(toDryRun(migration));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply: postcheck all 예; old rows untouched; eight colors accepted; others refused; second apply refused',async()=>{
   await pool.query(migration);assert.equal(await history(),1);
   await allYes(postcheck);
   const old=(await pool.query('select quote,memo,mark_kind,mark_color from public.app_news_highlights where id=$1',[oldId])).rows[0];
   assert.deepEqual(old,{quote:'옛 밑줄',memo:'메모',mark_kind:null,mark_color:null});
   for(const c of OLD5)assert.equal((await pool.query('select mark_color from public.app_news_highlights where id=$1',[oldPens[c]])).rows[0].mark_color,c);
   for(const c of [...OLD5,...NEW3])await addPen(OWNER,WS_A,c);
   for(const color of ['red','',null,'DEEP_GREEN','deep_yellow','deep-green'])await assert.rejects(addPen(OWNER,WS_A,color),{code:'23514'},String(color));
   await assert.rejects(addPen(OWNER,WS_A,'deep_blue','메모'),{code:'23514'},'highlight has no memo');
   await assert.rejects(owner(c=>c.query("update public.app_news_highlights set mark_color='deep_pink' where id=$1",[oldId])),{code:'23514'},'old underline gets no color alone');
   await guardFails(/NEWS_HIGHLIGHTS_EIGHT_COLORS_PREREQUISITE_CHANGED/);
  });
  await t.test('owner recolors to a new color; others blocked; anon and service_role see nothing',async()=>{
   const pen=oldPens.green;
   await owner(c=>c.query("update public.app_news_highlights set mark_color='deep_green',updated_at=now() where id=$1",[pen]));
   assert.equal((await owner(c=>c.query('select mark_color from public.app_news_highlights where id=$1',[pen]))).rows[0].mark_color,'deep_green');
   await assert.rejects(owner(c=>c.query("update public.app_news_highlights set mark_kind=null where id=$1",[pen])),/permission denied/);
   assert.equal((await stranger(c=>c.query('select id from public.app_news_highlights where id=$1',[pen]))).rowCount,0);
   assert.equal((await stranger(c=>c.query("update public.app_news_highlights set mark_color='deep_blue' where id=$1",[pen]))).rowCount,0);
   await assert.rejects(addPen(STRANGER,WS_A,'deep_pink'),/row-level security/);
   const theirs=await addPen(STRANGER,WS_B,'deep_blue');
   assert.deepEqual((await owner(c=>c.query('select id from public.app_news_highlights where id=$1',[theirs]))).rows,[]);
   await assert.rejects(as('anon','',c=>c.query('select mark_color from public.app_news_highlights')),/permission denied/);
   await assert.rejects(as('service_role','',c=>c.query('select mark_color from public.app_news_highlights')),/permission denied/);
  });
  await t.test('rollback stops while new-color rows exist (no data deleted), then restores the five-color check and the record',async()=>{
   const count=async()=>(await pool.query('select count(*)::int n from public.app_news_highlights')).rows[0].n;
   const n=await count();
   const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),/NEWS_HIGHLIGHTS_EIGHT_COLORS_ROLLBACK_BLOCKED/);await c.query('rollback');}finally{c.release();}
   assert.equal(await history(),1);assert.equal(await count(),n);
   await pool.query("delete from public.app_news_highlights where mark_color in ('deep_green','deep_blue','deep_pink')");
   await pool.query(rollbackSQL);
   assert.equal(await history(),0);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   await allYes(postcheck);
   for(const c2 of NEW3)await assert.rejects(addPen(OWNER,WS_A,c2),{code:'23514'},c2);
   await pool.query(migration);
   await allYes(postcheck);
  });
 }finally{
  await closePool(pool);
  await cluster?.stop();
 }
});
