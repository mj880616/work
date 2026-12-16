// Fresh local PostgreSQL only. No Supabase, Google, OpenAI or production credentials. All data synthetic.
// BOARD-사진칸(요청 3642 ⑤, 사용자 결정 2026-12-11): 노트 보드 칸 표에 사진 칸(kind photo + photo_src·photo_key, 20261212020000_note_board_photo_cells).
// 사진 칸이면 출처(onedrive·gdrive)·열쇠 둘 다, 아니면 둘 다 없음, 틀린 출처·빈 열쇠·띄어쓰기 열쇠 거절, 옛 행 그대로, 주인만,
// 남·anon·server 막힘, 앞 단계 기록이 없으면 멈춤, 쓰는 중이면 되돌리기가 멈추고 비운 뒤 되돌리면 옛 모양 그대로.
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
import {fixture,OWNER,STRANGER,WS_A} from './basket4-fixture.mjs';
import {prepareMigration,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
const S='20261212020000_note_board_photo_cells';
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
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
  revoke usage on schema private from service_role;`;

test('note board photo cells: kind photo pointing at photo menu photos, owner only, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'note-board-photo-cells-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  for(const m of ['20261123090000_note_board_links','20261123120000_note_board_texts','20261125000000_note_board_mindmap','20261125020000_note_board_box_size','20261125040000_note_board_decor','20261126230000_note_board_branch_all'])
   await pool.query(await read('supabase/migrations/'+m+'.sql'));
  const mig=await read('supabase/migrations/'+S+'.sql');
  await assert.rejects(pool.query(mig),/PREREQUISITE_CHANGED/); // 글자 8단계·빈 상자 단계가 먼저
  await pool.query(await read('supabase/migrations/20261212010000_note_board_text_font_empty.sql'));
  const p=Object.fromEntries(await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(async k=>[k.split('.')[0],await read('docs/'+S+'.'+k)])));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn),server=fn=>as('service_role','',fn);
  const oldBox=(await pool.query("insert into public.app_note_board_texts(workspace_id,board_id,body,x,y) values ($1,'bpho0001','옛 상자',10,20) returning id",[WS_A])).rows[0].id;
  const before=(await pool.query(p.snapshot)).rows,pre=await readOnly(p.precheck);
  const insP="insert into public.app_note_board_texts(workspace_id,board_id,body,x,y,kind,shape,w,h,photo_src,photo_key) values ($1,'bpho0001','',10,10,$2,'rect',240,180,$3,$4) returning id";

  await t.test('files: pair files, summary 3 lines, approved workflow plans it as new-column grants',()=>{
   for(const sql of [p.precheck,p.postcheck,p.snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version:S.split('_')[0],runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');assert.deepEqual(plan.newColumnGrantTables,['app_note_board_texts']);
   const lines=p.summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((x,i)=>assert.ok(lines[i].startsWith(x)));
   const code=mig.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/create (or replace )?function|create trigger|create policy|drop policy|rtw_|app_collab|\bto (anon|public)\b|security definer|disable row level security|using \(true\)|with check \(true\)/i);
   assert.match(code,/commit;\s*$/);
  });
  await t.test('precheck yes, apply, postcheck yes, old row unchanged, second apply refused',async()=>{
   for(const r of pre)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   await pool.query(mig);
   for(const r of await readOnly(p.postcheck))assert.equal(r.ok,'예',r.item);
   assert.deepEqual((await pool.query('select body,kind,photo_src,photo_key from public.app_note_board_texts where id=$1',[oldBox])).rows[0],{body:'옛 상자',kind:'topic',photo_src:null,photo_key:null});
   await assert.rejects(pool.query(mig),/PREREQUISITE_CHANGED/);
  });
  await t.test('owner adds onedrive and gdrive photo cells; bad shapes refused',async()=>{
   await owner(c=>c.query(insP,[WS_A,'photo','onedrive','01ABCDEF!123']));
   const g=(await owner(c=>c.query(insP,[WS_A,'photo','gdrive','gd:1a2B3c']))).rows[0].id;
   await owner(c=>c.query("update public.app_note_board_texts set photo_key='gd:other' where id=$1",[g]));
   for(const [why,kind,src,key] of [['출처 없음','photo',null,'k'],['열쇠 없음','photo','onedrive',null],['폰 출처','photo','phone','ms:1'],['빈 열쇠','photo','gdrive',''],
    ['띄어쓰기 열쇠','photo','gdrive','a b'],['긴 열쇠','photo','gdrive','k'.repeat(301)],['상자에 사진','topic','onedrive','k'],['없는 종류','image',null,null]])
    await assert.rejects(owner(c=>c.query(insP,[WS_A,kind,src,key])),{code:'23514'},why);
  });
  await t.test('stranger, anon and server blocked',async()=>{
   assert.equal((await stranger(c=>c.query("update public.app_note_board_texts set photo_key='x' where workspace_id=$1",[WS_A]))).rowCount,0);
   assert.equal((await stranger(c=>c.query('select count(*)::int n from public.app_note_board_texts where workspace_id=$1',[WS_A]))).rows[0].n,0);
   await assert.rejects(stranger(c=>c.query(insP,[WS_A,'photo','onedrive','k'])),/row-level security/);
   await assert.rejects(as('anon','',c=>c.query('select photo_key from public.app_note_board_texts')),/permission denied/);
   await assert.rejects(server(c=>c.query('select photo_src from public.app_note_board_texts')),/permission denied/);
  });
  await t.test('rollback stops while in use; after clearing, rolls back to the old shape',async()=>{
   await assert.rejects(pool.query(p.rollback),/ROLLBACK_BLOCKED: photo cells/);
   await pool.query("delete from public.app_note_board_texts where kind='photo'");
   await pool.query(p.rollback);
   assert.deepEqual((await pool.query(p.snapshot)).rows,before);
   for(const r of await readOnly(p.postcheck))assert.equal(r.ok,'예',r.item);
   await pool.query(mig);
   for(const r of await readOnly(p.postcheck))assert.equal(r.ok,'예',r.item);
  });
 }finally{
  await closePool(pool);
  await cluster?.stop();
 }
});
