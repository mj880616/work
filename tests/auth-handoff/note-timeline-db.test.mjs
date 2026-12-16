// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// X2-1 식물 성장 기록 = 공용 노트 기록 표(요청 #4187, 20261216184200_note_timeline, 설계 docs/design/note-timeline.md 4절):
// - 승인형 workflow의 plan·dry-run·apply가 통과하고, dry-run은 아무것도 남기지 않는다.
// - 주인만: 남의 노트·남의 작업공간·anon은 읽기·넣기 모두 0. 작업공간은 서버가 노트에서 채운다(클라이언트가 못 보냄).
// - 휴지통 노트 거절, 오늘(서울) 뒤 날짜 거절, 노트 첨부에 없는 사진 거절, 아이콘·숫자·사진 모양 검사, 지우기 권한 없음(휴지통만),
//   고치면 version이 오르고 note_id·source·version은 고치지 못한다. 폴더 아이콘 묶음은 주인 함수로만, 모양 검사.
// - 되돌리기 = snapshot 그대로, 다시 적용 가능.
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
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261216184200',name='note_timeline',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
const F1='36000000-0000-4000-8000-000000000001',F_OTHER='36000000-0000-4000-8000-000000000002';
const N1='37000000-0000-4000-8000-000000000001',N_TRASH='37000000-0000-4000-8000-000000000002',N_OTHER='37000000-0000-4000-8000-000000000003';
const att=id=>({drive_file_id:id,file_name:id+'.jpg',mime_type:'image/jpeg',size_bytes:1000});
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const plantMarks={on:true,marks:[
 {key:'water',icon:'💧',label:'물'},{key:'feed',icon:'🌱',label:'비료'},{key:'repot',icon:'🪴',label:'분갈이'},
 {key:'measure',icon:'📏',label:'키',unit:'cm',num:true},{key:'issue',icon:'⚠',label:'문제',warn:true}],summary:{start:'심은 때'}};

