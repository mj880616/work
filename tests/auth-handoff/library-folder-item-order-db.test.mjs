// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic (no real folder or document names).
// FOLDSORT2 DB: 20261215010000_library_folder_item_order — 업무 자료 폴더 '정한 순서' 표시(item_sort)·폴더 안 파일 순서 값(sort_order)·
// 넣기·옮기기 때 순서 값을 비우는 장치·순서를 쓰는 서버 함수(app_library_folder_order, 주인만·그 폴더 줄만). 승인형 DB workflow 실행기로
// dry-run·apply를 시험하고, 주인만 쓰는지(다른 작업공간 폴더·줄은 그대로), 화면이 칸을 직접 못 쓰는지, 권한이 넓어지지 않는지, 되돌리기를 본다.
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
const version='20261215010000',name='library_folder_item_order',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

// 운영과 같은 앞 모양: 자료 표(owner RLS) + 폴더 표 migration 세 개. 휴지통 칸(deleted_at)은 휴지통 migration이 더한 칸 모양만 흉내 낸다.
const shapes=`
  create table public.app_documents(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    project_id uuid references public.app_spaces(id) on delete set null,title text);
  alter table public.app_documents enable row level security;
  create policy task12a_owner_all on public.app_documents for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  revoke all on public.app_documents from anon;
  revoke usage on schema private from service_role;
`;
const yes=rows=>rows.filter(r=>/^(예|아니오)$/.test(r.value));

