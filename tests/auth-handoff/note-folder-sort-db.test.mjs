// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// NOR1 노트 폴더마다 정렬 기억 DB: app_note_folders.note_sort (null·changed·manual) + 서버 함수 app_note_folder_set_sort (owner만, 표 권한은 넓히지 않음).
// - 승인형 workflow의 plan·dry-run·apply가 통과(확장 규칙)하고, dry-run은 아무것도 남기지 않는다.
// - owner만 정렬을 바꾼다: 남의 폴더·없는 폴더는 같은 오류로 거절, anon·로그인 안 함 거절, 다른 값은 거절, null은 기본으로. 기록 폴더(record_role)도 같은 길.
// - 표 권한 그대로(authenticated는 note_sort를 직접 쓸 수 없고, 이름·순서 쓰기 길은 그대로), 되돌리기는 칸·검사·함수·기록만 지운다.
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
import {prepareMigration} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261211000000',name='note_folder_note_sort',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
const F1='32000000-0000-4000-8000-000000000001',F2='32000000-0000-4000-8000-000000000002',F_OTHER='32000000-0000-4000-8000-000000000003';
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

test('note folder sort: plan, dry-run, apply, owner-only function, CHECK and rollback',{timeout:150000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'note-folder-sort-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);
  await pool.query("create table public.app_notes(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id), kind text not null default 'note', archived_at timestamptz, metadata jsonb not null default '{}'::jsonb)");
  await pool.query(await read('supabase/migrations/20261028170000_note_folders.sql'));
  // 기록 폴더 모양(DB-1이 더한 칸·지킴이)을 시험 안에서 같은 뜻으로 만든다: 이름·위치·표시·지우기는 서버 몫, 그 밖 칸은 사람도.
  await pool.query(`alter table public.app_note_folders add column record_role text, add column record_ref uuid;
   create function private.t_record_folder_guard() returns trigger language plpgsql as $g$ begin
     if old.record_role is null then return case when tg_op='DELETE' then old else new end; end if;
     if tg_op='DELETE' or new.name is distinct from old.name or new.parent_id is distinct from old.parent_id or new.record_role is distinct from old.record_role then
       raise exception 'RECORD_FOLDER_SERVER_PART' using errcode='42501'; end if;
     return new; end $g$;
   create trigger t_record_folder_guard before update or delete on public.app_note_folders for each row execute function private.t_record_folder_guard();`);
  await pool.query(`insert into public.app_note_folders(id,workspace_id,name,sort_order,record_role) values ('${F1}','${WS_A}','갑 폴더',1024,null),('${F2}','${WS_A}','기록 폴더',2048,'org_root'),('${F_OTHER}','${WS_B}','남의 폴더',1024,null)`);
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const plan=(mode,run)=>prepareMigration({mode,version,runId:run,root});
  const run=(mode,id)=>runMigrationPlan(plan(mode,id),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const setSort=(sub,id,v,role='authenticated')=>as(role,sub,c=>c.query('select public.app_note_folder_set_sort($1::uuid,$2::text) r',[id,v]));
  const sortOf=async id=>(await pool.query('select note_sort from public.app_note_folders where id=$1',[id])).rows[0].note_sort;
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('before apply there is no note_sort column and no function',async()=>{
   assert.equal((await pool.query("select count(*)::int n from pg_attribute where attrelid='public.app_note_folders'::regclass and attname='note_sort' and not attisdropped")).rows[0].n,0);
   assert.equal((await pool.query("select to_regprocedure('public.app_note_folder_set_sort(uuid,text)') is null v")).rows[0].v,true);
   assert.ok(beforeCheck.length>0);
   assert.ok(beforeCheck.filter(r=>/^(예|아니오)$/.test(r.value)).every(r=>r.value==='예'),JSON.stringify(beforeCheck));
  });
  await t.test('plan accepts the migration and its companion files',()=>{
   const p=plan('apply','9970');assert.ok(p&&!p.rejected,JSON.stringify(p).slice(0,300));
  });
  await t.test('dry-run leaves schema, rows and history unchanged',async()=>{
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
  });
  await t.test('apply passes postcheck; table grants and policies unchanged',async()=>{
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   const post=(await pool.query(postcheck)).rows;
   assert.ok(post.filter(r=>/^(예|아니오)$/.test(r.value)).every(r=>r.value==='예'),JSON.stringify(post));
   const pre=Object.fromEntries(beforeCheck.map(r=>[r.item,r.value]));
   for(const r of post)if(r.item in pre&&!/^(예|아니오)$/.test(r.value))assert.equal(r.value,pre[r.item],r.item);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2",[version,name])).rows[0].n,1);
   assert.equal(await sortOf(F1),null,'existing folders start with no sort');
   assert.equal((await pool.query("select has_column_privilege('authenticated','public.app_note_folders','note_sort','insert,update') v")).rows[0].v,false,'no direct write');
   const g=(await pool.query("select has_function_privilege('anon','public.app_note_folder_set_sort(uuid,text)','execute') a, has_function_privilege('service_role','public.app_note_folder_set_sort(uuid,text)','execute') s, has_function_privilege('authenticated','public.app_note_folder_set_sort(uuid,text)','execute') u")).rows[0];
   assert.deepEqual(g,{a:false,s:false,u:true});
  });
  await t.test('the owner sets, changes and clears the sort; nothing else about the folder changes',async()=>{
   const row=async()=> (await pool.query('select name,sort_order,parent_id from public.app_note_folders where id=$1',[F1])).rows[0];
   const was=await row();
   assert.deepEqual((await setSort(OWNER,F1,'manual')).rows[0].r,{ok:true,id:F1,note_sort:'manual'});assert.equal(await sortOf(F1),'manual');
   await setSort(OWNER,F1,'changed');assert.equal(await sortOf(F1),'changed');
   await setSort(OWNER,F1,null);assert.equal(await sortOf(F1),null);
   assert.deepEqual(await row(),was);
  });
  await t.test('record folders: the person sets the sort too (the guard only keeps name, place, role and delete)',async()=>{
   await setSort(OWNER,F2,'manual');assert.equal(await sortOf(F2),'manual');
   await setSort(OWNER,F2,null);assert.equal(await sortOf(F2),null);
  });
  await t.test('others cannot: another workspace owner, unknown folder, anon, not signed in',async()=>{
   await assert.rejects(setSort(STRANGER,F1,'manual'),{code:'42501',message:/NOTE_FOLDER_SORT_FORBIDDEN/});
   await assert.rejects(setSort(OWNER,F_OTHER,'manual'),{code:'42501',message:/NOTE_FOLDER_SORT_FORBIDDEN/});
   await assert.rejects(setSort(OWNER,'32000000-0000-4000-8000-0000000000ff','manual'),{code:'42501',message:/NOTE_FOLDER_SORT_FORBIDDEN/});
   await assert.rejects(setSort('',F1,'manual'),{code:'42501'});
   await assert.rejects(setSort(OWNER,F1,'manual','anon'),{code:'42501'});
   assert.equal(await sortOf(F1),null);assert.equal(await sortOf(F_OTHER),null);
  });
  await t.test('other values are refused by the function and by the CHECK',async()=>{
   for(const v of ['','title','Manual','created'])await assert.rejects(setSort(OWNER,F1,v),{code:'22023',message:/NOTE_FOLDER_SORT_ARGS/},v);
   await assert.rejects(pool.query("update public.app_note_folders set note_sort='title' where id=$1",[F1]),{code:'23514'});
  });
  await t.test('authenticated cannot write note_sort straight into the table',async()=>{
   await assert.rejects(as('authenticated',OWNER,c=>c.query("update public.app_note_folders set note_sort='manual' where id=$1",[F1])),{code:'42501'});
   assert.equal(await sortOf(F1),null);
  });
  await t.test('rollback removes the function, check, column and record; re-apply works',async()=>{
   await setSort(OWNER,F1,'manual');
   await pool.query(rollbackSQL);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from public.app_note_folders")).rows[0].n,3,'folders stay');
   const again=await run('apply','9973');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
