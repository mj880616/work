// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real organization or record text).
// TRASH-조직기록 ②(20261208200000_org_record_trash_db, 이슈 #3636): 조직 기록·메모·타임라인 [삭제]를 휴지통으로.
// - plan(확장 규칙)·사전 조건 멈춤(앞 단계 ① 없음·바꾸는 함수 본문이 저장소와 다름·다른 삭제 트리거)·dry-run·apply·사후 확인(해시 같음)·두 번째 apply 거절.
// - 주인의 지우기(REST DELETE 모양)는 휴지통으로(0줄 응답, 행은 남고 숨음), 휴지통 목록·되살리기·영구 삭제(org_record), 조직이 휴지통이면 되살리기 거절.
// - 남의 작업공간: 남의 행을 휴지통에 넣기·목록·되살리기·영구 삭제 모두 불가. anon은 함수 실행 불가. 주인도 표시 칸을 직접 못 채움.
// - 조직 영구 삭제(cascade)는 기록을 실제로 지움. Claude 연결 '만들기' 되돌리기는 휴지통으로, 판이 다르면 CHANGED.
// - rollback(SQL Editor): 휴지통 기록을 되살린 뒤 장치를 지우고 함수 4개를 앞 원문으로(스냅숏 같음), 다시 적용 가능.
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
import {fixture,OWNER,STRANGER,WS_A,ORG_A,ORG_B} from './basket4-fixture.mjs';
import {prerequisites,UPD_A,UPD_B,OLD} from './record-one-fixture.mjs';
import {orgShapes,readerShapes,previousFunctions,tid,ORG_A2} from './org-record-trash-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261208200000',name='org_record_trash_db',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const TABLES=['app_suborganization_updates','app_suborganization_status_items','app_suborganization_timeline'];

