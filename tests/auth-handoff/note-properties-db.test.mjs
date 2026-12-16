// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// NTP-DB 노트 속성 DB: app_notes.props(값) + app_note_folders.props_def(칸 세트)·table_view(표 설정) + 주인만 쓰는 서버 함수 2개.
// - 승인형 workflow의 plan·dry-run·apply가 통과(확장 규칙)하고, dry-run은 아무것도 남기지 않는다.
// - 노트 값: 주인만 지금 노트 쓰기 길로 고친다(남의 작업공간은 정책이 막음). 모양 검사: 배열·객체 값, 201자 글, 잘못된 id, 16KB 초과 거절.
// - 기록 노트 지킴이(record_props 서버 몫)와 함께 있어도 기록 노트의 props 고침은 허용, record_props 고침은 그대로 거절.
// - 폴더 칸 세트·표 설정: 함수로만(표 권한 그대로), 주인만, 모양이 틀리면 거절, 기록 폴더도 같은 길. 되돌리기는 칸·검사·함수·기록만 지운다.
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
const version='20261211080000',name='note_properties',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
const F1='33000000-0000-4000-8000-000000000001',F2='33000000-0000-4000-8000-000000000002',F_OTHER='33000000-0000-4000-8000-000000000003';
const N1='34000000-0000-4000-8000-000000000001',N_REC='34000000-0000-4000-8000-000000000002',N_OTHER='34000000-0000-4000-8000-000000000003';
const P1='p_aaaa1111',P2='p_bbbb2222',P3='p_cccc3333';
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const def=[
 {id:P1,name:'회의일',type:'date'},
 {id:P2,name:'상태',type:'status',options:[{id:'o_todo0001',name:'할 일',color:1,group:'todo'},{id:'o_doing001',name:'진행',color:3,group:'doing'},{id:'o_done0001',name:'끝',color:5,group:'done'}]},
 {id:P3,name:'금액',type:'number',unit:'원'},
 {id:'p_dddd4444',name:'완료',type:'check'},
 {id:'p_eeee5555',name:'메모',type:'text'},
 {id:'p_ffff6666',name:'담당',type:'select',options:[{id:'o_teamA001',name:'A팀'}],removed:true},
];

