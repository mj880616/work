// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real business or record text).
// TRASH-사업기록 ②(20261212003000_project_record_trash_db, 이슈 #3636): 사업 기록 줄·진행 기록·진행상황 [삭제]를 휴지통으로.
// - plan(확장 규칙)·사전 조건 멈춤(앞 단계 ① 없음·바꾸는 함수 본문이 저장소와 다름·다른 삭제 트리거)·dry-run·apply·사후 확인(해시 같음)·두 번째 apply 거절.
// - 주인의 지우기(REST DELETE 모양)는 휴지통으로(0줄 응답, 행은 남고 숨음), 휴지통 목록·되살리기·영구 삭제(project_record), 사업영역이 휴지통이면 되살리기 거절.
// - 남의 작업공간: 남의 행을 휴지통에 넣기·목록·되살리기·영구 삭제 모두 불가. anon은 함수 실행 불가. 주인도 표시 칸을 직접 못 채움.
// - 같은 원래 줄 다시 넣기: 휴지통의 옛 줄을 지우고 새 줄이 들어감(주인만, 남의 작업공간 휴지통 줄은 그대로).
// - 사업영역 영구 삭제(cascade)는 기록을 실제로 지움. Claude 연결 '만들기' 되돌리기는 휴지통으로, 판이 다르면 CHANGED.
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
import {fixture,OWNER,STRANGER,WS_A,WS_B,PROJECT_A,PROJECT_A2,PROJECT_B} from './basket4-fixture.mjs';
import {prerequisites,NOTE_A,NOTE_B} from './record-one-fixture.mjs';
import {orgShapes,readerShapes as orgReaderShapes} from './org-record-trash-fixture.mjs';
import {projectTables,readerShapes,previousFunctions,pid} from './project-record-trash-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261212003000',name='project_record_trash_db',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const TABLES=['app_business_records','app_project_progress_updates','app_project_workstreams'];

