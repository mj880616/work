// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real names, addresses or article text).
// TRASH-저장한글(20261213100000_reading_trash, 이슈 #3636 4단계): 저장한 글(직접 넣은 글) [삭제]를 휴지통으로.
// - plan(확장 규칙)·사전 확인 모두 예·사전 조건 멈춤(바꾸는 함수 본문이 저장소와 다름·이 표에 다른 트리거·자동 비우기 없음·모르는 DEFINER 함수가 이 표를 읽음)
//   ·dry-run·apply·사후 확인(표 권한 해시 같음)·두 번째 apply 거절.
// - 주인의 지우기(REST DELETE 모양)는 휴지통으로(0줄 응답, 행은 남고 숨음). 읽을 거리에서 보관한 글(원래 글 연결 있음)의 지우기는 지금처럼 실제로 지움.
// - 휴지통 목록(제목·매체·주소만, 본문 없음)·되살리기·영구 삭제(reading). 남의 작업공간 행은 휴지통에 넣기·목록·되살리기·영구 삭제 모두 불가, anon은 실행 불가.
//   주인도 표시 칸을 직접 채우거나 휴지통 행을 고칠 수 없음.
// - 같은 주소 다시 넣기: 주인이 넣으면 휴지통의 옛 줄을 지우고 새 줄(남의 작업공간 휴지통 줄은 그대로). 읽을 거리에서 같은 주소를 다시 보관(소유자 권한 연결)하면 휴지통 줄이 되살아남.
// - 작업공간 삭제(cascade)는 글을 실제로 지움. 30일 자동 비우기에 저장한 글이 들어감(31일 지난 것만, 29일 것은 남음).
// - 꾸준히 휴지통(20261213030000) 위에 올라간다: 적용 뒤에도 종류 repeat_track 목록·되살리기·영구 삭제·30일 비우기가 그대로 돈다.
// - rollback(SQL Editor): 휴지통 글을 되살린 뒤 장치를 지우고 함수 4개를 앞 원문(20261213030000)으로(스냅숏 같음), 다시 적용 가능.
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
const version='20261213100000',name='reading_trash',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const ART='5a000000-0000-4000-8000-000000000001',ART2='5a000000-0000-4000-8000-000000000002';

// 꾸준히 휴지통(20261213030000)이 적용된 운영 판: 휴지통 함수 4개는 그 migration 원문을 그대로 잘라 만든다(사전 확인의 본문 해시가 운영과 같아야 함).
// 꾸준히 표는 함수가 쓰는 칸만 합성(이름·모양·지운 시각, '했음' 줄의 항목 연결 cascade).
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

// 저장한 글 표: 20261122100000 원문의 표·색인·권한·정책 부분 + 원래 글 연결 칸(20261122230000의 칸 이름만, 공용 기사 표 없이 합성).
async function readingTable(){
 const src=await read('supabase/migrations/20261122100000_reading_items.sql');
 const from=src.indexOf('create table public.app_reading_items (');
 const end=src.indexOf(';',src.indexOf('create policy reading_items_owner_all'))+1;
 if(from<0||end<=from)throw new Error('reading_items table part not found');
 return src.slice(from,end)+`
  alter table public.app_reading_items add column origin text not null default 'direct', add column news_article_id uuid, add column outside_article_id uuid;
  insert into supabase_migrations.schema_migrations(version,name) values ('20261122100000','reading_items');`;
}

