// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('A 폴더'·'01. 업무 메모').
// WNROOT(20261214170000_work_root_enable, 요청 #4393, 설계 docs/design/work-notes-library.md 6절 1번):
// 통화(calls) 작업공간 하나의 맨 위 노트 폴더 '01. 업무메모'/'01. 업무 메모' 하나만 work_root로 켜고, 기존 거울 트리거가 같은 거래에서 업무 자료 폴더 거울을 만든다.
// - 승인형 DB workflow 규칙(확장 흐름)을 통과하고, dry-run은 아무것도 안 바꾸며, apply 뒤 사후 확인이 모두 예.
// - 앞 단계(work_notes_mirror)가 없거나, calls가 하나가 아니거나, 맞는 폴더가 0개·2개 이상이거나, 다른 폴더가 켜져 있으면 멈춘다(아무것도 안 씀).
// - 이미 그 폴더가 켜져 있으면 그대로(결과 같음). 다른 작업공간·옛 하위 폴더·노트 자리는 그대로. 권한을 넓히지 않는다.
// - 되돌리기는 끄기 함수와 같은 길: 표시만 풀고 폴더·노트는 남기며 기록 1행을 지운다.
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
import {recordShape,noteFolderTree,libraryShape} from './work-notes-fixture.mjs';
import {prepareMigration,toDryRun,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261214170000',name='work_root_enable',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const ROOT='2e100000-0000-4000-8000-000000000001',OLD='2e100000-0000-4000-8000-000000000002',PLAIN='2e100000-0000-4000-8000-000000000003';
const ROOT_B='2e100000-0000-4000-8000-00000000000b';
const LA='2f100000-0000-4000-8000-00000000000a',LA1='2f100000-0000-4000-8000-0000000000a1',LB='2f100000-0000-4000-8000-00000000000b',LT='2f100000-0000-4000-8000-0000000000ff';
const N1='2d200000-0000-4000-8000-000000000001';

const readRole=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;

test('WNROOT: one-time enable of the work notes folder builds the mirror, guards stop, rollback releases marks',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'work-root-enable-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(recordShape);await pool.query(noteFolderTree);await pool.query(libraryShape);await pool.query(readRole);
  for(const m of ['20261203120000_note_parent','20261209170000_note_subnote_depth3','20261210100000_record_notes_mirror'])
   await pool.query(await read('supabase/migrations/'+m+'.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=(sql,args=[])=>as('authenticated',OWNER,c=>c.query(sql,args));
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const allYes=async sql=>{for(const r of await readOnly(sql))assert.equal(r.ok,'예',r.item);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  const tree=async ws=>(await pool.query(`select f.name,f.record_role r,p.name parent from public.app_note_folders f left join public.app_note_folders p on p.id=f.parent_id
    where f.workspace_id=$1 order by f.name`,[ws])).rows.map(x=>[x.name,x.r,x.parent]);
  const body=migration.replace(/^begin;/,'').replace(/commit;\s*$/,'');
  const inTx=async(setup,fn)=>{const c=await pool.connect();try{await c.query('begin');for(const s of setup)await c.query(s);return await fn(c);}finally{await c.query('rollback');c.release();}};
  const stops=(setup,pattern)=>inTx(setup,c=>assert.rejects(c.query(body),pattern));

  await t.test('guard: stops before work_notes_mirror (20261214090000) is recorded',async()=>{
   await stops([],/WORK_ROOT_ENABLE_PREREQUISITE_CHANGED/);
   await pool.query(await read('supabase/migrations/20261214090000_work_notes_mirror.sql'));
  });

  // 합성 자료: 운영자(calls) = WS_A. 업무 자료 폴더 셋(휴지통 하나 따로), 노트 '01. 업무 메모' + 옛 하위 폴더 + 다른 맨 위 폴더 + 그 안 노트.
  // 다른 작업공간(WS_B)에도 같은 이름 폴더가 있지만 건드리지 않는다.
  await pool.query("insert into public.app_operator_features values ($1,'calls')",[WS_A]);
  await pool.query("insert into public.app_library_folders(id,workspace_id,name,sort_order) values ($1,$3,'A 폴더',1),($2,$3,'B 폴더',2)",[LA,LB,WS_A]);
  await pool.query("insert into public.app_library_folders(id,workspace_id,parent_id,name,sort_order) values ($1,$3,$2,'A-1 폴더',1)",[LA1,LA,WS_A]);
  await pool.query("insert into public.app_library_folders(id,workspace_id,name,sort_order,deleted_at,deleted_root_id) values ($1,$2,'휴지통 폴더',3,now(),$1)",[LT,WS_A]);
  await pool.query("insert into public.app_note_folders(id,workspace_id,name) values ($1,$2,'01. 업무 메모'),($3,$2,'다른 폴더')",[ROOT,WS_A,PLAIN]);
  await pool.query("insert into public.app_note_folders(id,workspace_id,parent_id,name) values ($1,$2,$3,'옛 폴더')",[OLD,WS_A,ROOT]);
  await pool.query("insert into public.app_note_folders(id,workspace_id,name) values ($1,$2,'01. 업무메모')",[ROOT_B,WS_B]);
  await pool.query("insert into public.app_notes(id,workspace_id,title,metadata) values ($1,$2,'노트1',jsonb_build_object('folder_id',$3::text,'folder','옛 폴더'))",[N1,WS_A,OLD]);
  const notesBefore=(await pool.query('select id,metadata,deleted_at from public.app_notes order by id')).rows;
  const treeB=await tree(WS_B);
  const before=(await pool.query(snapshot)).rows;

  await t.test('files: workflow rules (expanded flow), summary 3 lines, no grants/functions/policies, no fixed id or mail, snapshot reads catalogs only',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const mode of ['apply','dry-run']){const plan=prepareMigration({mode,version,runId:'1',root});assert.equal(plan.flow,'full');assert.deepEqual([...plan.createdTables],[]);}
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   const code=migration.replace(/--.*$/gm,'').replace(/insert into supabase_migrations[\s\S]*$/,''); // 기록 줄의 설명 글('no … grant …')은 빼고 본다
   assert.doesNotMatch(code,/\bgrant\b|\brevoke\b|create (or replace )?(function|policy|trigger|table|index)|disable row level security|security definer|alter table|drop |rtw_|set_config/i);
   assert.match(code,/where o\.feature = 'calls'/,'workspace chosen inside SQL from the operator allow table');
   assert.doesNotMatch(rollbackSQL.replace(/--.*$/gm,''),/delete from public\.app_note(s|_folders)\b|drop |alter table|grant|revoke/i,'rollback keeps folders and notes, no schema change');
   for(const text of [migration,precheck,postcheck,snapshot,rollbackSQL,summary]){
    assert.doesNotMatch(text,/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,'no fixed id');
    assert.doesNotMatch(text,/@/,'no mail');
   }
   assert.doesNotMatch(snapshot.replace(/--.*$/gm,''),/from public\./i,'snapshot reads no app table');
   // 확인 SQL은 이름 글자를 꺼내지 않는다(같은지 세기만).
   for(const sql of [precheck,postcheck])assert.doesNotMatch(sql.replace(/--.*$/gm,''),/select[^;]*\bf\.name\s*(,|as|\|\|)/i);
  });

  await t.test('guards stop without writing: second calls workspace, zero or two matching folders, another folder already on',async()=>{
   await stops(["insert into public.app_operator_features values ('"+WS_B+"','calls')"],/WORK_ROOT_ENABLE_WORKSPACE_NOT_SINGLE/);
   await stops(["delete from public.app_operator_features where feature='calls'"],/WORK_ROOT_ENABLE_WORKSPACE_NOT_SINGLE/);
   await stops(["update public.app_note_folders set name='01. 업무 노트' where id='"+ROOT+"'"],/WORK_ROOT_ENABLE_FOLDER_NOT_SINGLE/);
   await stops(["update public.app_note_folders set name='01. 업무메모' where id='"+PLAIN+"'"],/WORK_ROOT_ENABLE_FOLDER_NOT_SINGLE/);
   // 맞는 이름이어도 맨 위가 아니면 세지 않는다.
   await stops(["update public.app_note_folders set name='옛', parent_id=null where id='"+OLD+"'","update public.app_note_folders set name='01. 업무메모', parent_id='"+PLAIN+"' where id='"+ROOT+"'"],/WORK_ROOT_ENABLE_FOLDER_NOT_SINGLE/);
   await stops(["update public.app_note_folders set record_role='work_root' where id='"+PLAIN+"'"],/WORK_ROOT_ENABLE_OTHER_FOLDER_ON/);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from public.app_note_folders where record_role is not null")).rows[0].n,0);
  });

  await t.test('already on (same folder): passes and keeps the same result',async()=>{
   await inTx(["update public.app_note_folders set record_role='work_root' where id='"+ROOT+"'"],async c=>{
    const n=async()=>(await c.query("select count(*)::int n from public.app_note_folders where record_role='work'")).rows[0].n;
    assert.equal(await n(),3);
    await c.query(body.replace(/insert into supabase_migrations[\s\S]*$/,''));
    assert.equal(await n(),3);
   });
  });

  await t.test('precheck as the read-only role; dry-run changes nothing; apply passes postcheck; second apply refused',async()=>{
   const v=values(await readOnly(precheck));
   for(const [item,value] of Object.entries(v))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   assert.equal(v['matching top folders'],'1');
   assert.equal(v['work root folders'],'0');assert.equal(v['work mirror folders'],'0');assert.equal(v['mirror pending'],'0');
   assert.equal(v['library folders to mirror'],'3','trash folder not counted');
   await allYes(postcheck);
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.equal(await history(),0);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from public.app_note_folders where record_role is not null")).rows[0].n,0);
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   assert.equal(await history(),1);
   await allYes(postcheck);
   assert.deepEqual(await tree(WS_A),[['01. 업무 메모','work_root',null],['A 폴더','work','01. 업무 메모'],['A-1 폴더','work','A 폴더'],
    ['B 폴더','work','01. 업무 메모'],['다른 폴더',null,null],['옛 폴더',null,'01. 업무 메모']]);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_folders where record_role=$1',['work'])).rows[0].n,Number(v['library folders to mirror']),'made = precheck count');
   assert.deepEqual(await tree(WS_B),treeB,'other workspace untouched');
   assert.deepEqual((await pool.query('select id,metadata,deleted_at from public.app_notes order by id')).rows,notesBefore,'note stays in the old folder');
   assert.equal((await run('apply','9973')).ok,false);
   await stops([],/WORK_ROOT_ENABLE_PREREQUISITE_CHANGED/);
  });

  await t.test('after enable the mirror follows the library; no API role gains rights',async()=>{
   await owner("update public.app_library_folders set name='A 새이름' where id=$1",[LA]);
   assert.ok((await tree(WS_A)).some(([n,r])=>n==='A 새이름'&&r==='work'));
   await assert.rejects(owner("update public.app_note_folders set record_role=null where id=$1",[ROOT]),/permission denied/);
   await assert.rejects(as('authenticated',STRANGER,c=>c.query('select public.app_note_work_root_set($1,false)',[ROOT])),/WORK_ROOT_NOT_FOUND/);
   await allYes(postcheck);
  });

  await t.test('rollback (SQL Editor) releases the marks like the turn-off function; folders and notes stay',async()=>{
   await pool.query(rollbackSQL);
   assert.equal(await history(),0);
   await allYes(postcheck);
   assert.equal((await pool.query("select count(*)::int n from public.app_note_folders where record_role is not null")).rows[0].n,0);
   assert.ok((await tree(WS_A)).some(([n,r])=>n==='A 새이름'&&r===null),'ex-mirror folder stays as a plain folder');
   assert.deepEqual((await pool.query('select id,metadata,deleted_at from public.app_notes order by id')).rows,notesBefore);
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_sync_marks')).rows[0].n,0);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   await inTx([],c=>assert.rejects(c.query(rollbackSQL.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/WORK_ROOT_ENABLE_ROLLBACK_BLOCKED/));
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