test('note properties: plan, dry-run, apply, owner-only values and folder sets, shape checks and rollback',{timeout:150000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'note-props-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);
  // 노트 표: 운영과 같은 뜻의 권한(authenticated 표 단위 읽기·쓰기, 정책 = 작업공간 주인만)과 기록 노트 지킴이(record_props는 서버 몫).
  await pool.query(`create table public.app_notes(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id),
     kind text not null default 'note', title text, archived_at timestamptz, metadata jsonb not null default '{}'::jsonb, record_kind text, record_props jsonb,
     updated_at timestamptz not null default now());
   alter table public.app_notes enable row level security;
   revoke all on table public.app_notes from public, anon, authenticated;
   grant select, insert, update, delete on table public.app_notes to authenticated;
   create policy notes_owner_all on public.app_notes for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
   create function private.t_record_note_guard() returns trigger language plpgsql as $g$ begin
     if old.record_kind is null then return new; end if;
     if new.record_props is distinct from old.record_props or new.record_kind is distinct from old.record_kind or new.title is distinct from old.title then
       raise exception 'RECORD_NOTE_SERVER_PART' using errcode='42501'; end if;
     return new; end $g$;
   create trigger t_record_note_guard before update on public.app_notes for each row execute function private.t_record_note_guard();`);
  await pool.query(await read('supabase/migrations/20261028170000_note_folders.sql'));
  await pool.query(`alter table public.app_note_folders add column record_role text, add column record_ref uuid;
   create function private.t_record_folder_guard() returns trigger language plpgsql as $g$ begin
     if old.record_role is null then return case when tg_op='DELETE' then old else new end; end if;
     if tg_op='DELETE' or new.name is distinct from old.name or new.parent_id is distinct from old.parent_id or new.record_role is distinct from old.record_role then
       raise exception 'RECORD_FOLDER_SERVER_PART' using errcode='42501'; end if;
     return new; end $g$;
   create trigger t_record_folder_guard before update or delete on public.app_note_folders for each row execute function private.t_record_folder_guard();`);
  await pool.query(`insert into public.app_workspace_members(workspace_id,user_id,role) values ('${WS_A}','${OWNER}','owner'),('${WS_B}','${STRANGER}','owner')
    on conflict do nothing`).catch(()=>{});
  await pool.query(`insert into public.app_note_folders(id,workspace_id,name,sort_order,record_role) values ('${F1}','${WS_A}','갑 폴더',1024,null),('${F2}','${WS_A}','기록 폴더',2048,'org_root'),('${F_OTHER}','${WS_B}','남의 폴더',1024,null)`);
  await pool.query(`insert into public.app_notes(id,workspace_id,title,record_kind,record_props) values ('${N1}','${WS_A}','가상 노트',null,null),
    ('${N_REC}','${WS_A}','가상 조직 노트','org','{"org":"B조직"}'),('${N_OTHER}','${WS_B}','남의 노트',null,null)`);
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const plan=(mode,run)=>prepareMigration({mode,version,runId:run,root});
  const run=(mode,id)=>runMigrationPlan(plan(mode,id),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const setProps=(sub,id,v)=>as('authenticated',sub,c=>c.query('update public.app_notes set props=$2::jsonb where id=$1 returning id',[id,v==null?null:JSON.stringify(v)]));
  const propsOf=async id=>(await pool.query('select props from public.app_notes where id=$1',[id])).rows[0].props;
  const setDef=(sub,id,v,role='authenticated')=>as(role,sub,c=>c.query('select public.app_note_folder_set_props_def($1::uuid,$2::jsonb) r',[id,v==null?null:JSON.stringify(v)]));
  const setView=(sub,id,v,role='authenticated')=>as(role,sub,c=>c.query('select public.app_note_folder_set_table_view($1::uuid,$2::jsonb) r',[id,v==null?null:JSON.stringify(v)]));
  const folderOf=async id=>(await pool.query('select props_def,table_view,name,sort_order,parent_id from public.app_note_folders where id=$1',[id])).rows[0];
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('before apply there are no props columns and no functions',async()=>{
   assert.equal((await pool.query("select count(*)::int n from pg_attribute where attrelid in('public.app_notes'::regclass,'public.app_note_folders'::regclass) and attname in('props','props_def','table_view') and not attisdropped")).rows[0].n,0);
   assert.equal((await pool.query("select to_regprocedure('public.app_note_folder_set_props_def(uuid,jsonb)') is null and to_regprocedure('public.app_note_folder_set_table_view(uuid,jsonb)') is null v")).rows[0].v,true);
   assert.ok(beforeCheck.length>0);
   assert.ok(beforeCheck.filter(r=>/^(예|아니오)$/.test(r.value)).every(r=>r.value==='예'),JSON.stringify(beforeCheck));
  });
  await t.test('plan accepts the migration and its companion files',()=>{
   const p=plan('apply','9980');assert.ok(p&&!p.rejected,JSON.stringify(p).slice(0,300));
  });
  await t.test('dry-run leaves schema, rows and history unchanged',async()=>{
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
  });
  await t.test('apply passes postcheck; table grants and policies unchanged; existing rows start empty',async()=>{
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   const post=(await pool.query(postcheck)).rows;
   assert.ok(post.filter(r=>/^(예|아니오)$/.test(r.value)).every(r=>r.value==='예'),JSON.stringify(post));
   const pre=Object.fromEntries(beforeCheck.map(r=>[r.item,r.value]));
   for(const r of post)if(r.item in pre&&!/^(예|아니오)$/.test(r.value))assert.equal(r.value,pre[r.item],r.item);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2",[version,name])).rows[0].n,1);
   assert.equal(await propsOf(N1),null);assert.equal((await folderOf(F1)).props_def,null);assert.equal((await folderOf(F1)).table_view,null);
   const g=(await pool.query(`select has_function_privilege('anon','public.app_note_folder_set_props_def(uuid,jsonb)','execute') a, has_function_privilege('service_role','public.app_note_folder_set_props_def(uuid,jsonb)','execute') s,
     has_function_privilege('authenticated','public.app_note_folder_set_props_def(uuid,jsonb)','execute') u, has_function_privilege('authenticated','public.app_note_folder_set_table_view(uuid,jsonb)','execute') v,
     has_column_privilege('authenticated','public.app_note_folders','props_def','update') d, has_column_privilege('authenticated','public.app_note_folders','table_view','update') w`)).rows[0];
   assert.deepEqual(g,{a:false,s:false,u:true,v:true,d:false,w:false});
  });
  await t.test('the owner writes note values through the existing note path; another workspace cannot',async()=>{
   const v={[P1]:'2026-12-18',[P2]:'o_doing001',[P3]:1200000,p_dddd4444:true,p_eeee5555:'가상 메모',p_gggg7777:null};
   assert.equal((await setProps(OWNER,N1,v)).rowCount,1);assert.deepEqual(await propsOf(N1),v);
   assert.equal((await setProps(STRANGER,N1,{[P1]:'2026-01-01'})).rowCount,0,'policy hides the other workspace note');
   assert.deepEqual(await propsOf(N1),v);
   assert.equal((await setProps(OWNER,N_OTHER,{[P1]:'2026-01-01'})).rowCount,0);assert.equal(await propsOf(N_OTHER),null);
   await assert.rejects(as('anon','',c=>c.query('update public.app_notes set props=$2::jsonb where id=$1',[N1,'{}'])),{code:'42501'});
   await setProps(OWNER,N1,null);assert.equal(await propsOf(N1),null);
  });
  await t.test('note value shape is checked by the table: arrays, objects, long text, bad ids, over 16KB',async()=>{
   for(const bad of [[1],{[P1]:[1,2]},{[P1]:{a:1}},{[P1]:'가'.repeat(201)},{bad_id:'x'},{p_short:'x'},{'p_aaaa111!':'x'},'"text"',5]){
    await assert.rejects(setProps(OWNER,N1,bad),{code:'23514'},JSON.stringify(bad).slice(0,40));
   }
   const big={};for(let i=0;i<100;i++)big['p_'+String(i).padStart(8,'0')]='가'.repeat(60);
   await assert.rejects(setProps(OWNER,N1,big),{code:'23514'},'over 16KB');
   await setProps(OWNER,N1,{[P1]:'가'.repeat(200)});assert.equal((await propsOf(N1))[P1].length,200,'200 letters fit');
   await setProps(OWNER,N1,null);
  });
  await t.test('record notes: props can change, record_props stays server-only',async()=>{
   await setProps(OWNER,N_REC,{[P2]:'o_done0001'});assert.deepEqual(await propsOf(N_REC),{[P2]:'o_done0001'});
   await assert.rejects(as('authenticated',OWNER,c=>c.query(`update public.app_notes set record_props='{"org":"x"}' where id=$1`,[N_REC])),{code:'42501',message:/RECORD_NOTE_SERVER_PART/});
  });
  await t.test('the owner sets the folder property set and table view; nothing else about the folder changes',async()=>{
   const was=await folderOf(F1);
   assert.deepEqual((await setDef(OWNER,F1,def)).rows[0].r,{ok:true,id:F1,props_def:def});
   const view={cols:['title',P1,P2],sort:{key:P1,dir:'asc'},filters:[{key:P2,in:['o_todo0001']}],widths:{[P1]:96},cal_key:P1};
   assert.deepEqual((await setView(OWNER,F1,view)).rows[0].r,{ok:true,id:F1,table_view:view});
   const now=await folderOf(F1);assert.deepEqual(now.props_def,def);assert.deepEqual(now.table_view,view);
   assert.deepEqual([now.name,now.sort_order,now.parent_id],[was.name,was.sort_order,was.parent_id]);
   await setDef(OWNER,F1,null);await setView(OWNER,F1,null);
   assert.equal((await folderOf(F1)).props_def,null);assert.equal((await folderOf(F1)).table_view,null);
  });
  await t.test('record folders: the person sets props too (the guard only keeps name, place, role and delete)',async()=>{
   await setDef(OWNER,F2,def.slice(0,2));assert.deepEqual((await folderOf(F2)).props_def,def.slice(0,2));
   await setView(OWNER,F2,{cal_key:null});assert.deepEqual((await folderOf(F2)).table_view,{cal_key:null});
   await setDef(OWNER,F2,null);await setView(OWNER,F2,null);
  });
  await t.test('others cannot: another workspace owner, unknown folder, anon, not signed in',async()=>{
   for(const fn of [setDef,setView]){
    const v=fn===setDef?def:{cols:[]};
    await assert.rejects(fn(STRANGER,F1,v),{code:'42501',message:/NOTE_FOLDER_PROPS_FORBIDDEN/});
    await assert.rejects(fn(OWNER,F_OTHER,v),{code:'42501',message:/NOTE_FOLDER_PROPS_FORBIDDEN/});
    await assert.rejects(fn(OWNER,'33000000-0000-4000-8000-0000000000ff',v),{code:'42501',message:/NOTE_FOLDER_PROPS_FORBIDDEN/});
    await assert.rejects(fn('',F1,v),{code:'42501'});
    await assert.rejects(fn(OWNER,F1,v,'anon'),{code:'42501'});
   }
   assert.equal((await folderOf(F1)).props_def,null);assert.equal((await folderOf(F_OTHER)).props_def,null);
  });
  await t.test('wrong property set shapes are refused',async()=>{
   const one=x=>[{id:P1,name:'회의일',type:'date',...x}];
   const live=n=>Array.from({length:n},(_,i)=>({id:'p_'+String(i).padStart(8,'0'),name:'칸'+i,type:'text'}));
   const bads=[{a:1},'x',one({id:'p_short'}),one({id:'x_aaaa1111'}),one({name:''}),one({name:'  '}),one({name:'가'.repeat(21)}),one({type:'person'}),one({type:'multi'}),
    one({extra:1}),one({removed:'yes'}),one({unit:'원'}),[{id:P3,name:'금액',type:'number',unit:'가'.repeat(11)}],
    one({options:[]}),[{id:P2,name:'상태',type:'status',options:'x'}],
    [{id:P2,name:'고르기',type:'select',options:Array.from({length:31},(_,i)=>({id:'o_'+String(i).padStart(8,'0'),name:'항목'+i}))}],
    [{id:P2,name:'고르기',type:'select',options:[{id:'o_bad',name:'x'}]}],
    [{id:P2,name:'고르기',type:'select',options:[{id:'o_aaaa1111',name:'x',color:9}]}],
    [{id:P2,name:'고르기',type:'select',options:[{id:'o_aaaa1111',name:'x',color:'1'}]}],
    [{id:P2,name:'고르기',type:'select',options:[{id:'o_aaaa1111',name:'x',group:'done'}]}],
    [{id:P2,name:'상태',type:'status',options:[{id:'o_aaaa1111',name:'x',group:'later'}]}],
    [{id:P2,name:'상태',type:'status',options:[{id:'o_aaaa1111',name:'x'},{id:'o_aaaa1111',name:'y'}]}],
    [{id:P1,name:'a',type:'date'},{id:P1,name:'b',type:'text'}],
    live(21),[...live(20),{id:'p_zzzz9999',name:'x',type:'text'}],
    Array.from({length:41},(_,i)=>({id:'p_'+String(i).padStart(8,'0'),name:'칸',type:'text',removed:true})),
   ];
   for(const b of bads)await assert.rejects(setDef(OWNER,F1,b),{code:'22023',message:/NOTE_FOLDER_PROPS_ARGS/},JSON.stringify(b).slice(0,60));
   await setDef(OWNER,F1,[...live(20),...Array.from({length:5},(_,i)=>({id:'p_r'+String(i).padStart(7,'0'),name:'지운 칸',type:'text',removed:true}))]);
   assert.equal((await folderOf(F1)).props_def.length,25,'20 live + removed ones fit');
   await setDef(OWNER,F1,null);
  });
  await t.test('wrong table view shapes are refused',async()=>{
   for(const b of [[1],'x',{cols:'title'},{sort:'title'},{filters:{}},{widths:[]},{cal_key:5},{other:1},{cols:['가'.repeat(9000)]}]){
    await assert.rejects(setView(OWNER,F1,b),{code:'22023',message:/NOTE_FOLDER_PROPS_ARGS/},JSON.stringify(b).slice(0,40));
   }
  });
  await t.test('authenticated cannot write props_def or table_view straight into the table; the CHECK keeps the shape',async()=>{
   await assert.rejects(as('authenticated',OWNER,c=>c.query(`update public.app_note_folders set props_def='[]' where id=$1`,[F1])),{code:'42501'});
   await assert.rejects(as('authenticated',OWNER,c=>c.query(`update public.app_note_folders set table_view='{}' where id=$1`,[F1])),{code:'42501'});
   await assert.rejects(pool.query(`update public.app_note_folders set props_def='{}' where id=$1`,[F1]),{code:'23514'});
   await assert.rejects(pool.query(`update public.app_note_folders set table_view='[]' where id=$1`,[F1]),{code:'23514'});
  });
  await t.test('rollback removes the functions, checks, columns and record; notes and folders stay; re-apply works',async()=>{
   await setDef(OWNER,F1,def);await setProps(OWNER,N1,{[P1]:'2026-12-18'});
   await pool.query(rollbackSQL);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from public.app_note_folders")).rows[0].n,3,'folders stay');
   assert.equal((await pool.query("select count(*)::int n from public.app_notes")).rows[0].n,3,'notes stay');
   const again=await run('apply','9983');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