test('reading trash db: plan, guards, dry-run, apply, delete-to-trash, linked rows, list/restore/purge, owner boundary, same-url re-add, relink, cascade, auto purge, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'reading-trash-db-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false,options:'-c cron.timezone=GMT'}));
  for(const sql of trashAutoPurgeBase())await pool.query(sql);
  await pool.query(await read('supabase/migrations/20261212100000_trash_auto_purge.sql'));
  await pool.query(repeatTrackTrashState());
  await pool.query(await readingTable());
  const q=(sql,p)=>pool.query(sql,p);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,rid)=>runMigrationPlan(prepareMigration({mode,version,runId:rid,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const history=async()=>(await q('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  const trashed=async()=>(await q('select id from public.app_reading_items where deleted_at is not null order by id')).rows.map(r=>r.id);
  const exists=async id=>(await q('select count(*)::int n from public.app_reading_items where id=$1',[id])).rows[0].n===1;
  const rpc=(who,fn,...args)=>who(async c=>(await c.query(`select public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) j`,args)).rows[0].j);
  const list=who=>rpc(who,'app_trash_list','reading');
  const del=(who,id)=>who(async c=>(await c.query('delete from public.app_reading_items where id=$1 returning id',[id])).rowCount);
  const add=(sub,ws,url,title='합성 글')=>as('authenticated',sub,async c=>(await c.query(
   'insert into public.app_reading_items(workspace_id,url,title,site) values ($1,$2,$3,$4) returning id',[ws,url,title,'가상 매체'])).rows[0]?.id);
  const A1=await add(OWNER,WS_A,'https://example.test/a1','합성 글 하나'),A2=await add(OWNER,WS_A,'https://example.test/a2','합성 글 둘');
  const A3=await add(OWNER,WS_A,'https://example.test/a3','합성 글 셋'),B1=await add(STRANGER,WS_B,'https://example.test/b1','남의 합성 글');
  // 읽을 거리에서 보관한 글(원래 글 연결 있음) — 서버 함수(소유자 권한)가 넣는 모양.
  const L1=(await q("insert into public.app_reading_items(workspace_id,url,title,origin,news_article_id) values ($1,'https://example.test/l1','보관한 합성 기사','news',$2) returning id",[WS_A,ART])).rows[0].id;
  await q("update public.app_reading_items set body='합성 본문',body_state='ok',body_at=now() where id=$1",[A1]);
  let A4,A5;
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck));

  await t.test('approval plan: expanded rules, full flow, 7 definer (3 triggers + 3 trash + auto purge), 3 triggers, one restrictive policy',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual([...plan.review.definer].sort(),['private.app_trash_auto_purge','private.app_trash_reading_before_delete','private.app_trash_reading_dup_before_insert','private.app_trash_reading_relink_before_update','public.app_trash_list','public.app_trash_purge','public.app_trash_restore']);
   assert.equal(plan.review.restrictive,1);assert.equal(plan.review.triggers,3);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration,/\bgrant\s+(?!execute on function public\.app_trash_(list|restore|purge)\()/i);
  });

  await t.test('precheck: every yes/no item is yes; grants hash recorded',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   assert.match(beforeCheck['table grants hash'],/^[0-9a-f]{32}$/);
  });

  await t.test('guard stops: a replaced function drifted, another trigger on the table, auto purge missing, an unknown definer reader',async()=>{
   for(const change of [
    `create or replace function public.app_trash_purge(p_kind text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $f$ begin return '{}'::jsonb; end $f$`,
    `create or replace function private.app_trash_auto_purge() returns integer language plpgsql security definer set search_path = '' as $f$ begin return 0; end $f$`,
    `create function public.synthetic_upd() returns trigger language plpgsql as $f$ begin return new; end $f$; create trigger synthetic_upd before update on public.app_reading_items for each row execute function public.synthetic_upd()`,
    `delete from supabase_migrations.schema_migrations where version = '20261212100000'`,
    `delete from supabase_migrations.schema_migrations where version = '20261213030000'`,
    `create function public.synthetic_leak() returns setof text language sql security definer set search_path = '' as $f$ select title from public.app_reading_items $f$`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/READING_TRASH_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
  });

  await t.test('before apply: the owner delete still removes the row for real (old behaviour)',async()=>{
   const c=await pool.connect();
   try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[OWNER]);await c.query('set local role authenticated');
    assert.equal((await c.query('delete from public.app_reading_items where id=$1',[A3])).rowCount,1);}
   finally{await c.query('rollback');c.release();}
  });

  await t.test('dry-run changes nothing; apply passes postcheck with equal grants hash; second apply refused',async()=>{
   const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
   const apply=await run('apply','9992');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(post))assert.equal(value,/hash$/.test(item)?beforeCheck[item]:'예',item);
   assert.equal((await run('apply','9993')).ok,false);
   assert.deepEqual(await trashed(),[]);
  });

  await t.test('owner delete of a direct row goes to trash: 0 rows back, kept and hidden, listed with title, site and url (no body)',async()=>{
   assert.equal(await del(owner,A1),0);
   assert.deepEqual(await trashed(),[A1]);assert.ok(await exists(A1));
   const seen=await owner(async c=>(await c.query('select id from public.app_reading_items order by id')).rows.map(r=>r.id));
   assert.ok(!seen.includes(A1)&&seen.includes(A2)&&seen.includes(L1));
   const rows=await list(owner);
   assert.equal(rows.length,1);
   assert.deepEqual([rows[0].kind,rows[0].id,rows[0].title,rows[0].site,rows[0].url,rows[0].workspace_id],['reading',A1,'합성 글 하나','가상 매체','https://example.test/a1',WS_A]);
   assert.ok(rows[0].deleted_at&&rows[0].saved_at);assert.equal(rows[0].body,undefined);
   // 다른 종류 목록은 그대로.
   assert.deepEqual(await rpc(owner,'app_trash_list','project_record'),[]);
   // 주인도 표시 칸을 직접 채우거나 휴지통 행을 고칠 수 없다.
   await assert.rejects(owner(c=>c.query('update public.app_reading_items set deleted_at=now() where id=$1',[A2])),{code:'42501'});
   assert.equal(await owner(async c=>(await c.query("update public.app_reading_items set title='합성' where id=$1",[A1])).rowCount),0);
  });

  await t.test('a row saved from the reader (linked article) is still deleted for real',async()=>{
   assert.equal(await del(owner,L1),1);
   assert.equal(await exists(L1),false);assert.deepEqual(await trashed(),[A1]);
  });

  await t.test('another workspace: cannot trash, list, restore or purge the owner rows; anon cannot call',async()=>{
   assert.equal(await del(stranger,A2),0);
   assert.deepEqual(await trashed(),[A1]);
   assert.deepEqual(await list(stranger),[]);
   for(const fn of ['app_trash_restore','app_trash_purge'])await assert.rejects(rpc(stranger,fn,'reading',A1),/TRASH_NOT_FOUND/,fn);
   for(const fn of ['app_trash_list','app_trash_restore','app_trash_purge'])
    await assert.rejects(as('anon','',c=>c.query(fn==='app_trash_list'?`select public.${fn}('reading')`:`select public.${fn}('reading',$1)`,fn==='app_trash_list'?[]:[A1])),{code:'42501'},fn);
   for(const fn of ['private.app_trash_reading_before_delete()','private.app_trash_reading_dup_before_insert()','private.app_trash_reading_relink_before_update()','private.app_trash_auto_purge()'])
    for(const role of ['authenticated','anon','service_role'])assert.equal((await q('select has_function_privilege($1,$2,$3) ok',[role,fn,'execute'])).rows[0].ok,false,role+fn);
  });

  await t.test('restore brings the row back with its body; purge removes only trash rows',async()=>{
   const r=await rpc(owner,'app_trash_restore','reading',A1);assert.equal(r.restored,1);
   assert.deepEqual(await trashed(),[]);
   assert.equal(await owner(async c=>(await c.query('select body from public.app_reading_items where id=$1',[A1])).rows[0].body),'합성 본문');
   await assert.rejects(rpc(owner,'app_trash_purge','reading',A1),/TRASH_NOT_FOUND/); // 살아 있는 줄은 영구 삭제 길로 지우지 않는다
   await assert.rejects(rpc(owner,'app_trash_restore','reading',A1),/TRASH_NOT_FOUND/);
   assert.equal(await del(owner,A1),0);
   assert.deepEqual(await rpc(owner,'app_trash_purge','reading',A1),{ok:true,kind:'reading',id:A1});
   assert.equal(await exists(A1),false);
  });

  await t.test('same url again: owner insert purges the owner trash row; another workspace trash row with the url stays',async()=>{
   assert.equal(await del(owner,A2),0);assert.equal(await del(stranger,B1),0);
   const again=await add(OWNER,WS_A,'https://example.test/a2','합성 글 둘 다시');
   assert.ok(again&&again!==A2);assert.equal(await exists(A2),false);
   assert.deepEqual(await trashed(),[B1]);
   // 남의 작업공간에 같은 주소로 넣으려 해도(소유자 정책이 막음) 휴지통 줄은 그대로다.
   await assert.rejects(add(OWNER,WS_B,'https://example.test/b1'),{code:'42501'});
   assert.deepEqual(await trashed(),[B1]);
   assert.equal((await rpc(stranger,'app_trash_restore','reading',B1)).restored,1);
  });

  await t.test('saving the same url from the reader (owner-rights link) brings the trashed row back',async()=>{
   A4=await add(OWNER,WS_A,'https://example.test/a4','합성 글 넷');
   assert.equal(await del(owner,A4),0);assert.deepEqual(await trashed(),[A4]);
   // private.app_reading_keep_row와 같은 고치기(소유자 권한): 같은 주소의 원래 글 없는 줄에 연결만 채운다.
   await q("update public.app_reading_items r set news_article_id=$2, updated_at=now() where r.workspace_id=$1 and r.url='https://example.test/a4' and r.news_article_id is null and r.outside_article_id is null",[WS_A,ART2]);
   assert.deepEqual(await trashed(),[]);
   assert.ok((await owner(async c=>(await c.query('select id from public.app_reading_items where id=$1',[A4])).rows)).length===1);
   // 다른 고치기는 휴지통 표시를 건드리지 않는다.
   A5=await add(OWNER,WS_A,'https://example.test/a5','합성 글 다섯');
   assert.equal(await del(owner,A5),0);
   await q("update public.app_reading_items set title='합성 고침' where id=$1",[A5]);
   assert.deepEqual(await trashed(),[A5]);
  });

  await t.test('a delete inside another delete (cascade, trigger depth 2) removes the row for real',async()=>{
   const c=await pool.connect();
   try{await c.query('begin');
    // 작업공간 삭제 cascade와 같은 깊이: 다른 표의 트리거 안에서 지우면 가로채기를 지나 실제로 지워진다.
    await c.query(`create table public.synthetic_parent(id uuid primary key);
      create function public.synthetic_parent_gone() returns trigger language plpgsql as $f$ begin delete from public.app_reading_items where id = old.id; return old; end $f$;
      create trigger synthetic_parent_gone after delete on public.synthetic_parent for each row execute function public.synthetic_parent_gone();`);
    await c.query('insert into public.synthetic_parent(id) values ($1)',[A4]);
    await c.query('delete from public.synthetic_parent where id=$1',[A4]);
    assert.equal((await c.query('select count(*)::int n from public.app_reading_items where id=$1',[A4])).rows[0].n,0);
   }finally{await c.query('rollback');c.release();}
   assert.ok(await exists(A4));
  });

  await t.test('30-day auto purge removes reading rows older than 30 days only',async()=>{
   const A6=await add(OWNER,WS_A,'https://example.test/a6','합성 글 여섯');
   assert.equal(await del(owner,A6),0);
   await q("update public.app_reading_items set deleted_at=now()-interval '31 days' where id=$1",[A5]);
   await q("update public.app_reading_items set deleted_at=now()-interval '29 days' where id=$1",[A6]);
   const n=(await q('select private.app_trash_auto_purge() n')).rows[0].n;
   assert.ok(n>=1);
   assert.equal(await exists(A5),false);assert.ok(await exists(A6));
   assert.deepEqual(await trashed(),[A6]);
  });

  await t.test('repeat track trash (20261213030000) still works after apply: list, restore, purge, 30-day auto purge',async()=>{
   const [T1,T2,T3]=(await q(`insert into public.app_repeat_tracks(workspace_id,name,deleted_at) values ($1,'합성 꾸준히 하나',now()),($1,'합성 꾸준히 둘',now()),($1,'합성 꾸준히 셋',now()-interval '31 days') returning id`,[WS_A])).rows.map(r=>r.id);
   await q('insert into public.app_repeat_checks(track_id) values ($1),($1)',[T1]);
   const rows=await rpc(owner,'app_trash_list','repeat_track');
   assert.deepEqual(rows.map(r=>r.id).sort(),[T1,T2,T3].sort());
   assert.equal(rows.find(r=>r.id===T1).child_count,2);
   assert.deepEqual(await rpc(stranger,'app_trash_list','repeat_track'),[]);
   assert.equal((await rpc(owner,'app_trash_restore','repeat_track',T1)).restored,1);
   assert.deepEqual(await rpc(owner,'app_trash_purge','repeat_track',T2),{ok:true,kind:'repeat_track',id:T2});
   await assert.rejects(rpc(stranger,'app_trash_purge','repeat_track',T3),/TRASH_NOT_FOUND/);
   await q('select private.app_trash_auto_purge()');
   assert.equal((await q('select count(*)::int n from public.app_repeat_tracks where id=any($1)',[[T2,T3]])).rows[0].n,0);
   assert.equal((await q('select count(*)::int n from public.app_repeat_checks where track_id=$1',[T1])).rows[0].n,2);
   await q('delete from public.app_repeat_tracks where id=$1',[T1]);
  });

  await t.test('rollback restores trashed rows, removes the trash parts and returns to the previous functions; can apply again',async()=>{
   await q(rollbackSQL);
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
   assert.equal(await owner(async c=>(await c.query("select count(*)::int n from public.app_reading_items where url='https://example.test/a6'")).rows[0].n),1);
   assert.equal(values(await readOnly(precheck))['replaced functions match repository'],'예');
   const again=await run('apply','9994');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop();
 }
});
