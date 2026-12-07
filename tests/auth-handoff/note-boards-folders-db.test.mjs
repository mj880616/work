// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic.
// NOTE-보드폴더(20261205140000_note_boards_folders): 새 표 2개 — 승인형 workflow 흐름(plan·dry-run·apply·postcheck), owner 경계, 폴더 100단·지우면 한 단 위로,
// 보드 100개 한도, 보드 id·바탕색 검사, 옛 화면 기억 목록 옮기기(개수·바탕색·옛 칸 그대로), anon 거절, 되돌리기 뒤 카탈로그 원래대로.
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
import {prepareMigration,toDryRun,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261205140000',name='note_boards_folders',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
const F1='33000000-0000-4000-8000-000000000001',F2='33000000-0000-4000-8000-000000000002',F3='33000000-0000-4000-8000-000000000003',F_OTHER='33000000-0000-4000-8000-000000000009';
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const prerequisites=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  create function auth.jwt() returns jsonb language sql stable
    as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  revoke usage on schema private from service_role;
  create table public.app_profiles(user_id uuid primary key,display_name text,view_prefs jsonb,created_at timestamptz default now(),updated_at timestamptz default now());
  insert into public.app_profiles(user_id,display_name) values ('${OWNER}','소유자'),('${STRANGER}','남');`;

test('note boards folders db: plan, dry-run, apply, copy of old list, owner-only, folder tree, 100 boards, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'note-boards-folders-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  // 옛 화면 기억: 소유자는 보드 3개(하나는 바탕색, 하나는 잘못된 이름이라 건너뜀), 남은 비어 있음.
  const oldPrefs={note_boards:[{id:'b1a2b3c4',name:'가짜 보드 하나'},{id:'bq0q0q0q',name:'가짜 보드 둘'},{id:'b9z9z9z9',name:'가짜 보드 셋'}],note_board_bg:{bq0q0q0q:'sky'}};
  await pool.query('update public.app_profiles set view_prefs=$2 where user_id=$1',[OWNER,JSON.stringify(oldPrefs)]);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,sql,params=[]){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true)",[sub||'',JSON.stringify({sub:sub||undefined})]);await c.query('set local role '+role);const r=await c.query(sql,params);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('files: expanded rules, 3 functions, no grants to anon or public, summary 3 lines',()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');
   assert.equal([...plan.functions].length,3);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
  });
  await t.test('precheck yes, dry-run changes nothing, apply passes postcheck, second apply refused',async()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   const post=await readOnly(postcheck);
   for(const r of post)if(/^(예|아니오)$/.test(r.ok))assert.equal(r.ok,'예',r.item);
   assert.equal((await run('apply','9973')).ok,false);
  });
  await t.test('old list copied once: ids, names, order, color; old column untouched',async()=>{
   const rows=(await pool.query('select workspace_id,id,name,sort_order,bg,folder_id from public.app_note_boards order by sort_order')).rows;
   assert.deepEqual(rows.map(r=>[r.workspace_id,r.id,r.name,r.sort_order,r.bg,r.folder_id]),[
    [WS_A,'b1a2b3c4','가짜 보드 하나',1024,null,null],[WS_A,'bq0q0q0q','가짜 보드 둘',2048,'sky',null],[WS_A,'b9z9z9z9','가짜 보드 셋',3072,null,null]]);
   assert.deepEqual((await pool.query('select view_prefs from public.app_profiles where user_id=$1',[OWNER])).rows[0].view_prefs,oldPrefs);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_board_folders')).rows[0].n,0);
  });
  await t.test('owner only: stranger and anon see nothing and write nothing',async()=>{
   assert.equal((await as('authenticated',OWNER,'select count(*)::int n from public.app_note_boards'))[0].n,3);
   assert.equal((await as('authenticated',STRANGER,'select count(*)::int n from public.app_note_boards'))[0].n,0);
   await assert.rejects(as('authenticated',STRANGER,"insert into public.app_note_boards(workspace_id,id,name) values ($1,'bnew00001','x')",[WS_A]),/row-level security/);
   await assert.rejects(as('authenticated',STRANGER,"insert into public.app_note_board_folders(id,workspace_id,name) values ($1,$2,'x')",[F1,WS_A]),/row-level security/);
   assert.deepEqual(await as('authenticated',STRANGER,"update public.app_note_boards set name='침범' where workspace_id=$1 returning id",[WS_A]),[]);
   assert.deepEqual(await as('authenticated',STRANGER,'delete from public.app_note_boards where workspace_id=$1 returning id',[WS_A]),[]);
   for(const table of ['app_note_boards','app_note_board_folders'])await assert.rejects(as('anon',OWNER,`select 1 from public.${table}`),/permission denied/);
   await assert.rejects(as('authenticated',OWNER,"update public.app_note_boards set workspace_id=$1 where id='b1a2b3c4'",[WS_B]),/permission denied/);
   await assert.rejects(as('authenticated',OWNER,"update public.app_note_boards set id='bzzzzzzzz' where id='b1a2b3c4'"),/permission denied/);
  });
  await t.test('board checks: id shape, name, color list; folder must be same workspace; 100 boards',async()=>{
   await as('authenticated',OWNER,"insert into public.app_note_board_folders(id,workspace_id,name) values ($1,$2,'가짜 폴더')",[F1,WS_A]);
   await as('authenticated',STRANGER,"insert into public.app_note_board_folders(id,workspace_id,name) values ($1,$2,'남의 폴더')",[F_OTHER,WS_B]);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_boards(workspace_id,id,name) values ($1,'Bad','x')",[WS_A]),/app_note_boards_id_check/);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_boards(workspace_id,id,name) values ($1,'bnew00001','')",[WS_A]),/app_note_boards_name_check/);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_boards(workspace_id,id,name) values ($1,'bnew00001',$2)",[WS_A,'가'.repeat(21)]),/app_note_boards_name_check/);
   await assert.rejects(as('authenticated',OWNER,"update public.app_note_boards set bg='red' where id='b1a2b3c4'"),/app_note_boards_bg_check/);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_boards(workspace_id,id,name,folder_id) values ($1,'bnew00001','x',$2)",[WS_A,F_OTHER]),/BOARD_SCOPE/);
   await assert.rejects(as('authenticated',OWNER,"update public.app_note_boards set folder_id=$1 where id='b1a2b3c4'",[F_OTHER]),/BOARD_SCOPE/);
   await as('authenticated',OWNER,"update public.app_note_boards set folder_id=$1, bg='mint' where id='b1a2b3c4'",[F1]);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_boards(workspace_id,id,name) select $1,'bx'||lpad(g::text,6,'0'),'보드'||g from generate_series(1,98) g",[WS_A]),/BOARD_LIMIT/);
   await as('authenticated',OWNER,"insert into public.app_note_boards(workspace_id,id,name) select $1,'bx'||lpad(g::text,6,'0'),'보드'||g from generate_series(1,97) g",[WS_A]);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_boards where workspace_id=$1',[WS_A])).rows[0].n,100);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_boards(workspace_id,id,name) values ($1,'bnew00001','하나 더')",[WS_A]),/BOARD_LIMIT/);
   // 다른 작업공간 한도는 따로 센다.
   await as('authenticated',STRANGER,"insert into public.app_note_boards(workspace_id,id,name) values ($1,'bnew00001','남의 보드')",[WS_B]);
   await pool.query("delete from public.app_note_boards where id like 'bx%'");
  });
  await t.test('folder tree: same workspace, cycle refused, 100 levels, delete lifts folders and boards one level',async()=>{
   await as('authenticated',OWNER,"insert into public.app_note_board_folders(id,workspace_id,parent_id,name,sort_order) values ($1,$3,$2,'안 폴더',1024)",[F2,F1,WS_A]);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_board_folders(id,workspace_id,parent_id,name) values ($1,$3,$2,'x')",[F3,F_OTHER,WS_A]),/BOARD_FOLDER_SCOPE/);
   await assert.rejects(as('authenticated',OWNER,'update public.app_note_board_folders set parent_id=$1 where id=$2',[F2,F1]),/BOARD_FOLDER_CYCLE/);
   await assert.rejects(as('authenticated',OWNER,'update public.app_note_board_folders set parent_id=id where id=$1',[F1]),/parent_check|BOARD_FOLDER_CYCLE/);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_board_folders(id,workspace_id,name) values ($1,$2,' 앞공백')",[F3,WS_A]),/name_check/);
   await as('authenticated',OWNER,"update public.app_note_boards set folder_id=$1 where id='bq0q0q0q'",[F2]);
   await as('authenticated',OWNER,'delete from public.app_note_board_folders where id=$1',[F1]);
   assert.equal((await pool.query('select parent_id from public.app_note_board_folders where id=$1',[F2])).rows[0].parent_id,null);
   assert.equal((await pool.query("select folder_id from public.app_note_boards where id='b1a2b3c4'")).rows[0].folder_id,null);
   assert.equal((await pool.query("select folder_id from public.app_note_boards where id='bq0q0q0q'")).rows[0].folder_id,F2);
   await as('authenticated',OWNER,'delete from public.app_note_board_folders where id=$1',[F2]);
   assert.equal((await pool.query("select folder_id from public.app_note_boards where id='bq0q0q0q'")).rows[0].folder_id,null);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_boards where workspace_id=$1',[WS_A])).rows[0].n,3,'폴더를 지워도 보드는 그대로');
   // 100단: 100번째까지 만들어지고 101번째는 거절.
   const id=n=>'34000000-0000-4000-8000-'+String(n).padStart(12,'0');
   await pool.query("insert into public.app_note_board_folders(id,workspace_id,parent_id,name) select ('34000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,$1,case when g=1 then null else ('34000000-0000-4000-8000-'||lpad((g-1)::text,12,'0'))::uuid end,'f'||g from generate_series(1,100) g",[WS_A]);
   await assert.rejects(as('authenticated',OWNER,"insert into public.app_note_board_folders(id,workspace_id,parent_id,name) values ($1,$2,$3,'넘침')",[F3,WS_A,id(100)]),/BOARD_FOLDER_DEPTH/);
   await pool.query("delete from public.app_note_board_folders where id=$1",[id(1)]);
  });
  await t.test('rollback: tables, functions, record gone; precheck back to yes; old list still in profile',async()=>{
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const pre=await readOnly(precheck);
   for(const r of pre)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   const post=await readOnly(postcheck);
   for(const r of post)if(/^(예|아니오)$/.test(r.ok))assert.equal(r.ok,'예',r.item);
   assert.deepEqual((await pool.query('select view_prefs from public.app_profiles where user_id=$1',[OWNER])).rows[0].view_prefs,oldPrefs);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