test('note timeline db: plan, dry-run, apply, owner only, shapes, folder marks, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'note-timeline-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);
  await pool.query(`create table public.app_notes(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id),
     kind text not null default 'note', title text, archived_at timestamptz, metadata jsonb not null default '{}'::jsonb,
     attachments jsonb not null default '[]'::jsonb, deleted_at timestamptz, updated_at timestamptz not null default now());
   alter table public.app_notes enable row level security;
   revoke all on table public.app_notes from public, anon, authenticated, service_role;
   grant select, insert, update, delete on table public.app_notes to authenticated;
   create policy notes_owner_all on public.app_notes for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`);
  await pool.query(await read('supabase/migrations/20261028170000_note_folders.sql'));
  await pool.query(await read('supabase/migrations/20261211080000_note_properties.sql'));
  await pool.query(`insert into public.app_note_folders(id,workspace_id,name,sort_order) values ('${F1}','${WS_A}','가상 식물',1024),('${F_OTHER}','${WS_B}','남의 폴더',1024)`);
  await pool.query(`insert into public.app_notes(id,workspace_id,title,attachments,deleted_at) values
    ('${N1}','${WS_A}','P-001 가상 화분',$1,null),('${N_TRASH}','${WS_A}','P-002 휴지통',$1,now()),('${N_OTHER}','${WS_B}','남의 노트',$2,null)`,
    [JSON.stringify([att('photoA1'),att('photoA2'),att('photoA3')]),JSON.stringify([att('photoB1')])]);
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const add=(who,row)=>who(c=>c.query(
   `insert into public.app_note_timeline(note_id,day,marks,nums,memo,photo_files) values ($1,$2,$3,$4,$5,$6) returning id,workspace_id,source,version`,
   [row.note??N1,row.day??'2026-12-01',row.marks??[],JSON.stringify(row.nums??{}),row.memo??null,JSON.stringify(row.photos??[])])).then(r=>r.rows[0]);
  const count=who=>who(c=>c.query('select count(*)::int n from public.app_note_timeline')).then(r=>r.rows[0].n);
  const setDef=(sub,id,v,role='authenticated')=>as(role,sub,c=>c.query('select public.app_note_folder_set_timeline_def($1::uuid,$2::jsonb) r',[id,v==null?null:JSON.stringify(v)]));
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('approval plan: expanded rules, one definer function only',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.ok(plan&&!plan.rejected,JSON.stringify(plan).slice(0,400));
   assert.equal(plan.rules,'expanded');
   assert.equal(plan.review.definer.length,1);
   assert.match(JSON.stringify(plan.review.definer),/app_note_folder_set_timeline_def/);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration.replace(/--[^\n]*/g,''),/create\s+extension|\brtw_|\bto\s+(anon|public)\b/i);
  });
  await t.test('precheck: all yes before apply',()=>{for(const r of beforeCheck)assert.equal(r.value,'예',r.item);});
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused',async()=>{
   const apply=await run('apply','9992');assert.equal(apply.ok,true,apply.summary);
   for(const r of (await pool.query(postcheck)).rows)assert.equal(r.value,'예',r.item);
   assert.equal((await run('apply','9993')).ok,false);
  });

  let first;
  await t.test('owner adds a record; workspace comes from the note, source is app, version 1',async()=>{
   first=await add(owner,{marks:['water','measure'],nums:{measure:64.5},memo:'새 잎 둘\n다음 주 분갈이',photos:['photoA1','photoA2']});
   assert.equal(first.workspace_id,WS_A);assert.equal(first.source,'app');assert.equal(first.version,1);
   await add(owner,{day:'2026-11-20',marks:['issue'],memo:'잎 끝 마름'});
   await add(owner,{day:'2026-11-01'});
   assert.equal(await count(owner),3);
  });
  await t.test('client cannot send workspace or source',async()=>{
   await assert.rejects(owner(c=>c.query('insert into public.app_note_timeline(note_id,workspace_id,day) values ($1,$2,$3)',[N1,WS_A,'2026-12-01'])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("insert into public.app_note_timeline(note_id,day,source) values ($1,$2,'claude')",[N1,'2026-12-01'])),{code:'42501'});
  });
  await t.test('others see nothing and cannot add to my note; I cannot add to theirs',async()=>{
   assert.equal(await count(stranger),0);
   await assert.rejects(add(stranger,{note:N1}),{message:/NOTE_TIMELINE_NOTE/});
   await assert.rejects(add(owner,{note:N_OTHER,photos:['photoB1']}),{message:/NOTE_TIMELINE_NOTE/});
   await assert.rejects(as('anon','',c=>c.query('select count(*) from public.app_note_timeline')),{code:'42501'});
   await assert.rejects(add(fn=>as('anon','',fn),{}),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query('select count(*) from public.app_note_timeline')),{code:'42501'});
   const n=await stranger(c=>c.query('update public.app_note_timeline set memo=$1',['x'])).then(r=>r.rowCount);assert.equal(n,0);
  });
  await t.test('note in trash, future day, photos not attached to the note are refused',async()=>{
   await assert.rejects(add(owner,{note:N_TRASH}),{message:/NOTE_TIMELINE_NOTE/});
   await assert.rejects(add(owner,{day:'2099-01-01'}),{message:/NOTE_TIMELINE_DAY/});
   await assert.rejects(add(owner,{photos:['photoB1']}),{message:/NOTE_TIMELINE_PHOTO/});
   await assert.rejects(add(owner,{photos:['missing1']}),{message:/NOTE_TIMELINE_PHOTO/});
  });
  await t.test('shape checks: marks, nums, photos, memo',async()=>{
   const bads=[
    {marks:['Water']},{marks:['1abc']},{marks:['water','water']},{marks:Array.from({length:9},(_,i)=>'m'+i)},{marks:['a'.repeat(25)]},
    {marks:['water'],nums:{measure:3}},{marks:['measure'],nums:{measure:'3'}},{marks:['measure'],nums:{measure:2e9}},
    {marks:['a','b','c','d'],nums:{a:1,b:2,c:3,d:4}},{photos:['photoA1','photoA1']},{photos:['bad id']},
    {memo:''},{memo:'x'.repeat(1001)},{memo:'a\u0007b'},{day:'1999-12-31'},
   ];
   for(const b of bads)await assert.rejects(add(owner,b),{code:/^(23514|22007|22008)$/},JSON.stringify(b));
   await assert.rejects(owner(c=>c.query("insert into public.app_note_timeline(note_id,day,photo_files) values ($1,$2,'{\"a\":1}')",[N1,'2026-12-01'])),{code:'23514'});
  });
  await t.test('edit bumps version and updated_at; note, source, version not editable; delete only as trash',async()=>{
   const r=await owner(c=>c.query('update public.app_note_timeline set memo=$1,photo_files=$2 where id=$3 and version=1 returning version,updated_at',['고침',JSON.stringify(['photoA3']),first.id])).then(x=>x.rows);
   assert.equal(r.length,1);assert.equal(r[0].version,2);
   const stale=await owner(c=>c.query('update public.app_note_timeline set memo=$1 where id=$2 and version=1',['옛 판',first.id])).then(x=>x.rowCount);
   assert.equal(stale,0);
   await assert.rejects(owner(c=>c.query('update public.app_note_timeline set photo_files=$1 where id=$2',[JSON.stringify(['photoB1']),first.id])),{message:/NOTE_TIMELINE_PHOTO/});
   await assert.rejects(owner(c=>c.query('update public.app_note_timeline set day=$1 where id=$2',['2099-01-01',first.id])),{message:/NOTE_TIMELINE_DAY/});
   for(const col of ['note_id','workspace_id','source','version','updated_at','created_at'])
    await assert.rejects(owner(c=>c.query(`update public.app_note_timeline set ${col}=${col} where id=$1`,[first.id])),{code:'42501'},col);
   await assert.rejects(owner(c=>c.query('delete from public.app_note_timeline where id=$1',[first.id])),{code:'42501'});
   await owner(c=>c.query('update public.app_note_timeline set deleted_at=now() where id=$1',[first.id]));
   assert.equal(await owner(c=>c.query('select count(*)::int n from public.app_note_timeline where deleted_at is null')).then(x=>x.rows[0].n),2);
   await owner(c=>c.query('update public.app_note_timeline set deleted_at=null where id=$1',[first.id]));
  });
  await t.test('records of a note in trash cannot be edited; deleting the note for good removes its records',async()=>{
   await pool.query('update public.app_notes set deleted_at=now() where id=$1',[N1]);
   await assert.rejects(owner(c=>c.query('update public.app_note_timeline set memo=$1 where id=$2',['x',first.id])),{message:/NOTE_TIMELINE_NOTE/});
   await pool.query('update public.app_notes set deleted_at=null where id=$1',[N1]);
   const tmp='37000000-0000-4000-8000-000000000009';
   await pool.query(`insert into public.app_notes(id,workspace_id,title) values ('${tmp}','${WS_A}','지울 노트')`);
   await add(owner,{note:tmp});
   await pool.query('delete from public.app_notes where id=$1',[tmp]);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_timeline where note_id=$1',[tmp])).rows[0].n,0);
  });
  await t.test('folder marks: owner saves through the function only; shapes refused; others refused',async()=>{
   assert.deepEqual((await setDef(OWNER,F1,plantMarks)).rows[0].r,{ok:true,id:F1,timeline_def:plantMarks});
   await setDef(OWNER,F1,{on:false,marks:[]});
   await setDef(OWNER,F1,{on:true,marks:[{key:'old',icon:'·',label:'옛 이름',hidden:true,num:true,unit:'cm'},{key:'a',icon:'1',label:'a',num:true},{key:'b',icon:'2',label:'b',num:true},{key:'c',icon:'3',label:'c',num:true}]});
   await setDef(OWNER,F1,null);
   const m=k=>({key:k,icon:'·',label:k});
   const bads=[[],{on:true},{marks:[]},{on:'yes',marks:[]},{on:true,marks:[],extra:1},{on:true,marks:[{...m('a'),key:'A'}]},
    {on:true,marks:[m('a'),m('a')]},{on:true,marks:[{...m('a'),unit:'cm'}]},{on:true,marks:[{...m('a'),num:false}]},{on:true,marks:[{...m('a'),label:''}]},
    {on:true,marks:[{...m('a'),label:'x'.repeat(21)}]},{on:true,marks:[{...m('a'),color:1}]},{on:true,marks:Array.from({length:21},(_,i)=>m('k'+i))},
    {on:true,marks:['a','b','c','d'].map(k=>({...m(k),num:true}))},{on:true,marks:[],summary:{start:''}},{on:true,marks:[],summary:{end:'x'}}];
   for(const b of bads)await assert.rejects(setDef(OWNER,F1,b),{code:'22023',message:/NOTE_FOLDER_TIMELINE_ARGS/},JSON.stringify(b));
   await assert.rejects(setDef(STRANGER,F1,plantMarks),{code:'42501',message:/NOTE_FOLDER_TIMELINE_FORBIDDEN/});
   await assert.rejects(setDef(OWNER,F_OTHER,plantMarks),{code:'42501',message:/NOTE_FOLDER_TIMELINE_FORBIDDEN/});
   await assert.rejects(setDef('',F1,plantMarks,'anon'),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_note_folders set timeline_def=$1 where id=$2',[JSON.stringify(plantMarks),F1])),{code:'42501'});
  });
  await t.test('rollback restores the snapshot; apply again works',async()=>{
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const again=await run('apply','9994');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
