// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic (no real folder names).
// LIBX2 DB(요청 #4000): 20261211010000_library_mirror_lock_trash
// - 휴지통 폴더의 짝 드라이브 id 목록(주인만, id만), 맞추기 잠금(작업공간마다 한 번에 하나, 120초 뒤 저절로 풀림, 주인만),
//   휴지통 폴더를 가리키는 자료 연결 줄·폴더가 새로 생기지 않게 서버에서 거절(휴지통 넣기·되살리기·영구 삭제는 그대로).
// - 승인형 workflow plan·dry-run·apply 통과(확장 규칙), precheck 개수 항목(문제 3 확인), 권한이 넓어지지 않음, 되돌리기.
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
const version='20261211010000',name='library_mirror_lock_trash',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const CHAIN=['20260921231000_fix_project_delete_workstream_unlink','20261021053502_prj_depth_guard','20261022120000_library_folders','20261024193000_trash_projects_db','20261025100000_trash_org_report_db','20261025180000_trash_library_folder_db',
  '20260927103344_task_impl2_notes_record_links','20260928123601_task_meeting_followup_record_links','20261010120000_basket1_notes_links','20261011180000_basket4a_confirm_links','20261012100000_basket_link_view_db',
  '20261013034836_basket_photo_ocr_db','20261017052234_journal_memo_notes_kind','20261020051027_journal_work_lines','20261026100000_trash_notes_db',
  '20261020005000_share_pages_links','20261022130000_share_pages_doc_block','20261023110000_share_page_media','20261023160000_share_pages_archived_status',
  '20261026170000_library_folders_free','20261027050000_trash_share_pages_db','20261104213000_library_folder_color','20261124100000_library_folder_drive'];

// Existing shapes copied from trash-share-pages-db.test.mjs (the chain above needs them). Nothing here comes from production.
const docsDDL=`create table public.app_documents(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    project_id uuid references public.app_spaces(id) on delete set null,workstream_id uuid references public.app_project_workstreams(id),title text,category text,visibility text default 'private');
  alter table public.app_documents enable row level security;
  create policy task12a_owner_all on public.app_documents for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  revoke all on public.app_documents from anon;
  revoke truncate, references, trigger on public.app_documents from authenticated;
`;
const shapes=`
  alter table public.app_spaces add column owner_id uuid default '${OWNER}', add column name text not null default 'p',
    add column parent_id uuid references public.app_spaces(id) on delete cascade, add column status text default 'active',
    add column sort_order integer default 0;
  create table public.app_project_workstreams(id uuid primary key, project_id uuid not null references public.app_spaces(id) on delete cascade, title text);
  create table public.app_project_progress_updates(id uuid primary key, project_id uuid not null references public.app_spaces(id) on delete cascade, body text);
  create table public.app_tasks(id uuid primary key, workspace_id uuid not null, project_id uuid references public.app_spaces(id),
    workstream_id uuid references public.app_project_workstreams(id), source_type text, source_id uuid, title text);
  create table public.app_events(id uuid primary key, workspace_id uuid not null, project_id uuid references public.app_spaces(id),
    workstream_id uuid references public.app_project_workstreams(id));
  alter table public.app_meetings add column project_id uuid references public.app_spaces(id), add column workstream_id uuid references public.app_project_workstreams(id);
  ${docsDDL}
  create table public.app_pages(id uuid primary key, workspace_id uuid not null, space_id uuid references public.app_spaces(id),
    workstream_id uuid references public.app_project_workstreams(id));
  grant select, insert, update, delete on public.app_spaces, public.app_project_workstreams, public.app_project_progress_updates,
    public.app_tasks, public.app_events, public.app_meetings, public.app_documents, public.app_pages to authenticated;
  alter table public.app_spaces enable row level security;
  create policy synthetic_spaces_owner on public.app_spaces for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`;
const shapes2=`
  alter table public.app_suborganizations add column active boolean default true;
  alter table public.app_meetings add column series_name text, add column round_no integer, add column meeting_at timestamptz,
    add column activity_kind text not null default 'meeting';
  alter table public.app_suborganizations drop constraint app_suborganizations_workspace_id_fkey,
    add constraint app_suborganizations_workspace_id_fkey foreign key (workspace_id) references public.app_workspaces(id) on delete cascade;
  alter table public.app_meetings drop constraint app_meetings_workspace_id_fkey,
    add constraint app_meetings_workspace_id_fkey foreign key (workspace_id) references public.app_workspaces(id) on delete cascade;
  alter table public.app_meetings enable row level security;
  create policy task12a_owner_all on public.app_meetings for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  grant select, insert, update, delete on public.app_suborganizations, public.app_meetings to authenticated;
  -- 운영 모양: service_role에는 schema private USAGE가 없다.
  revoke usage on schema private from service_role;`;


