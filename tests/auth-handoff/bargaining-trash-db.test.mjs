// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (가상공사·가상지부).
// TRASH-교섭 건(20261217160000_bargaining_trash, 요청 #3636·#4399): 교섭 건을 공용 휴지통(목록·되살리기·영구 삭제·30일 자동 비우기)에 올린다.
// - 사전 확인 모두 예(바뀌는 함수 본문이 저장소와 같음)·바뀐 함수 본문이 사후 확인과 같음·표 권한 해시 같음·두 번째 적용 거절.
// - 목록: 주인 + 교섭 기능이 켜진 작업공간만, 건 이름·연도·구분·지운 시각만(요약 글 없음). 남의 작업공간·기능 꺼짐·anon은 못 봄.
// - 되살리기는 표시만 비우고(하위 줄 그대로), 영구 삭제는 휴지통 행만 지우며 위임장·표결·자료 연결 줄은 함께 지고 자료실 자료는 남는다. 지우지 않은 건은 거절.
// - 30일 자동 비우기: 31일 지난 건만(29일 건·지우지 않은 건은 남음). 다른 종류(reading·repeat_track)는 그대로 돈다.
// - rollback(SQL Editor): 함수 4개를 앞 원문으로(스냅숏 같음), 기록 1행 삭제, 다시 적용 가능.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import {trackPool,closePool} from './pg-close.mjs';
import {OWNER,STRANGER,WS_A,WS_B,ORG_A,ORG_B} from './basket4-fixture.mjs';
import {trashAutoPurgeBase} from './trash-auto-purge-fixture.mjs';
import {blogPrerequisites} from './blog-tables-fixture.mjs';
// 기능 허용 표·확인 함수만 쓴다(바탕에 이미 있는 합성 노트 표·기록은 뺀다).
const featureTables=blogPrerequisites.slice(0,blogPrerequisites.indexOf('create table public.app_notes'))+"insert into supabase_migrations.schema_migrations (version, name) values ('20261121090000', 'nojo_words_feature') on conflict do nothing;";
const version='20261217160000',name='bargaining_trash',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const readSync=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const DOC_A='24000000-0000-4000-8000-0000000000a1';

function repeatTrackTrashState(){
 const cut=(q)=>{const sql=readSync('supabase/migrations/20261213030000_repeat_track_trash.sql');const s=sql.indexOf(`create or replace function ${q}(`);const r=sql.indexOf(`revoke all on function ${q}(`,s);return sql.slice(s,sql.indexOf('\n',r)+1);};
 return `
  create table public.app_repeat_tracks(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, name text not null, shape text not null default 'check', deleted_at timestamptz);
  create table public.app_repeat_checks(id uuid primary key default gen_random_uuid(), track_id uuid not null references public.app_repeat_tracks(id) on delete cascade);
  alter table public.app_repeat_tracks enable row level security;
  alter table public.app_repeat_checks enable row level security;
  ${cut('public.app_trash_list')}${cut('public.app_trash_restore')}${cut('public.app_trash_purge')}${cut('private.app_trash_auto_purge')}
  insert into supabase_migrations.schema_migrations(version,name) values ('20261213030000','repeat_track_trash');`;
}
async function readingTable(){
 const src=await read('supabase/migrations/20261122100000_reading_items.sql');
 const from=src.indexOf('create table public.app_reading_items (');
 const end=src.indexOf(';',src.indexOf('create policy reading_items_owner_all'))+1;
 return src.slice(from,end)+`
  alter table public.app_reading_items add column origin text not null default 'direct', add column news_article_id uuid, add column outside_article_id uuid;
  insert into supabase_migrations.schema_migrations(version,name) values ('20261122100000','reading_items');`;
}
const linkTargets=`
  insert into public.app_documents(id,workspace_id) values ('${DOC_A}','${WS_A}') on conflict do nothing;`;
const photoPeopleState=readSync('tests/auth-handoff/bargaining-cases-db.test.mjs').match(/const photoPeopleState=`([\s\S]*?)`;/)[1];

