// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// PLT-틀 ① 노트 속성 '번호(자동)' 종류와 날짜 '나이 표시'(요청 #4187, 설계 docs/design/plants.md 3-2):
// - 승인형 workflow의 plan·dry-run·apply가 통과하고, dry-run은 아무것도 남기지 않는다.
// - 고치기 전(앞 판 함수)에는 autonum·age가 거절되고, 적용 뒤에는 받는다. 다른 모양(종류 밖 prefix·digits·age, 긴 앞글자, 띄어쓰기, 자릿수 7)은 계속 거절.
// - 주인만은 그대로(남의 작업공간·anon 거절), 실행 권한 그대로. 되돌리기는 쓰는 폴더가 있으면 멈추고, 칸을 지운 뒤에는 앞 판으로 돌아간다.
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
const version='20261212120000',name='note_props_autonum_age',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
const F1='35000000-0000-4000-8000-000000000001',F_OTHER='35000000-0000-4000-8000-000000000002';
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const plant=[
 {id:'p_num00001',name:'번호',type:'autonum',prefix:'P-',digits:3},
 {id:'p_kind0001',name:'종류',type:'text'},
 {id:'p_day00001',name:'심은 때',type:'date',age:true},
 {id:'p_place001',name:'장소',type:'select',options:[]},
];