test('FOLDSORT2 DB: precheck, dry-run, apply, owner-only order function, order cleared on move, access not widened, rollback',{timeout:180000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'library-folder-item-order-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shapes);
  await pool.query(await read('supabase/migrations/20261022120000_library_folders.sql'));
  await pool.query(await read('supabase/migrations/20261026170000_library_folders_free.sql'));
  await pool.query(await read('supabase/migrations/20261126150000_library_item_moved_at.sql'));
  await pool.query('alter table public.app_library_folders add column deleted_at timestamptz');
  const migration=await read('supabase/migrations/'+stem+'.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql'),snapshot=await read('docs/'+stem+'.snapshot.sql');
  const summary=await read('docs/'+stem+'.summary.md');
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const plan=(mode,run)=>prepareMigration({mode,version,runId:run,root});
  const run=(mode,id)=>runMigrationPlan(plan(mode,id),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const folder=(c,{ws=WS_A,label='예시 폴더',order=0}={})=>c.query('insert into public.app_library_folders(workspace_id,project_id,parent_id,name,sort_order) values($1,null,null,$2,$3) returning id',[ws,label,order]).then(r=>r.rows[0].id);
  const addDoc=(c,ws=WS_A)=>c.query("insert into public.app_documents(workspace_id,title) values($1,'예시 자료') returning id",[ws]).then(r=>r.rows[0].id);
  const file=(c,doc,f,ws=WS_A)=>c.query('insert into public.app_library_folder_items(document_id,folder_id,workspace_id) values($1,$2,$3)',[doc,f,ws]);
  const order=(c,id,manual,items)=>c.query('select public.app_library_folder_order($1,$2,$3::jsonb) r',[id,manual,JSON.stringify(items)]).then(r=>r.rows[0].r);
  const itemOrder=async doc=>(await pool.query('select folder_id,sort_order from public.app_library_folder_items where document_id=$1',[doc])).rows[0];
  const mode=async id=>(await pool.query('select item_sort from public.app_library_folders where id=$1',[id])).rows[0].item_sort;

  const A1=await owner(c=>folder(c,{label:'예시 가'})),A2=await owner(c=>folder(c,{label:'예시 나',order:1}));
  const B1=await stranger(c=>folder(c,{ws:WS_B,label:'남의 폴더'}));
  const OLD1=await owner(c=>addDoc(c));await owner(c=>file(c,OLD1,A1));
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('precheck: every item is yes before apply; summary has three everyday lines',()=>{
   assert.equal(yes(beforeCheck).length,6);assert.equal(beforeCheck.length,6,'행 수·해시 같은 늘 바뀌는 값은 없음');
   assert.ok(beforeCheck.every(r=>r.value==='예'),JSON.stringify(beforeCheck));
   assert.deepEqual(summary.trim().split('\n').map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
  });
  await t.test('static plan accepts dry-run and apply under the expanded rules (one definer function for authenticated, one invoker trigger, no policy)',()=>{
   for(const m of ['dry-run','apply']){const p=plan(m,'1');assert.equal(p.expanded,true);assert.deepEqual(p.review.definer,['public.app_library_folder_order']);assert.equal(p.review.grants,1);assert.equal(p.review.policies,0);assert.equal(p.review.triggers,1)}
  });
  await t.test('dry-run leaves schema, rows and history unchanged',async()=>{
   const dry=await run('dry-run','9931');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);assert.deepEqual((await pool.query(precheck)).rows,beforeCheck);
  });
  await t.test('prerequisite changes stop the migration without any change',async()=>{
   const attempts=[
    ['grant select on public.app_library_folder_items to anon','revoke select on public.app_library_folder_items from anon'],
    ['alter table public.app_library_folders disable row level security','alter table public.app_library_folders enable row level security'],
    ["delete from supabase_migrations.schema_migrations where version='20261126150000'","insert into supabase_migrations.schema_migrations(version,name) values('20261126150000','library_item_moved_at')"],
    ["insert into supabase_migrations.schema_migrations(version,name) values('20261215010000','library_folder_item_order')","delete from supabase_migrations.schema_migrations where version='20261215010000'"],
   ];
   for(const [breakIt,fixIt] of attempts){
    await pool.query(breakIt);
    try{const c=await pool.connect();try{await assert.rejects(c.query(migration),/LIBRARY_FOLDER_ITEM_ORDER_PREREQUISITE_CHANGED/,breakIt);await c.query('rollback');}finally{c.release();}}
    finally{await pool.query(fixIt);}
   }
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; existing folders and rows start empty (screen stays date order)',async()=>{
   const apply=await run('apply','9932');assert.equal(apply.ok,true,apply.summary);
   const post=(await pool.query(postcheck)).rows;assert.ok(post.length>0&&post.every(r=>r.value==='예'),JSON.stringify(post));
   assert.deepEqual(await itemOrder(OLD1),{folder_id:A1,sort_order:null});assert.equal(await mode(A1),null);
  });
  await t.test('owner: one call sets the folder to manual and writes order only for rows now in that folder',async()=>{
   const d2=await owner(c=>addDoc(c));await owner(c=>file(c,d2,A2));
   const r=await owner(c=>order(c,A1,true,[{document_id:OLD1,sort_order:2048},{document_id:d2,sort_order:1024}]));
   assert.deepEqual(r,{ok:true,id:A1,item_sort:'manual',updated:1});
   assert.equal(await mode(A1),'manual');assert.equal(await mode(A2),null);
   assert.equal((await itemOrder(OLD1)).sort_order,'2048');assert.equal((await itemOrder(d2)).sort_order,null,'다른 폴더 줄은 그대로');
   // 되돌리기: 이전 값(null)과 날짜순으로.
   assert.equal((await owner(c=>order(c,A1,false,[{document_id:OLD1,sort_order:null}]))).updated,1);
   assert.equal(await mode(A1),null);assert.equal((await itemOrder(OLD1)).sort_order,null);
  });
  await t.test('other workspace: the owner cannot order a stranger folder, and the stranger rows never change (RLS boundary)',async()=>{
   const d=await stranger(c=>addDoc(c,WS_B));await stranger(c=>file(c,d,B1,WS_B));
   await assert.rejects(owner(c=>order(c,B1,true,[{document_id:d,sort_order:1}])),/LIBRARY_FOLDER_ORDER_FORBIDDEN/);
   await owner(c=>order(c,A1,true,[{document_id:d,sort_order:7}]));
   assert.deepEqual(await itemOrder(d),{folder_id:B1,sort_order:null});assert.equal(await mode(B1),null);
   assert.equal((await owner(c=>c.query('select sort_order from public.app_library_folder_items where document_id=$1',[d]))).rowCount,0,'남의 줄은 읽히지도 않음');
   // 휴지통 폴더는 없는 폴더처럼.
   await pool.query('update public.app_library_folders set deleted_at=now() where id=$1',[A2]);
   await assert.rejects(owner(c=>order(c,A2,true,[])),/LIBRARY_FOLDER_ORDER_FORBIDDEN/);
   await pool.query('update public.app_library_folders set deleted_at=null where id=$1',[A2]);
  });
  await t.test('bad shapes are refused before any change',async()=>{
   const bad=[[{document_id:OLD1,sort_order:1.5}],[{document_id:OLD1,sort_order:'7'}],[{document_id:OLD1}],[{document_id:'not-a-uuid',sort_order:1}],
     [{document_id:OLD1,sort_order:1e13}],[{document_id:OLD1,sort_order:1},{document_id:OLD1.toUpperCase(),sort_order:2}],{document_id:OLD1}];
   for(const items of bad)await assert.rejects(owner(c=>order(c,A1,true,items)),/LIBRARY_FOLDER_ORDER_ARGS/,JSON.stringify(items));
   await assert.rejects(owner(c=>c.query('select public.app_library_folder_order($1,null,$2::jsonb)',[A1,'[]'])),/LIBRARY_FOLDER_ORDER_ARGS/);
  });
  await t.test('the screen cannot write the new columns directly; insert and folder change clear the order',async()=>{
   await assert.rejects(owner(c=>c.query('update public.app_library_folder_items set sort_order=1 where document_id=$1',[OLD1])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("update public.app_library_folders set item_sort='manual' where id=$1",[A2])),{code:'42501'});
   await owner(c=>order(c,A1,true,[{document_id:OLD1,sort_order:4096}]));assert.equal((await itemOrder(OLD1)).sort_order,'4096');
   assert.equal((await owner(c=>c.query('update public.app_library_folder_items set folder_id=$1 where document_id=$2',[A1,OLD1]))).rowCount,1);
   assert.equal((await itemOrder(OLD1)).sort_order,'4096','같은 폴더로 다시 쓰면 값 그대로');
   await owner(c=>c.query('update public.app_library_folder_items set folder_id=$1 where document_id=$2',[A2,OLD1]));
   assert.deepEqual(await itemOrder(OLD1),{folder_id:A2,sort_order:null},'다른 폴더로 옮기면 값 없음(새로 들어온 줄 = 맨 위)');
   const d3=await owner(c=>addDoc(c));
   await pool.query('insert into public.app_library_folder_items(document_id,folder_id,workspace_id,sort_order) values($1,$2,$3,99)',[d3,A1,WS_A]);
   assert.deepEqual(await itemOrder(d3),{folder_id:A1,sort_order:null},'넣을 때 보낸 값은 쓰지 않음(서버 키로 넣어도)');
  });
  await t.test('anon and the server key get nothing; trigger function is run only by the trigger',async()=>{
   await assert.rejects(as('anon','',c=>c.query('select public.app_library_folder_order($1,true,$2::jsonb)',[A1,'[]'])),{code:'42501'});
   for(const role of ['anon','authenticated','service_role'])assert.equal((await pool.query("select has_function_privilege($1,'private.app_library_folder_items_order_reset()','execute') ok",[role])).rows[0].ok,false,role);
   for(const role of ['anon','service_role'])assert.equal((await pool.query("select has_function_privilege($1,'public.app_library_folder_order(uuid,boolean,jsonb)','execute') ok",[role])).rows[0].ok,false,role);
  });
  await t.test('rollback removes function, trigger and columns; folders and rows stay; re-apply works',async()=>{
   await pool.query(rollbackSQL);
   assert.equal((await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1',[version])).rows[0].n,0);
   assert.deepEqual((await pool.query('select folder_id from public.app_library_folder_items where document_id=$1',[OLD1])).rows,[{folder_id:A2}]);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.deepEqual((await pool.query(precheck)).rows,beforeCheck);
   const again=await run('apply','9935');assert.equal(again.ok,true,again.summary);
   assert.ok((await pool.query(postcheck)).rows.every(r=>r.value==='예'));
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