test('project record trash db: plan, guards, dry-run, apply, delete-to-trash, list/restore/purge, owner boundary, same-source re-add, cascade, Claude undo, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'project-record-trash-db-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261109100000_record_one_org.sql'));
  await pool.query(await read('supabase/migrations/20261109110000_record_one_biz.sql'));
  await pool.query(orgShapes);await pool.query(orgReaderShapes);
  await pool.query(projectTables);await pool.query(readerShapes);await pool.query(previousFunctions());
  await pool.query(await read('supabase/migrations/20261210300000_project_record_trash_cols.sql'));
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
  const list=who=>rpc(who,'app_trash_list','project_record');
  const del=(who,table,id)=>who(async c=>(await c.query(`delete from public.${table} where id=$1 returning id`,[id])).rowCount);
  const addRecord=(sub,ws,space,body='합성 사업 기록',kind='user',source=null)=>as('authenticated',sub,async c=>(await c.query(
   "insert into public.app_business_records(workspace_id,space_id,day,body,source_kind,source_id) values ($1,$2,'2026-12-10',$3,$4,$5) returning id",[ws,space,body,kind,source])).rows[0]?.id);
  const REC_A=await addRecord(OWNER,WS_A,PROJECT_A,'합성   사업 기록'),REC_A2=await addRecord(OWNER,WS_A,PROJECT_A2,'둘째 사업 합성 기록'),REC_B=await addRecord(STRANGER,WS_B,PROJECT_B,'남의 사업 기록');
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck));

  await t.test('approval plan: expanded rules, full flow, 5 definer (2 triggers + 3 trash), 4 triggers, no policies',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual([...plan.review.definer].sort(),['private.app_trash_business_record_dup_before_insert','private.app_trash_project_record_before_delete','public.app_trash_list','public.app_trash_purge','public.app_trash_restore']);
   assert.equal(plan.review.policies,0);assert.equal(plan.review.restrictive,0);assert.equal(plan.review.triggers,4);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });

  await t.test('precheck: every yes/no item is yes; hashes recorded',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   for(const k of ['policies hash','table grants hash','columns hash'])assert.match(beforeCheck[k],/^[0-9a-f]{32}$/,k);
  });

  await t.test('guard stops: a replaced function drifted, another delete trigger, step one missing, a trashed row exists',async()=>{
   for(const change of [
    `create or replace function public.app_trash_purge(p_kind text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $f$ begin return '{}'::jsonb; end $f$`,
    `create function public.synthetic_del() returns trigger language plpgsql as $f$ begin return old; end $f$; create trigger synthetic_del before delete on public.app_project_workstreams for each row execute function public.synthetic_del()`,
    `delete from supabase_migrations.schema_migrations where version = '20261210300000'`,
    `update public.app_project_progress_updates set deleted_at = now() where id = '${pid(12)}'`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/PROJECT_RECORD_TRASH_DB_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
  });

  await t.test('before apply: the owner delete still removes the row for real (old behaviour)',async()=>{
   const c=await pool.connect();
   try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[OWNER]);await c.query('set local role authenticated');
    assert.equal((await c.query('delete from public.app_project_workstreams where id=$1',[pid(2)])).rowCount,1);
    assert.equal((await c.query('delete from public.app_business_records where id=$1',[REC_A2])).rowCount,1);}
   finally{await c.query('rollback');c.release();}
  });

  await t.test('dry-run changes nothing; apply passes postcheck with equal hashes; second apply refused',async()=>{
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(post))assert.equal(value,/hash$/.test(item)?beforeCheck[item]:'예',item);
   assert.equal((await run('apply','9983')).ok,false);
   for(const tb of TABLES)assert.deepEqual(await trashed(tb),[],tb);
  });

  await t.test('owner delete goes to trash on all three tables: 0 rows back, row kept and hidden, listed with table and project',async()=>{
   assert.equal(await del(owner,'app_business_records',REC_A),0);
   assert.equal(await del(owner,'app_project_progress_updates',pid(11)),0);
   assert.equal(await del(owner,'app_project_workstreams',pid(1)),0);
   assert.deepEqual(await trashed('app_business_records'),[REC_A]);
   assert.ok(await exists('app_project_workstreams',pid(1)));
   // 진행 기록이 가리키던 진행상황은 지우지 않았으므로 연결도 그대로다(실제 삭제였다면 set null).
   assert.equal((await q('select workstream_id from public.app_project_progress_updates where id=$1',[pid(11)])).rows[0].workstream_id,pid(1));
   const seen=await owner(async c=>(await c.query('select id from public.app_business_records order by id')).rows.map(r=>r.id));
   assert.ok(!seen.includes(REC_A)&&seen.includes(REC_A2));
   const rows=await list(owner);
   assert.deepEqual(rows.map(r=>[r.id,r.table,r.project_name,r.parent_in_trash]).sort(),[[REC_A,'record','가상 사업',false],[pid(11),'progress','가상 사업',false],[pid(1),'workstream','가상 사업',false]].sort());
   const rec=rows.find(r=>r.id===REC_A);assert.equal(rec.preview,'합성 사업 기록');assert.equal(rec.kind,'project_record');assert.equal(rec.project_id,PROJECT_A);assert.equal(rec.occurred_at,'2026-12-10');
   assert.equal(rows.find(r=>r.id===pid(11)).preview,'합성 진행 기록');assert.equal(rows.find(r=>r.id===pid(1)).title,'합성 진행상황');
   // 다른 종류 목록은 그대로(담당조직·조직 기록 휴지통은 비어 있음).
   assert.deepEqual(await rpc(owner,'app_trash_list','organization'),[]);
   // 주인도 표시 칸을 직접 채우거나 휴지통 행을 고칠 수 없다.
   await assert.rejects(owner(c=>c.query('update public.app_project_progress_updates set deleted_at=now() where id=$1',[pid(12)])),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_business_records set deleted_at=now() where id=$1',[REC_A2])),{code:'42501'});
   assert.equal(await owner(async c=>(await c.query("update public.app_business_records set body='합성' where id=$1",[REC_A])).rowCount),0);
  });

  await t.test('another workspace: cannot trash, list, restore or purge the owner rows; anon cannot call',async()=>{
   assert.equal(await del(stranger,'app_business_records',REC_A2),0);
   assert.equal(await del(stranger,'app_project_progress_updates',pid(12)),0);
   assert.equal(await del(stranger,'app_project_workstreams',pid(2)),0);
   assert.deepEqual(await trashed('app_project_progress_updates'),[pid(11)]);
   assert.deepEqual(await list(stranger),[]);
   for(const fn of ['app_trash_restore','app_trash_purge'])for(const id of [REC_A,pid(11),pid(1)])
    await assert.rejects(rpc(stranger,fn,'project_record',id),/TRASH_NOT_FOUND/,fn+id);
   for(const fn of ['app_trash_list','app_trash_restore','app_trash_purge'])
    await assert.rejects(as('anon','',c=>c.query(fn==='app_trash_list'?`select public.${fn}('project_record')`:`select public.${fn}('project_record',$1)`,fn==='app_trash_list'?[]:[REC_A])),{code:'42501'},fn);
   // 남의 행을 주인이 휴지통에 넣지도 못한다(소유자 정책).
   assert.equal(await del(owner,'app_business_records',REC_B),0);
   assert.equal(await del(owner,'app_project_workstreams',pid(3)),0);
   assert.deepEqual(await trashed('app_business_records'),[REC_A]);
   assert.ok(await exists('app_business_records',REC_B));assert.ok(await exists('app_project_workstreams',pid(3)));
   // 남의 휴지통 줄도 남의 목록·되살리기에서 안 보인다(남이 자기 줄을 지우면 남에게만).
   assert.equal(await del(stranger,'app_project_progress_updates',pid(13)),0);
   assert.deepEqual((await list(stranger)).map(r=>r.id),[pid(13)]);
   assert.ok(!(await list(owner)).some(r=>r.id===pid(13)));
   await assert.rejects(rpc(owner,'app_trash_restore','project_record',pid(13)),/TRASH_NOT_FOUND/);
   await assert.rejects(rpc(owner,'app_trash_purge','project_record',pid(13)),/TRASH_NOT_FOUND/);
   assert.equal((await rpc(stranger,'app_trash_restore','project_record',pid(13))).restored,1);
  });

  await t.test('restore brings the row back; project in trash blocks restore but not purge; purge removes for real',async()=>{
   const r=await rpc(owner,'app_trash_restore','project_record',REC_A);
   assert.equal(r.ok,true);assert.equal(r.table,'record');assert.equal(r.restored,1);
   assert.deepEqual(await trashed('app_business_records'),[]);
   assert.ok((await owner(async c=>(await c.query('select id from public.app_business_records')).rows.map(x=>x.id))).includes(REC_A));
   await assert.rejects(rpc(owner,'app_trash_restore','project_record',REC_A),/TRASH_NOT_FOUND/);
   await q('update public.app_spaces set deleted_at=now() where id=$1',[PROJECT_A]);
   assert.deepEqual((await list(owner)).map(r=>r.parent_in_trash),[true,true]);
   await assert.rejects(rpc(owner,'app_trash_restore','project_record',pid(11)),/TRASH_PARENT_IN_TRASH/);
   assert.equal((await rpc(owner,'app_trash_purge','project_record',pid(11))).table,'progress');
   assert.equal(await exists('app_project_progress_updates',pid(11)),false);
   await q('update public.app_spaces set deleted_at=null where id=$1',[PROJECT_A]);
   assert.equal((await rpc(owner,'app_trash_restore','project_record',pid(1))).restored,1);
   assert.deepEqual(await list(owner),[]);
   await assert.rejects(rpc(owner,'app_trash_purge','project_record',REC_A2),/TRASH_NOT_FOUND/); // 휴지통이 아닌 행은 영구 삭제 길로 못 지운다
   assert.ok(await exists('app_business_records',REC_A2));
  });

  await t.test('same-source re-add: a trashed copy of the same update is purged, a live copy still blocks, other workspaces untouched',async()=>{
   const first=await addRecord(OWNER,WS_A,PROJECT_A,'업데이트에서 온 합성 줄','update',NOTE_A);
   const theirs=await addRecord(STRANGER,WS_B,PROJECT_B,'남의 업데이트 줄','update',NOTE_B);
   // 살아 있는 같은 원래 줄이 있으면 지금처럼 고유 색인이 막는다.
   await assert.rejects(addRecord(OWNER,WS_A,PROJECT_A,'같은 업데이트 다시','update',NOTE_A),{code:'23505'});
   assert.equal(await del(owner,'app_business_records',first),0);
   assert.equal(await del(stranger,'app_business_records',theirs),0);
   assert.deepEqual((await list(owner)).map(r=>r.id),[first]);
   const second=await addRecord(OWNER,WS_A,PROJECT_A,'같은 업데이트 다시','update',NOTE_A);
   assert.ok(second&&second!==first);
   assert.equal(await exists('app_business_records',first),false);
   assert.deepEqual(await list(owner),[]);
   // 남의 작업공간 휴지통 줄은 그대로 남는다.
   assert.ok(await exists('app_business_records',theirs));
   assert.deepEqual((await list(stranger)).map(r=>r.id),[theirs]);
   // 다른 작업공간 번호로 넣어 보려 해도(소유자 정책이 막음) 남의 휴지통 줄을 건드리지 못한다.
   await assert.rejects(addRecord(OWNER,WS_B,PROJECT_B,'남의 자리에 넣기','update',NOTE_B));
   assert.ok(await exists('app_business_records',theirs));
   assert.equal(await del(owner,'app_business_records',second),0);
   assert.equal((await rpc(owner,'app_trash_purge','project_record',second)).table,'record');
  });

  await t.test('project delete cascade still removes its records for real (trigger depth 2)',async()=>{
   // 살아 있는 기록이 달린 사업영역을 지우면(외래키 cascade, 트리거 깊이 2) 기록도 실제로 지워진다 — 휴지통에 남지 않는다.
   assert.ok(await exists('app_business_records',REC_A2));
   await q('delete from public.app_spaces where id=$1',[PROJECT_A2]);
   assert.equal(await exists('app_business_records',REC_A2),false);
  });

  await t.test('Claude undo of a created business record goes to trash; a changed version is refused',async()=>{
   const made=await addRecord(OWNER,WS_A,PROJECT_A,'클로드 합성 줄');
   const stamp=(await q('select updated_at::text u from public.app_business_records where id=$1',[made])).rows[0].u;
   await q("insert into public.app_mcp_write_log(id,workspace_id,tool,kind,action,target_id,after_version) values ($1,$2,'t','business_record','create',$3,$4),($5,$2,'t','business_record','create',$6,'2020-01-01T00:00:00Z')",[pid(41),WS_A,made,stamp,pid(42),REC_A]);
   assert.equal((await rpc(owner,'app_mcp_write_undo',pid(41))).ok,true);
   assert.ok((await trashed('app_business_records')).includes(made));
   assert.equal((await q('select undone_at is not null d from public.app_mcp_write_log where id=$1',[pid(41)])).rows[0].d,true);
   await assert.rejects(rpc(owner,'app_mcp_write_undo',pid(42)),/CHANGED/);
   assert.ok(await exists('app_business_records',REC_A));
   assert.deepEqual((await list(owner)).map(r=>r.id),[made]);
  });

  await t.test('rollback (SQL Editor): trash rows come back, devices removed, previous function bodies; re-apply works',async()=>{
   await del(owner,'app_project_workstreams',pid(2));
   await q(rollbackSQL);
   assert.equal(await history(),0);
   for(const tb of TABLES)assert.deepEqual(await trashed(tb),[],tb);
   assert.ok(await exists('app_project_workstreams',pid(2)));
   assert.deepEqual((await q(snapshot)).rows,before);
   const again=await run('apply','9984');assert.equal(again.ok,true,again.summary);
   assert.equal(await history(),1);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