test('org record trash db: plan, guards, dry-run, apply, delete-to-trash, list/restore/purge, owner boundary, cascade, Claude undo, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'org-record-trash-db-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261109100000_record_one_org.sql'));
  await pool.query(orgShapes);await pool.query(readerShapes);await pool.query(previousFunctions());
  await pool.query(await read('supabase/migrations/20261208100000_org_record_trash_cols.sql'));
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
  const trashed=async table=>(await q(`select id from public.${table} where deleted_at is not null order by id`)).rows.map(r=>r.id);
  const exists=async(table,id)=>(await q(`select count(*)::int n from public.${table} where id=$1`,[id])).rows[0].n===1;
  const rpc=(who,fn,...args)=>who(async c=>(await c.query(`select public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) j`,args)).rows[0].j);
  const list=who=>rpc(who,'app_trash_list','org_record');
  const del=(who,table,id)=>who(async c=>(await c.query(`delete from public.${table} where id=$1 returning id`,[id])).rowCount);
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck));

  await t.test('approval plan: expanded rules, full flow, 4 definer (trigger + 3 trash), 3 triggers, no policies',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual([...plan.review.definer].sort(),['private.app_trash_org_record_before_delete','public.app_trash_list','public.app_trash_purge','public.app_trash_restore']);
   assert.equal(plan.review.policies,0);assert.equal(plan.review.restrictive,0);assert.equal(plan.review.triggers,3);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });

  await t.test('precheck: every yes/no item is yes; hashes recorded',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   for(const k of ['owner policies hash','table grants hash','columns hash'])assert.match(beforeCheck[k],/^[0-9a-f]{32}$/,k);
  });

  await t.test('guard stops: a replaced function drifted, another delete trigger, step one missing',async()=>{
   for(const change of [
    `create or replace function public.app_trash_list(p_kind text) returns jsonb language plpgsql stable security definer set search_path = '' as $f$ begin return '[]'::jsonb; end $f$`,
    `create function public.synthetic_del() returns trigger language plpgsql as $f$ begin return old; end $f$; create trigger synthetic_del before delete on public.app_suborganization_timeline for each row execute function public.synthetic_del()`,
    `delete from supabase_migrations.schema_migrations where version = '20261208100000'`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/ORG_RECORD_TRASH_DB_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
  });

  await t.test('before apply: the owner delete still removes the row for real (old behaviour)',async()=>{
   const c=await pool.connect();
   try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[OWNER]);await c.query('set local role authenticated');
    assert.equal((await c.query('delete from public.app_suborganization_timeline where id=$1',[tid(12)])).rowCount,1);}
   finally{await c.query('rollback');c.release();}
  });

  await t.test('dry-run changes nothing; apply passes postcheck with equal hashes; second apply refused',async()=>{
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(post))assert.equal(value,/hash$/.test(item)?beforeCheck[item]:'예',item);
   assert.equal((await run('apply','9973')).ok,false);
   for(const tb of TABLES)assert.deepEqual(await trashed(tb),[],tb);
  });

  await t.test('owner delete goes to trash on all three tables: 0 rows back, row kept and hidden, listed with table and organization',async()=>{
   assert.equal(await del(owner,'app_suborganization_updates',UPD_A),0);
   assert.equal(await del(owner,'app_suborganization_status_items',tid(1)),0);
   assert.equal(await del(owner,'app_suborganization_timeline',tid(11)),0);
   assert.deepEqual(await trashed('app_suborganization_updates'),[UPD_A]);
   assert.ok(await exists('app_suborganization_status_items',tid(1)));
   const seen=await owner(async c=>(await c.query('select id from public.app_suborganization_updates order by id')).rows.map(r=>r.id));
   assert.ok(!seen.includes(UPD_A)&&seen.includes(OLD));
   const rows=await list(owner);
   assert.deepEqual(rows.map(r=>[r.id,r.table,r.organization_name,r.parent_in_trash]).sort(),[[UPD_A,'update','가상지부',false],[tid(1),'memo','가상지부',false],[tid(11),'timeline','가상지부',false]].sort());
   const memo=rows.find(r=>r.id===tid(1));assert.equal(memo.title,'합성 메모 제목');assert.equal(memo.preview,'합성 메모 본문');assert.equal(memo.kind,'org_record');
   // 다른 종류 목록은 그대로(담당조직 휴지통은 비어 있음).
   assert.deepEqual(await rpc(owner,'app_trash_list','organization'),[]);
   // 주인도 표시 칸을 직접 채우거나 휴지통 행을 고칠 수 없다.
   await assert.rejects(owner(c=>c.query('update public.app_suborganization_updates set deleted_at=now() where id=$1',[OLD])),{code:'42501'});
   assert.equal(await owner(async c=>(await c.query("update public.app_suborganization_updates set raw_text='합성' where id=$1",[UPD_A])).rowCount),0);
  });

  await t.test('another workspace: cannot trash, list, restore or purge the owner rows; anon cannot call',async()=>{
   assert.equal(await del(stranger,'app_suborganization_updates',OLD),0);
   assert.equal(await del(stranger,'app_suborganization_status_items',tid(2)),0);
   assert.deepEqual(await trashed('app_suborganization_status_items'),[tid(1)]);
   assert.deepEqual(await list(stranger),[]);
   for(const fn of ['app_trash_restore','app_trash_purge'])for(const id of [UPD_A,tid(1),tid(11)])
    await assert.rejects(rpc(stranger,fn,'org_record',id),/TRASH_NOT_FOUND/,fn+id);
   for(const fn of ['app_trash_list','app_trash_restore','app_trash_purge'])
    await assert.rejects(as('anon','',c=>c.query(fn==='app_trash_list'?`select public.${fn}('org_record')`:`select public.${fn}('org_record',$1)`,fn==='app_trash_list'?[]:[UPD_A])),{code:'42501'},fn);
   // 남의 행을 주인이 휴지통에 넣지도 못한다(소유자 정책).
   assert.equal(await del(owner,'app_suborganization_updates',UPD_B),0);
   assert.deepEqual(await trashed('app_suborganization_updates'),[UPD_A]);
   assert.ok(await exists('app_suborganization_updates',UPD_B));
   assert.ok(await exists('app_suborganization_timeline',tid(11)));
  });

  await t.test('restore brings the row back; organization in trash blocks restore but not purge; purge removes for real',async()=>{
   const r=await rpc(owner,'app_trash_restore','org_record',UPD_A);
   assert.equal(r.ok,true);assert.equal(r.table,'update');assert.equal(r.restored,1);
   assert.deepEqual(await trashed('app_suborganization_updates'),[]);
   await assert.rejects(rpc(owner,'app_trash_restore','org_record',UPD_A),/TRASH_NOT_FOUND/);
   await q('update public.app_suborganizations set deleted_at=now() where id=$1',[ORG_A]);
   assert.deepEqual((await list(owner)).map(r=>r.parent_in_trash),[true,true]);
   await assert.rejects(rpc(owner,'app_trash_restore','org_record',tid(1)),/TRASH_PARENT_IN_TRASH/);
   assert.equal((await rpc(owner,'app_trash_purge','org_record',tid(1))).table,'memo');
   assert.equal(await exists('app_suborganization_status_items',tid(1)),false);
   await q('update public.app_suborganizations set deleted_at=null where id=$1',[ORG_A]);
   assert.equal((await rpc(owner,'app_trash_restore','org_record',tid(11))).restored,1);
   assert.deepEqual(await list(owner),[]);
   await assert.rejects(rpc(owner,'app_trash_purge','org_record',OLD),/TRASH_NOT_FOUND/); // 휴지통이 아닌 행은 영구 삭제 길로 못 지운다
   assert.ok(await exists('app_suborganization_updates',OLD));
  });

  await t.test('organization delete cascade still removes its records for real (trigger depth 2)',async()=>{
   // 살아 있는 기록이 달린 조직을 지우면(외래키 cascade, 트리거 깊이 2) 기록도 실제로 지워진다 — 휴지통에 남지 않는다.
   assert.equal((await q('select deleted_at is null live from public.app_suborganization_updates where id=$1',[tid(21)])).rows[0].live,true);
   await q('delete from public.app_suborganizations where id=$1',[ORG_A2]);
   assert.equal(await exists('app_suborganization_updates',tid(21)),false);
  });

  await t.test('Claude undo of a created org record goes to trash; a changed version is refused',async()=>{
   const made=tid(31),stamp='2026-12-01T00:00:00Z';
   await q("insert into public.app_suborganization_updates(id,workspace_id,organization_id,raw_text,updated_at) values ($1,$2,$3,'클로드 합성 기록',$4)",[made,WS_A,ORG_A,stamp]);
   await q("insert into public.app_mcp_write_log(id,workspace_id,tool,kind,action,target_id,after_version) values ($1,$2,'t','org_record','create',$3,$4),($5,$2,'t','org_record','create',$6,'2020-01-01T00:00:00Z')",[tid(41),WS_A,made,stamp,tid(42),OLD]);
   assert.equal((await rpc(owner,'app_mcp_write_undo',tid(41))).ok,true);
   assert.deepEqual(await trashed('app_suborganization_updates'),[made]);
   assert.equal((await q('select undone_at is not null d from public.app_mcp_write_log where id=$1',[tid(41)])).rows[0].d,true);
   await assert.rejects(rpc(owner,'app_mcp_write_undo',tid(42)),/CHANGED/);
   assert.ok(await exists('app_suborganization_updates',OLD));
   assert.deepEqual((await list(owner)).map(r=>r.id),[made]);
  });

  await t.test('rollback (SQL Editor): trash rows come back, devices removed, previous function bodies; re-apply works',async()=>{
   await q(rollbackSQL);
   assert.equal(await history(),0);
   for(const tb of TABLES)assert.deepEqual(await trashed(tb),[],tb);
   assert.ok(await exists('app_suborganization_updates',tid(31)));
   assert.deepEqual((await q(snapshot)).rows,before);
   const again=await run('apply','9974');assert.equal(again.ok,true,again.summary);
   assert.equal(await history(),1);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