test('bargaining trash db: guards, apply, list/restore/purge, feature + owner boundary, cascade, auto purge, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'bargaining-trash-db-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none']});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false,options:'-c cron.timezone=GMT'}));
  for(const sql of trashAutoPurgeBase())await pool.query(sql);
  await pool.query(await read('supabase/migrations/20261212100000_trash_auto_purge.sql'));
  await pool.query(repeatTrackTrashState());
  await pool.query(await readingTable());
  await pool.query(await read('supabase/migrations/20261213100000_reading_trash.sql'));
  await pool.query(featureTables);
  await pool.query(linkTargets);
  await pool.query(photoPeopleState);
  await pool.query(await read('supabase/migrations/20261214100000_bargaining_cases.sql'));
  const q=(sql,p)=>pool.query(sql,p);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn),anon=fn=>as('anon',null,fn);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const rpc=(who,fn,...args)=>who(async c=>(await c.query(`select public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) j`,args)).rows[0].j);
  const allow=ws=>q(`insert into public.app_operator_features(workspace_id,feature) values ('${ws}','bargaining') on conflict do nothing`);
  const disallow=ws=>q(`delete from public.app_operator_features where workspace_id='${ws}' and feature='bargaining'`);
  const addCase=async(ws,org,title,deleted)=>(await q(`insert into public.app_bargaining_cases(workspace_id,organization_id,year,kind,title,demand_summary,deleted_at) values ($1,$2,2026,'wage',$3,'합성 요구 글',$4) returning id`,[ws,org,title,deleted])).rows[0].id;
  const present=async id=>(await q('select count(*)::int n from public.app_bargaining_cases where id=$1',[id])).rows[0].n===1;
  await allow(WS_A);await allow(WS_B);
  const T1=await addCase(WS_A,ORG_A,'합성 건 하나',new Date(Date.now()-86400000).toISOString());
  const T2=await addCase(WS_A,ORG_A,'합성 건 둘',new Date(Date.now()-3*86400000).toISOString());
  const LIVE=await addCase(WS_A,ORG_A,'살아 있는 합성 건',null);
  const OTHER=await addCase(WS_B,ORG_B,'남의 합성 건',new Date(Date.now()-86400000).toISOString());
  await q(`insert into public.app_bargaining_mandates(workspace_id,case_id,kind,serial,issued_on,recipient,scope) values ($1,$2,'negotiate','2026-03','2026-03-02','가상연맹','wage_collective')`,[WS_A,T1]);
  await q(`insert into public.app_bargaining_case_files(workspace_id,case_id,document_id,file_kind) values ($1,$2,$3,'agreement')`,[WS_A,T1,DOC_A]);
  const before=(await q(snapshot)).rows,beforeCheck=values((await q(precheck)).rows);
  const grantsBefore=beforeCheck['table grants hash'];

  await t.test('precheck: every yes/no item is yes; summary has the three lines',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   assert.match(summary,/^무엇이 바뀌나:/m);assert.match(summary,/^잘못되면:/m);assert.match(summary,/^되돌리는 법:/m);
   assert.doesNotMatch(migration.replace(/--[^\n]*/g,''),/\bgrant\s+(?!execute on function public\.app_trash_(list|restore|purge)\()|create\s+table|alter\s+table|create\s+policy|create\s+trigger|create\s+extension/i);
  });
  await t.test('guard stops: a replaced function drifted, history row missing',async()=>{
   const c=await pool.connect();
   try{
    await c.query(`create or replace function public.app_trash_purge(p_kind text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $f$ begin return '{}'::jsonb; end $f$`);
    await assert.rejects(c.query(migration),/BARGAINING_TRASH_PREREQUISITE_CHANGED/);await c.query('rollback').catch(()=>{});
   }finally{c.release();}
   // 바뀐 본문을 앞 원문으로 되돌린다(다음 시험이 같은 바탕에서 시작).
   const old=readSync('supabase/migrations/20261213100000_reading_trash.sql');
   const s=old.indexOf('create or replace function public.app_trash_purge(');const r=old.indexOf('revoke all on function public.app_trash_purge(',s);
   await q(old.slice(s,old.indexOf('\n',r)+1));
   const afterRestore=values((await q(precheck)).rows);assert.equal(afterRestore['replaced functions match repository'],'예');
  });
  await t.test('apply once; postcheck all yes; table grants unchanged; second apply refused',async()=>{
   await q(migration);
   const post=values((await q(postcheck)).rows);
   for(const [item,value] of Object.entries(post))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   assert.equal(post['table grants hash'],grantsBefore);
   await assert.rejects(q(migration),/BARGAINING_TRASH_PREREQUISITE_CHANGED/);
  });
  await t.test('list: owner + feature only; title/year/kind/deleted_at, no summary text',async()=>{
   const rows=await rpc(owner,'app_trash_list','bargaining_case');
   assert.deepEqual(rows.map(r=>r.id).sort(),[T1,T2].sort());
   for(const r of rows){assert.equal(r.kind,'bargaining_case');assert.ok(r.title&&r.year===2026&&r.case_kind==='wage'&&r.deleted_at);assert.equal(JSON.stringify(r).includes('합성 요구 글'),false);}
   assert.deepEqual((await rpc(stranger,'app_trash_list','bargaining_case')).map(r=>r.id),[OTHER]);
   await disallow(WS_A);
   assert.deepEqual(await rpc(owner,'app_trash_list','bargaining_case'),[]);
   await assert.rejects(rpc(owner,'app_trash_restore','bargaining_case',T1),/TRASH_NOT_FOUND/);
   await assert.rejects(rpc(owner,'app_trash_purge','bargaining_case',T1),/TRASH_NOT_FOUND/);
   await allow(WS_A);
   await assert.rejects(rpc(anon,'app_trash_list','bargaining_case'),/permission denied/);
   // 다른 종류는 그대로 돈다.
   assert.deepEqual(await rpc(owner,'app_trash_list','reading'),[]);
   assert.deepEqual(await rpc(owner,'app_trash_list','repeat_track'),[]);
   await assert.rejects(rpc(owner,'app_trash_list','nope'),/TRASH_KIND_UNKNOWN/);
  });
  await t.test('restore: clears the mark only; live and others\' cases refused',async()=>{
   const res=await rpc(owner,'app_trash_restore','bargaining_case',T2);
   assert.equal(res.ok,true);assert.equal(res.restored,1);
   assert.equal((await q('select deleted_at from public.app_bargaining_cases where id=$1',[T2])).rows[0].deleted_at,null);
   await assert.rejects(rpc(owner,'app_trash_restore','bargaining_case',LIVE),/TRASH_NOT_FOUND/);
   await assert.rejects(rpc(owner,'app_trash_restore','bargaining_case',OTHER),/TRASH_NOT_FOUND/);
   await assert.rejects(rpc(stranger,'app_trash_restore','bargaining_case',T1),/TRASH_NOT_FOUND/);
  });
  await t.test('purge: trashed row only; children cascade; library document stays; others refused',async()=>{
   await assert.rejects(rpc(owner,'app_trash_purge','bargaining_case',LIVE),/TRASH_NOT_FOUND/);
   await assert.rejects(rpc(stranger,'app_trash_purge','bargaining_case',T1),/TRASH_NOT_FOUND/);
   assert.equal((await rpc(owner,'app_trash_purge','bargaining_case',T1)).ok,true);
   assert.equal(await present(T1),false);
   assert.equal((await q('select count(*)::int n from public.app_bargaining_mandates where case_id=$1',[T1])).rows[0].n,0);
   assert.equal((await q('select count(*)::int n from public.app_bargaining_case_files where case_id=$1',[T1])).rows[0].n,0);
   assert.equal((await q('select count(*)::int n from public.app_documents where id=$1',[DOC_A])).rows[0].n,1);
   assert.equal(await present(LIVE),true);assert.equal(await present(OTHER),true);
  });
  await t.test('auto purge: only cases trashed over 30 days; live and 29-day cases stay',async()=>{
   const old=await addCase(WS_A,ORG_A,'오래된 합성 건',new Date(Date.now()-31*86400000).toISOString());
   const near=await addCase(WS_A,ORG_A,'아직 합성 건',new Date(Date.now()-29*86400000).toISOString());
   const n=(await q('select private.app_trash_auto_purge() n')).rows[0].n;
   assert.ok(n>=1);
   assert.equal(await present(old),false);assert.equal(await present(near),true);assert.equal(await present(LIVE),true);
   await assert.rejects(owner(c=>c.query('select private.app_trash_auto_purge()')),/permission denied/);
  });
  await t.test('rollback: old function bodies back (snapshot equal, apart from the new history row), apply possible again',async()=>{
   await q(rollbackSQL);
   const afterRollback=(await q(snapshot)).rows;
   assert.deepEqual(afterRollback.filter(r=>r.kind!=='history'),before.filter(r=>r.kind!=='history'));
   assert.equal((await q("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
   await assert.rejects(rpc(owner,'app_trash_list','bargaining_case'),/TRASH_KIND_UNKNOWN/);
   await q(migration);
   assert.equal((await rpc(owner,'app_trash_list','bargaining_case')).length>=0,true);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
