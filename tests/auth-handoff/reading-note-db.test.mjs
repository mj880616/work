// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real names, addresses or article text).
// SAVEDWRITE ①(20261217193000_reading_note, 요청 #4607, 설계 docs/design/saved-write.md E1): 저장한 글 줄이 내 노트 한 장을 가리킨다.
// - plan(확장 규칙)·사전 확인 모두 예·사전 조건 멈춤·dry-run·apply·사후 확인(표 권한·정책·트리거 그대로)·두 번째 apply 거절.
// - 적용 전에는 주소 없는 줄을 넣을 수 없고 노트 넣기 함수도 없다(고치기 전 실패).
// - 주인: 내 노트 → 줄 하나(같은 작업공간, 읽음, origin note, 주소 없음). 같은 노트 다시 = 같은 줄(새 줄 없음), 휴지통이면 되살림.
// - 거절: 남의 작업공간 노트(주인 아님), 휴지통 노트, 노트 아닌 종류, 없는 id, anon 실행, 화면이 note_id·origin을 직접 넣기·고치기, 주소 없는 일반 줄.
// - 휴지통: 노트 줄 [삭제]는 휴지통으로(기존 가로채기). 노트를 영구 삭제하면 줄도 함께 지워짐.
// - 기존 줄(주소 글·보관 글)은 그대로, 같은 주소 다시 넣기 트리거는 노트 줄에 아무것도 안 함.
// - rollback(SQL Editor): 노트 줄이 있으면 멈춤, 없으면 스냅숏과 같게.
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
import {OWNER,STRANGER,WS_A,WS_B} from './basket4-fixture.mjs';
import {trashAutoPurgeBase} from './trash-auto-purge-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261217193000',name='reading_note',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const ART='5b000000-0000-4000-8000-000000000001';
const N_A1='5c000000-0000-4000-8000-000000000001',N_A2='5c000000-0000-4000-8000-000000000002',N_A3='5c000000-0000-4000-8000-000000000003';
const N_TRASH='5c000000-0000-4000-8000-000000000004',N_WORK='5c000000-0000-4000-8000-000000000005',N_B='5c000000-0000-4000-8000-000000000006';
const N_GONE='5c000000-0000-4000-8000-000000000007';

// 꾸준히 휴지통(20261213030000) 운영 판 — reading-trash-db.test.mjs와 같은 바탕(그 판 위에 저장한 글 휴지통 20261213100000을 진짜로 올린다).
function cutFn(file,qualified){
 const sql=readFileSync(new URL('../../supabase/migrations/'+file+'.sql',import.meta.url),'utf8');
 const start=sql.indexOf(`create or replace function ${qualified}(`);
 if(start<0)throw new Error(`${qualified} not in ${file}`);
 const revoke=sql.indexOf(`revoke all on function ${qualified}(`,start);
 return sql.slice(start,sql.indexOf('\n',revoke)+1);
}
function repeatTrackTrashState(){
 const src='20261213030000_repeat_track_trash';
 return `
  create table public.app_repeat_tracks(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, name text not null, shape text not null default 'check', deleted_at timestamptz);
  create table public.app_repeat_checks(id uuid primary key default gen_random_uuid(), track_id uuid not null references public.app_repeat_tracks(id) on delete cascade);
  alter table public.app_repeat_tracks enable row level security;
  alter table public.app_repeat_checks enable row level security;
  ${cutFn(src,'public.app_trash_list')}
  ${cutFn(src,'public.app_trash_restore')}
  ${cutFn(src,'public.app_trash_purge')}
  ${cutFn(src,'private.app_trash_auto_purge')}
  insert into supabase_migrations.schema_migrations(version,name) values ('20261213030000','repeat_track_trash');`;
}
async function readingTable(){
 const src=await read('supabase/migrations/20261122100000_reading_items.sql');
 const from=src.indexOf('create table public.app_reading_items (');
 const end=src.indexOf(';',src.indexOf('create policy reading_items_owner_all'))+1;
 if(from<0||end<=from)throw new Error('reading_items table part not found');
 return src.slice(from,end)+`
  alter table public.app_reading_items add column origin text not null default 'direct', add column news_article_id uuid, add column outside_article_id uuid;
  alter table public.app_reading_items add constraint app_reading_items_origin_check check (origin in ('direct', 'news', 'outside'));
  insert into supabase_migrations.schema_migrations(version,name) values ('20261122100000','reading_items');`;
}

