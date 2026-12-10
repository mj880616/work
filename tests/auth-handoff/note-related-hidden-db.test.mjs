// Fresh local PostgreSQL only. No Supabase, Google, OpenAI or production credentials. All data synthetic.
// NOTE-관련숨기기 DB(20261211070000_note_related_hidden): 소유자만, 이 노트·숨길 노트·자료가 같은 작업공간만, 고치기 없음, 노트 삭제 시 정리.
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
const version='20261211070000',name='note_related_hidden',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
// 노트·자료 표는 이 migration이 읽는 칸만 갖춘 합성 모양이다(운영과 같은 소유자 정책).
const prerequisites=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  create table public.app_notes(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id),
    raw_text text not null default '', kind text not null default 'note');
  alter table public.app_notes enable row level security;
  revoke all on table public.app_notes from public, anon, authenticated, service_role;
  grant select, insert, update, delete on table public.app_notes to authenticated;
  create policy notes_owner_all on public.app_notes for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create table public.app_documents(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id),
    title text not null default '');
  alter table public.app_documents enable row level security;
  revoke all on table public.app_documents from public, anon, authenticated, service_role;
  grant select on table public.app_documents to authenticated;
  create policy documents_owner_read on public.app_documents for select to authenticated using (private.app_is_workspace_owner(workspace_id));
  revoke usage on schema private from service_role;`;

test('note related hidden db: plan, dry-run, apply, owner boundary, same-workspace targets only, cascade, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'note-related-hidden-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn),server=fn=>as('service_role','',fn);
  const addNote=(ws,kind='note')=>pool.query("insert into public.app_notes(workspace_id,raw_text,kind) values ($1,'가상 노트',$2) returning id",[ws,kind]).then(r=>r.rows[0].id);
  const addDoc=ws=>pool.query("insert into public.app_documents(workspace_id,title) values ($1,'가상 자료') returning id",[ws]).then(r=>r.rows[0].id);
  const noteA=await addNote(WS_A),noteA2=await addNote(WS_A),noteA3=await addNote(WS_A),basketA=await addNote(WS_A,'basket'),noteB=await addNote(WS_B);
  const docA=await addDoc(WS_A),docB=await addDoc(WS_B);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  const ins='insert into public.app_note_related_hidden(workspace_id,note_id,target_kind,target_id) values ($1,$2,$3,$4) returning id';

  await t.test('files: expanded rules, no functions or triggers, summary 3 lines',()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');
   assert.deepEqual([...plan.functions],[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/create (or replace )?function|create trigger|rtw_|app_collab|\bto (anon|public)\b|alter table public\.app_(notes|documents)|security definer|grant update/i);
   assert.doesNotMatch(rollbackSQL.replace(/--.*$/gm,''),/app_notes|app_documents|truncate|cascade|grant /i);
  });
  await t.test('precheck yes, dry-run changes nothing, apply passes postcheck, second apply refused',async()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.ok,'예',r.item);
   assert.equal((await run('apply','9973')).ok,false);
  });
  await t.test('owner hides a note and a document on one note only, reads them back, un-hides',async()=>{
   const a=(await owner(c=>c.query(ins,[WS_A,noteA,'note',noteA2]))).rows[0].id;
   await owner(c=>c.query(ins,[WS_A,noteA,'document',docA]));
   await owner(c=>c.query(ins,[WS_A,noteA3,'note',noteA2]));
   const rows=(await owner(c=>c.query('select note_id,target_kind,target_id from public.app_note_related_hidden order by created_at,id'))).rows;
   assert.equal(rows.length,3);
   assert.equal(rows.filter(r=>r.note_id===noteA).length,2);
   // 같은 노트에서 같은 대상은 한 줄뿐.
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteA,'note',noteA2])),{code:'23505'});
   // 고치기 권한 없음, id·created_at 직접 넣기 없음.
   await assert.rejects(owner(c=>c.query("update public.app_note_related_hidden set target_id=$2 where id=$1",[a,noteA3])),/permission denied/);
   await assert.rejects(owner(c=>c.query("insert into public.app_note_related_hidden(id,workspace_id,note_id,target_kind,target_id) values (gen_random_uuid(),$1,$2,'note',$3)",[WS_A,noteA2,noteA3])),/permission denied/);
   assert.equal((await owner(c=>c.query('delete from public.app_note_related_hidden where id=$1',[a]))).rowCount,1);
   await owner(c=>c.query(ins,[WS_A,noteA,'note',noteA2]));
  });
  await t.test('shape checks: bad kind, hiding itself refused',async()=>{
   // 정책 검사(종류가 note·document가 아니면 대상 확인이 안 됨)나 check가 먼저 막는다 — 어느 쪽이든 거절.
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteA2,'task',noteA3])),/row-level security|check constraint/);
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteA2,'note',noteA2])),/row-level security|check constraint/);
   await assert.rejects(pool.query(ins,[WS_A,noteA2,'task',noteA3]),{code:'23514'});
   await assert.rejects(pool.query(ins,[WS_A,noteA2,'note',noteA2]),{code:'23514'});
  });
  await t.test('boundaries: other workspace note or document, basket row, unknown id, stranger, anon and server blocked',async()=>{
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteA2,'note',noteB])),/row-level security/);
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteA2,'document',docB])),/row-level security/);
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteB,'note',noteA2])),/row-level security/);
   await assert.rejects(owner(c=>c.query(ins,[WS_B,noteB,'note',noteB])),/row-level security|23514/);
   await assert.rejects(owner(c=>c.query(ins,[WS_A,basketA,'note',noteA2])),/row-level security/);
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteA2,'note',basketA])),/row-level security/);
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteA2,'note',docA])),/row-level security/);
   await assert.rejects(owner(c=>c.query(ins,[WS_A,noteA2,'document',noteA3])),/row-level security/);
   await assert.rejects(stranger(c=>c.query(ins,[WS_A,noteA2,'note',noteA3])),/row-level security/);
   assert.deepEqual((await stranger(c=>c.query('select 1 from public.app_note_related_hidden'))).rows,[]);
   assert.equal((await stranger(c=>c.query('delete from public.app_note_related_hidden'))).rowCount,0);
   await assert.rejects(as('anon','',c=>c.query('select 1 from public.app_note_related_hidden')),/permission denied/);
   await assert.rejects(as('anon','',c=>c.query(ins,[WS_A,noteA2,'note',noteA3])),/permission denied/);
   await assert.rejects(server(c=>c.query('select 1 from public.app_note_related_hidden')),/permission denied/);
   const noteB2=await addNote(WS_B);
   await pool.query("insert into public.app_note_related_hidden(workspace_id,note_id,target_kind,target_id) values ($1,$2,'note',$3)",[WS_B,noteB,noteB2]);
   assert.equal((await owner(c=>c.query('select 1 from public.app_note_related_hidden where workspace_id=$1',[WS_B]))).rows.length,0);
  });
  await t.test('deleting a note removes its hidden rows only',async()=>{
   const left=(await pool.query('select count(*)::int n from public.app_note_related_hidden where note_id<>$1',[noteA])).rows[0].n;
   assert.ok((await pool.query('select count(*)::int n from public.app_note_related_hidden where note_id=$1',[noteA])).rows[0].n>=2);
   await pool.query('delete from public.app_notes where id=$1',[noteA]);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_related_hidden where note_id=$1',[noteA])).rows[0].n,0);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_related_hidden')).rows[0].n,left);
  });
  await t.test('rollback: new table and record gone, notes and documents untouched, re-apply works',async()=>{
   const notes=(await pool.query('select count(*)::int n from public.app_notes')).rows[0].n,docs=(await pool.query('select count(*)::int n from public.app_documents')).rows[0].n;
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   for(const r of await readOnly(postcheck))assert.equal(r.ok,'예',r.item);
   assert.equal((await pool.query('select count(*)::int n from public.app_notes')).rows[0].n,notes);
   assert.equal((await pool.query('select count(*)::int n from public.app_documents')).rows[0].n,docs);
   await pool.query(migration);
   for(const r of await readOnly(postcheck))assert.equal(r.ok,'예',r.item);
  });
 }finally{
  await closePool(pool);
  await cluster?.stop();
 }
});