test('note property kinds autonum and age: plan, dry-run, apply, shapes, owner only and rollback',{timeout:150000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'note-autonum-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);
  await pool.query(`create table public.app_notes(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id),
     kind text not null default 'note', title text, archived_at timestamptz, metadata jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
   alter table public.app_notes enable row level security;
   revoke all on table public.app_notes from public, anon, authenticated;
   grant select, insert, update, delete on table public.app_notes to authenticated;
   create policy notes_owner_all on public.app_notes for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`);
  await pool.query(await read('supabase/migrations/20261028170000_note_folders.sql'));
  await pool.query(await read('supabase/migrations/20261211080000_note_properties.sql'));
  await pool.query(`insert into public.app_note_folders(id,workspace_id,name,sort_order) values ('${F1}','${WS_A}','가상 식물',1024),('${F_OTHER}','${WS_B}','남의 폴더',1024)`);
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const plan=(mode,run)=>prepareMigration({mode,version,runId:run,root});
  const run=(mode,id)=>runMigrationPlan(plan(mode,id),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const setDef=(sub,id,v,role='authenticated')=>as(role,sub,c=>c.query('select public.app_note_folder_set_props_def($1::uuid,$2::jsonb) r',[id,v==null?null:JSON.stringify(v)]));
  const defOf=async id=>(await pool.query('select props_def from public.app_note_folders where id=$1',[id])).rows[0].props_def;
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('before apply the previous function refuses autonum and age',async()=>{
   assert.ok(beforeCheck.filter(r=>/^(예|아니오)$/.test(r.value)).every(r=>r.value==='예'),JSON.stringify(beforeCheck));
   await assert.rejects(setDef(OWNER,F1,plant.slice(0,1)),{code:'22023',message:/NOTE_FOLDER_PROPS_ARGS/});
   await assert.rejects(setDef(OWNER,F1,plant.slice(2,3)),{code:'22023',message:/NOTE_FOLDER_PROPS_ARGS/});
  });
  await t.test('plan accepts the migration and its companion files',()=>{
   const p=plan('apply','9990');assert.ok(p&&!p.rejected,JSON.stringify(p).slice(0,300));
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
  });
  await t.test('apply passes postcheck; execute rights unchanged',async()=>{
   const apply=await run('apply','9992');assert.equal(apply.ok,true,apply.summary);
   const post=(await pool.query(postcheck)).rows;
   assert.ok(post.filter(r=>/^(예|아니오)$/.test(r.value)).every(r=>r.value==='예'),JSON.stringify(post));
   const pre=Object.fromEntries(beforeCheck.map(r=>[r.item,r.value]));
   for(const r of post)if(r.item in pre&&!/^(예|아니오)$/.test(r.value))assert.equal(r.value,pre[r.item],r.item);
   const g=(await pool.query(`select has_function_privilege('anon','public.app_note_folder_set_props_def(uuid,jsonb)','execute') a, has_function_privilege('service_role','public.app_note_folder_set_props_def(uuid,jsonb)','execute') s,
     has_function_privilege('authenticated','public.app_note_folder_set_props_def(uuid,jsonb)','execute') u`)).rows[0];
   assert.deepEqual(g,{a:false,s:false,u:true});
  });
  await t.test('the owner saves the plant set with autonum and age',async()=>{
   assert.deepEqual((await setDef(OWNER,F1,plant)).rows[0].r,{ok:true,id:F1,props_def:plant});
   assert.deepEqual(await defOf(F1),plant);
   await setDef(OWNER,F1,[{id:'p_num00001',name:'번호',type:'autonum'},{id:'p_day00001',name:'날',type:'date',age:false}]);
   await setDef(OWNER,F1,[{id:'p_num00001',name:'번호',type:'autonum',prefix:'',digits:1}]);
   await setDef(OWNER,F1,null);
  });
  await t.test('wrong shapes are still refused',async()=>{
   const bads=[
    [{id:'p_aaaa1111',name:'x',type:'text',prefix:'P-'}],[{id:'p_aaaa1111',name:'x',type:'number',digits:3}],[{id:'p_aaaa1111',name:'x',type:'text',age:true}],
    [{id:'p_aaaa1111',name:'x',type:'autonum',age:true}],[{id:'p_aaaa1111',name:'x',type:'autonum',prefix:'ABCDEF'}],[{id:'p_aaaa1111',name:'x',type:'autonum',prefix:'P -'}],
    [{id:'p_aaaa1111',name:'x',type:'autonum',prefix:5}],[{id:'p_aaaa1111',name:'x',type:'autonum',digits:7}],[{id:'p_aaaa1111',name:'x',type:'autonum',digits:0}],
    [{id:'p_aaaa1111',name:'x',type:'autonum',digits:2.5}],[{id:'p_aaaa1111',name:'x',type:'autonum',digits:'3'}],[{id:'p_aaaa1111',name:'x',type:'date',age:'yes'}],
    [{id:'p_aaaa1111',name:'x',type:'autonum',unit:'개'}],[{id:'p_aaaa1111',name:'x',type:'autonum',options:[]}],[{id:'p_aaaa1111',name:'x',type:'serial'}],
   ];
   for(const b of bads)await assert.rejects(setDef(OWNER,F1,b),{code:'22023',message:/NOTE_FOLDER_PROPS_ARGS/},JSON.stringify(b));
  });
  await t.test('others cannot: another workspace owner, other folder, anon, not signed in',async()=>{
   await assert.rejects(setDef(STRANGER,F1,plant),{code:'42501',message:/NOTE_FOLDER_PROPS_FORBIDDEN/});
   await assert.rejects(setDef(OWNER,F_OTHER,plant),{code:'42501',message:/NOTE_FOLDER_PROPS_FORBIDDEN/});
   await assert.rejects(setDef('',F1,plant),{code:'42501'});
   await assert.rejects(setDef(OWNER,F1,plant,'anon'),{code:'42501'});
   assert.equal(await defOf(F1),null);assert.equal(await defOf(F_OTHER),null);
  });
  await t.test('rollback stops while a folder uses autonum, then restores the previous function',async()=>{
   await setDef(OWNER,F1,plant);
   const c=await pool.connect();
   try{await assert.rejects(c.query(rollbackSQL),/NOTE_PROPS_AUTONUM_ROLLBACK_BLOCKED: autonum or age in use/);}finally{await c.query('rollback').catch(()=>{});c.release();}
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,1);
   await setDef(OWNER,F1,[{id:'p_kind0001',name:'종류',type:'text'}]);
   await pool.query(rollbackSQL);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   await assert.rejects(setDef(OWNER,F1,plant.slice(0,1)),{code:'22023'});
   const again=await run('apply','9993');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