test('reading note db: plan, guards, dry-run, apply, owner-only add, other workspace refused, shape checks, trash, cascade, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'reading-note-db-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false,options:'-c cron.timezone=GMT'}));
  for(const sql of trashAutoPurgeBase())await pool.query(sql);
  await pool.query(await read('supabase/migrations/20261212100000_trash_auto_purge.sql'));
  await pool.query(repeatTrackTrashState());
  await pool.query(await readingTable());
  await pool.query(await read('supabase/migrations/20261213100000_reading_trash.sql'));
  const q=(sql,p)=>pool.query(sql,p);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const summary=await read('docs/'+stem+'.summary.md');
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,rid)=>runMigrationPlan(prepareMigration({mode,version,runId:rid,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const history=async()=>(await q('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  const addNote=(who,id)=>who(async c=>(await c.query('select public.app_reading_add_note($1) j',[id])).rows[0].j);
  const add=(sub,ws,url,title='합성 글')=>as('authenticated',sub,async c=>(await c.query(
   'insert into public.app_reading_items(workspace_id,url,title,site) values ($1,$2,$3,$4) returning id',[ws,url,title,'가상 매체'])).rows[0]?.id);
  const noteRows=async()=>(await q('select count(*)::int n from public.app_reading_items where note_id is not null')).rows[0].n;

  // 합성 노트: 내 노트 셋, 내 휴지통 노트, 내 업무일지 줄(종류 work), 남의 노트, 영구 삭제할 내 노트.
  await q(`insert into public.app_notes(id,workspace_id,raw_text,kind,deleted_at) values
   ('${N_A1}','${WS_A}','직접 쓴 합성 글 하나','note',null),('${N_A2}','${WS_A}','직접 쓴 합성 글 둘','note',null),('${N_A3}','${WS_A}','직접 쓴 합성 글 셋','note',null),
   ('${N_TRASH}','${WS_A}','휴지통 합성 노트','note',now()),('${N_WORK}','${WS_A}','업무일지 합성 줄','work',null),
   ('${N_B}','${WS_B}','남의 합성 노트','note',null),('${N_GONE}','${WS_A}','영구 삭제할 합성 노트','note',null)`);
  const A1=await add(OWNER,WS_A,'https://example.test/a1','합성 주소 글'),B1=await add(STRANGER,WS_B,'https://example.test/b1','남의 합성 글');
  const L1=(await q("insert into public.app_reading_items(workspace_id,url,title,origin,news_article_id) values ($1,'https://example.test/l1','보관한 합성 기사','news',$2) returning id",[WS_A,ART])).rows[0].id;
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck));
  const oldRows=(await q('select id,url,origin,title from public.app_reading_items order by id')).rows;

  await t.test('approval plan: expanded rules, full flow, one definer function, no trigger, no policy, summary three lines',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual([...plan.review.definer],['public.app_reading_add_note']);
   assert.equal(plan.review.triggers,0);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration,/\bgrant\s+(?!execute on function public\.app_reading_add_note\(uuid\) to authenticated;)/i);
   assert.doesNotMatch(migration,/create\s+(or\s+replace\s+)?policy|create\s+trigger/i);
   assert.equal(summary.trim().split('\n').length,3);
   for(const head of ['무엇이 바뀌나:','잘못되면:','되돌리는 법:'])assert.ok(summary.includes(head),head);
  });

  await t.test('precheck: every yes/no item is yes',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   assert.match(beforeCheck['table grants hash'],/^[0-9a-f]{32}$/);
  });

  await t.test('before apply (fails before the fix): no add-note function, a row without an address is refused',async()=>{
   await assert.rejects(addNote(owner,N_A1),{code:'42883'});
   await assert.rejects(owner(c=>c.query('insert into public.app_reading_items(workspace_id,url) values ($1,null)',[WS_A])),{code:'23502'});
  });

  await t.test('guard stops: reading trash missing, origin check drifted, a note column already there',async()=>{
   for(const change of [
    `delete from supabase_migrations.schema_migrations where version = '20261213100000'`,
    `alter table public.app_reading_items drop constraint app_reading_items_origin_check; alter table public.app_reading_items add constraint app_reading_items_origin_check check (origin in ('direct','news','outside','other'))`,
    `alter table public.app_reading_items add column note_id uuid`,
    `create function public.app_reading_add_note(p uuid) returns jsonb language sql as $f$ select '{}'::jsonb $f$`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/READING_NOTE_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
  });

  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9801');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await q(snapshot)).rows,before);assert.equal(await history(),0);
  });

  await t.test('apply passes postcheck with the same grants, policies and triggers; second apply refused; old rows kept',async()=>{
   const apply=await run('apply','9802');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(post))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   for(const k of ['table grants hash','policies hash','triggers'])assert.equal(post[k],beforeCheck[k],k);
   assert.equal((await run('apply','9803')).ok,false);
   assert.deepEqual((await q('select id,url,origin,title from public.app_reading_items order by id')).rows,oldRows);
  });

  let R1;
  await t.test('owner adds own note: one row in the note workspace, read, no address; again = same row',async()=>{
   const first=await addNote(owner,N_A1);
   assert.equal(first.created,true);assert.ok(first.saved_at);R1=first.id;
   assert.deepEqual(Object.keys(first).sort(),['created','id','saved_at']);
   const row=(await q('select workspace_id::text ws,origin,url,note_id::text n,read_at is not null r,body,news_article_id from public.app_reading_items where id=$1',[R1])).rows[0];
   assert.deepEqual(row,{ws:WS_A,origin:'note',url:null,n:N_A1,r:true,body:null,news_article_id:null});
   const again=await addNote(owner,N_A1);
   assert.deepEqual({id:again.id,created:again.created},{id:R1,created:false});
   assert.equal(await noteRows(),1);
   // 주인 화면(REST)에서 보이고, 읽음·사업영역 같은 기존 칸은 고칠 수 있다.
   assert.equal((await owner(c=>c.query('select count(*)::int n from public.app_reading_items where note_id=$1',[N_A1]))).rows[0].n,1);
   assert.equal((await owner(c=>c.query('update public.app_reading_items set read_at=null where id=$1',[R1]))).rowCount,1);
  });

  await t.test('refused: other workspace note, trashed note, non-note kind, unknown id, null, anon; stranger cannot see the row',async()=>{
   for(const id of [N_B,N_TRASH,N_WORK,'5c000000-0000-4000-8000-0000000000ff',null])
    await assert.rejects(addNote(owner,id),e=>e.code==='42501'&&/READING_NOTE_NOT_ALLOWED/.test(e.message),String(id));
   // 남이 내 노트를 넣으려 해도 거절(같은 오류) — 남의 작업공간에 줄이 생기지 않는다.
   await assert.rejects(addNote(stranger,N_A2),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query('select public.app_reading_add_note($1)',[N_A2])),{code:'42501'});
   assert.equal((await stranger(c=>c.query('select count(*)::int n from public.app_reading_items where note_id is not null'))).rows[0].n,0);
   assert.equal((await stranger(c=>c.query('update public.app_reading_items set read_at=now() where id=$1',[R1]))).rowCount,0);
   assert.equal((await q('select count(*)::int n from public.app_reading_items where workspace_id=$1 and note_id is not null',[WS_B])).rows[0].n,0);
  });

  await t.test('screen cannot set note or origin directly; shape check refuses mixed rows',async()=>{
   await assert.rejects(owner(c=>c.query('insert into public.app_reading_items(workspace_id,note_id) values ($1,$2)',[WS_A,N_A2])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("insert into public.app_reading_items(workspace_id,url,origin) values ($1,'https://example.test/x','note')",[WS_A])),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_reading_items set note_id=$1 where id=$2',[N_A2,A1])),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_reading_items set url=null where id=$1',[A1])),{code:'42501'});
   // 주소 없는 일반 줄 — 화면 넣기도 거절(모양 검사).
   await assert.rejects(owner(c=>c.query('insert into public.app_reading_items(workspace_id,url) values ($1,null)',[WS_A])),{code:'23514'});
   // 서버 쪽에서도 모양이 어긋난 줄은 못 넣는다(노트 줄에 주소·원래 글·원문 사본, 노트 없는 'note').
   for(const sql of [
    `insert into public.app_reading_items(workspace_id,origin,note_id,url) values ('${WS_A}','note','${N_A3}','https://example.test/n')`,
    `insert into public.app_reading_items(workspace_id,origin,note_id,news_article_id) values ('${WS_A}','note','${N_A3}','${ART}')`,
    `insert into public.app_reading_items(workspace_id,origin,note_id,body,body_state,body_at) values ('${WS_A}','note','${N_A3}','글','ok',now())`,
    `insert into public.app_reading_items(workspace_id,origin) values ('${WS_A}','note')`,
    `insert into public.app_reading_items(workspace_id,origin,note_id) values ('${WS_A}','direct','${N_A3}')`,
    `insert into public.app_reading_items(workspace_id,origin,note_id) values ('${WS_A}','note','${N_A1}')`,
   ])await assert.rejects(q(sql),e=>['23514','23505'].includes(e.code),sql);
   // 화면이 고칠 수 있는 원문 사본 칸으로 노트 줄에 본문을 채우는 것도 모양 검사가 막는다.
   await assert.rejects(owner(c=>c.query("update public.app_reading_items set body='글',body_state='ok',body_at=now() where id=$1",[R1])),{code:'23514'});
  });

  await t.test('delete goes to trash; adding the same note again brings it back; same-address trigger untouched',async()=>{
   assert.equal((await owner(c=>c.query('delete from public.app_reading_items where id=$1',[R1]))).rowCount,0);
   assert.ok((await q('select deleted_at from public.app_reading_items where id=$1',[R1])).rows[0].deleted_at);
   assert.equal((await owner(c=>c.query('select count(*)::int n from public.app_reading_items where id=$1',[R1]))).rows[0].n,0);
   const back=await addNote(owner,N_A1);
   assert.deepEqual({id:back.id,created:back.created},{id:R1,created:false});
   assert.equal((await q('select deleted_at from public.app_reading_items where id=$1',[R1])).rows[0].deleted_at,null);
   // 주소 글은 그대로 넣고 지울 수 있다(기존 동작).
   const A9=await add(OWNER,WS_A,'https://example.test/a9');assert.ok(A9);
  });

  await t.test('note purged for good removes its row (cascade); note in trash keeps the row',async()=>{
   const g=(await addNote(owner,N_GONE)).id;
   await owner(c=>c.query('delete from public.app_notes where id=$1',[N_GONE]));
   assert.equal((await q('select count(*)::int n from public.app_reading_items where id=$1',[g])).rows[0].n,1);
   await q('delete from public.app_notes where id=$1',[N_GONE]);
   assert.equal((await q('select count(*)::int n from public.app_reading_items where id=$1',[g])).rows[0].n,0);
   // 남의 줄·보관 글은 그대로.
   assert.equal((await q('select count(*)::int n from public.app_reading_items where id in ($1,$2)',[B1,L1])).rows[0].n,2);
  });

  await t.test('rollback stops while note rows exist; after they are gone it returns to the snapshot',async()=>{
   await assert.rejects(q(rollbackSQL),/READING_NOTE_ROLLBACK_BLOCKED: note rows exist/);
   assert.equal(await history(),1);
   await q("begin; update public.app_reading_items set deleted_at = now() where note_id is not null and deleted_at is null; delete from public.app_reading_items where note_id is not null; commit;");
   await q(rollbackSQL);
   assert.deepEqual((await q(snapshot)).rows,before);
   for(const [item,value] of Object.entries(values(await readOnly(precheck))))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