const F1='43000000-0000-4000-8000-000000000001',F2='43000000-0000-4000-8000-000000000002',F_GONE='43000000-0000-4000-8000-000000000003',F_GONE_KID='43000000-0000-4000-8000-000000000004',F_OTHER='43000000-0000-4000-8000-000000000005';
const H1='44000000-0000-4000-8000-000000000001',H2='44000000-0000-4000-8000-000000000002';
test('LIBX2 DB: plan, dry-run, apply, trashed drive ids, mirror lock, trashed target guard, rollback',{timeout:180000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'libx2-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 const cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shapes);await pool.query(shapes2);
  await pool.query("alter table public.app_spaces add column metadata jsonb default '{\"project_system\":\"v2\"}'");
  await pool.query('delete from public.app_spaces');await pool.query('delete from public.app_suborganizations');await pool.query('delete from public.app_meetings');
  for(const file of CHAIN)await pool.query(await read('supabase/migrations/'+file+'.sql'));
  await pool.query(`insert into public.app_library_folders(id,workspace_id,name,sort_order,drive_folder_id) values ('${F1}','${WS_A}','갑 폴더',1024,'drivePairLive00001'),('${F2}','${WS_A}','을 폴더',2048,null),('${F_GONE}','${WS_A}','지운 폴더',3072,'drivePairGone00001'),('${F_OTHER}','${WS_B}','남의 폴더',1024,'drivePairOther0001')`);
  await pool.query(`insert into public.app_library_folders(id,workspace_id,parent_id,name,sort_order,drive_folder_id) values ('${F_GONE_KID}','${WS_A}','${F_GONE}','지운 폴더 안',1024,'drivePairGoneKid01')`);
  const doc=async(ws=WS_A)=>(await pool.query("insert into public.app_documents(workspace_id,title) values($1,'예시 자료') returning id",[ws])).rows[0].id;
  const D_GONE=await doc(),D_LIVE=await doc();
  await pool.query('insert into public.app_library_folder_items(document_id,folder_id,workspace_id) values($1,$2,$3),($4,$5,$3)',[D_GONE,F_GONE,WS_A,D_LIVE,F1]);
  await pool.query('delete from public.app_library_folders where id=$1',[F_GONE]); // 휴지통 넣기(트리거가 표시만)
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const summary=await read('docs/'+stem+'.summary.md');
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const plan=(mode,run)=>prepareMigration({mode,version,runId:run,root});
  const run=(mode,id)=>runMigrationPlan(plan(mode,id),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const lock=(sub,ws,holder,release=false)=>as('authenticated',sub,c=>c.query('select public.app_library_mirror_lock($1::uuid,$2::uuid,$3::boolean) r',[ws,holder,release])).then(r=>r.rows[0].r);
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;
  const pre=Object.fromEntries(beforeCheck.map(r=>[r.item,r.value]));

  await t.test('precheck: yes/no items are yes; count items (problem 3) are numbers; summary has three everyday lines',()=>{
   assert.ok(beforeCheck.filter(r=>/^(예|아니오)$/.test(r.value)).every(r=>r.value==='예'),JSON.stringify(beforeCheck));
   assert.equal(pre['items in trashed folder'],'1');
   assert.equal(pre['items in hidden live folder'],'0');
   assert.equal(pre['live folders under trashed parent'],'0');
   assert.equal(pre['items workspace mismatch'],'0');
   assert.deepEqual(summary.trim().split('\n').map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
  });
  await t.test('precheck counts a hidden live folder and its items (made by an admin, the path the guard closes)',async()=>{
   const c=await pool.connect();
   try{
    await c.query('begin');
    const X='43000000-0000-4000-8000-0000000000aa';
    await c.query(`insert into public.app_library_folders(id,workspace_id,parent_id,name,sort_order) values ('${X}','${WS_A}','${F_GONE}','숨은 폴더',1)`);
    await c.query('update public.app_library_folder_items set folder_id=$1 where document_id=$2',[X,D_LIVE]);
    const r=Object.fromEntries((await c.query(precheck)).rows.map(x=>[x.item,x.value]));
    assert.equal(r['live folders under trashed parent'],'1');assert.equal(r['items in hidden live folder'],'1');
   }finally{await c.query('rollback');c.release();}
  });
  await t.test('plan accepts dry-run and apply under the expanded rules',()=>{
   for(const mode of ['dry-run','apply']){const p=plan(mode,'1');assert.ok(p&&!p.rejected,JSON.stringify(p).slice(0,300));assert.equal(p.expanded,true);assert.equal(p.review.triggers,2)}
  });
  await t.test('dry-run leaves schema, rows and history unchanged',async()=>{
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
  });
  await t.test('before apply: an admin path can still point an item at a trashed folder (the gap)',async()=>{
   const c=await pool.connect();
   try{await c.query('begin');const r=await c.query('update public.app_library_folder_items set folder_id=$1 where document_id=$2',[F_GONE,D_LIVE]);assert.equal(r.rowCount,1);}
   finally{await c.query('rollback');c.release();}
  });
  await t.test('apply passes postcheck; hashes equal precheck',async()=>{
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   const post=(await pool.query(postcheck)).rows;
   assert.ok(post.filter(r=>/^(예|아니오)$/.test(r.value)).every(r=>r.value==='예'),JSON.stringify(post));
   for(const r of post.filter(r=>!/^(예|아니오)$/.test(r.value)))assert.equal(r.value,pre[r.item],r.item);
  });
  await t.test('1. trashed drive ids: owner gets ids of own trashed folders only; others are refused',async()=>{
   const r=await owner(c=>c.query('select public.app_library_trashed_drive_folders($1::uuid) r',[WS_A])).then(x=>x.rows[0].r);
   assert.deepEqual(r.map(x=>x.drive_folder_id).sort(),['drivePairGone00001','drivePairGoneKid01']);
   assert.deepEqual(Object.keys(r[0]).sort(),['drive_folder_id','id']);
   await assert.rejects(stranger(c=>c.query('select public.app_library_trashed_drive_folders($1::uuid)',[WS_A])),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query('select public.app_library_trashed_drive_folders($1::uuid)',[WS_A])),{code:'42501'});
  });
  await t.test('2. mirror lock: one holder per workspace, same holder renews, release frees, expired lease is taken over, owner only',async()=>{
   assert.equal(await lock(OWNER,WS_A,H1),true);
   assert.equal(await lock(OWNER,WS_A,H2),false,'두 번째 맞추기는 못 잡는다');
   assert.equal(await lock(OWNER,WS_A,H1),true,'같은 쪽은 다시 잡음(연장)');
   assert.equal(await lock(OWNER,WS_A,H2,true),true);assert.equal(await lock(OWNER,WS_A,H2),false,'남의 잠금은 못 푼다');
   assert.equal(await lock(OWNER,WS_A,H1,true),true);assert.equal(await lock(OWNER,WS_A,H2),true,'풀리면 잡힌다');
   await pool.query("update public.app_library_mirror_leases set until=now()-interval '1 second' where workspace_id=$1",[WS_A]);
   assert.equal(await lock(OWNER,WS_A,H1),true,'시간이 지난 잠금은 넘겨받는다');
   await assert.rejects(lock(STRANGER,WS_A,H2),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query('select public.app_library_mirror_lock($1::uuid,$2::uuid,false)',[WS_A,H2])),{code:'42501'});
   await assert.rejects(owner(c=>c.query('select * from public.app_library_mirror_leases')),{code:'42501'});
   await lock(OWNER,WS_A,H1,true);
  });
  await t.test('2. mirror lock: two concurrent takers, exactly one wins',async()=>{
   const rs=await Promise.all([lock(OWNER,WS_A,H1),lock(OWNER,WS_A,H2)]);
   assert.deepEqual(rs.sort(),[false,true]);
   await lock(OWNER,WS_A,H1,true);await lock(OWNER,WS_A,H2,true);
  });
  await t.test('3. guard: no item or visible folder can point at a trashed folder, even from an admin path',async()=>{
   await assert.rejects(pool.query('update public.app_library_folder_items set folder_id=$1 where document_id=$2',[F_GONE,D_LIVE]),{code:'23514',message:/LIB_FOLDER_TRASHED/});
   const d=await doc();
   await assert.rejects(pool.query('insert into public.app_library_folder_items(document_id,folder_id,workspace_id) values($1,$2,$3)',[d,F_GONE,WS_A]),{code:'23514'});
   await assert.rejects(pool.query(`insert into public.app_library_folders(workspace_id,parent_id,name,sort_order) values ('${WS_A}','${F_GONE}','새 폴더',1)`),{code:'23514'});
   await assert.rejects(pool.query('update public.app_library_folders set parent_id=$1 where id=$2',[F_GONE,F2]),{code:'23514'});
   // 보이는 폴더 사이 옮기기·넣기는 그대로
   assert.equal((await owner(c=>c.query('update public.app_library_folder_items set folder_id=$1 where document_id=$2 and workspace_id=$3',[F2,D_LIVE,WS_A]))).rowCount,1);
   assert.equal((await owner(c=>c.query('insert into public.app_library_folder_items(document_id,folder_id,workspace_id) values($1,$2,$3)',[d,F1,WS_A]))).rowCount,1);
  });
  await t.test('3. trash, restore and purge still work',async()=>{
   await owner(c=>c.query('delete from public.app_library_folders where id=$1',[F2])); // 휴지통 넣기(안의 자료는 그대로)
   assert.equal((await pool.query('select deleted_at is not null v from public.app_library_folders where id=$1',[F2])).rows[0].v,true);
   await owner(c=>c.query("select public.app_trash_restore('library_folder',$1::uuid)",[F2]));
   assert.equal((await pool.query('select deleted_at is null v from public.app_library_folders where id=$1',[F2])).rows[0].v,true);
   await owner(c=>c.query("select public.app_trash_purge('library_folder',$1::uuid)",[F_GONE])); // 영구 삭제: 아래 폴더·자료는 한 단 위로
   assert.equal((await pool.query('select count(*)::int n from public.app_library_folders where id=$1',[F_GONE])).rows[0].n,0);
  });
  await t.test('rollback removes the new table, functions, triggers and record; re-apply works',async()=>{
   await pool.query(rollbackSQL);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
   assert.equal((await pool.query("select to_regclass('public.app_library_mirror_leases') is null and to_regprocedure('private.app_library_trash_target_guard()') is null v")).rows[0].v,true);
   const again=await run('apply','9983');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
