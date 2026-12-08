// Fresh local PostgreSQL 17 only. No Supabase, Google or production credentials. All data synthetic.
// V90-TG1 노트 태그 칸 ① DB(20261208210000_note_tags_column): app_notes.tags text[] not null default '{}' + 모양 검사
// through the approved DB workflow runner (expanded rules, full flow), owner boundary (남의 노트 태그 못 고침), guarded SQL Editor rollback.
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
const version='20261208210000',name='note_tags_column',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const NOTE_A='26000000-0000-4000-8000-000000000001',NOTE_B='26000000-0000-4000-8000-000000000002';

// Production-like app_notes: the columns this migration and the tests touch, owner policy + restrictive trash policy, anon revoked.
const schema=`
  insert into supabase_migrations.schema_migrations(version,name) values ('20261203120000','note_parent');
  create table public.app_notes(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    kind text not null default 'note',title text,raw_text text not null default '',doc jsonb,attachments jsonb not null default '[]'::jsonb,
    metadata jsonb not null default '{}'::jsonb,deleted_at timestamptz,updated_at timestamptz not null default now());
  alter table public.app_notes enable row level security;
  revoke all on public.app_notes from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_notes to authenticated,service_role;
  create policy notes_owner_all on public.app_notes for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy app_notes_trash_hidden on public.app_notes as restrictive for all to authenticated using (deleted_at is null) with check (deleted_at is null);
  insert into public.app_notes(id,workspace_id,title,raw_text) values ('${NOTE_A}','${WS_A}','합성 노트','합성 본문 #가상태그'),('${NOTE_B}','${WS_B}','합성 남 노트','합성');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;`;

test('note tags column: plan, precheck, dry-run, apply, shape check, owner boundary, guarded rollback',{timeout:180000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'note-tags-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(schema);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const summary=await read('docs/'+stem+'.summary.md');
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value??r.ok]));
  const setTags=(tags,sub=OWNER,id=NOTE_A)=>as('authenticated',sub,c=>c.query('update public.app_notes set tags=$2::text[] where id=$1',[id,tags]));
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, one table; summary has three lines; workflow rollback refused (SQL Editor only)',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.targets,['app_notes']);
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).flow,'full');
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}));
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const code=sql=>sql.replace(/--[^\n]*/g,''); // 주석 밖 SQL만
   for(const file of [migration,precheck,postcheck,snapshot,rollbackSQL])assert.doesNotMatch(code(file),/information_schema/);
   assert.doesNotMatch(code(migration),/\b(grant|revoke|create policy|alter policy|drop policy|create function|create trigger|create index|security definer)\b/i);
   assert.doesNotMatch(code(migration),/\bupdate public\./i); // 자료는 이 파일에서 바꾸지 않는다(옮기기는 별도 migration)
   assert.match(code(migration),/insert into supabase_migrations\.schema_migrations[\s\S]*'20261208210000', 'note_tags_column'[\s\S]*\);\s*commit;\s*$/);
   const lines=summary.trim().split('\n');assert.equal(lines.length,3);
   assert.match(lines[0],/^무엇이 바뀌나: /);assert.match(lines[1],/^잘못되면: /);assert.match(lines[2],/^되돌리는 법: /);
  });
  await t.test('precheck as the read-only role: all 예; owner sees the same',async()=>{
   for(const [item,value] of Object.entries(values(beforeCheck)))if(item!=='recent migrations')assert.equal(value,'예',item);
   assert.deepEqual((await pool.query(precheck)).rows,beforeCheck);
  });
  await t.test('before apply the column does not exist',async()=>{
   await assert.rejects(setTags(['가상']),{code:'42703'});
  });
  await t.test('a third policy stops the migration before any change',async()=>{
   await pool.query('create policy extra_read on public.app_notes for select to authenticated using (private.app_is_workspace_owner(workspace_id))');
   assert.equal(values(await readOnly(precheck))['notes policies are owner plus trash hidden'],'아니오');
   const c=await pool.connect();try{await assert.rejects(c.query(migration),/NOTE_TAGS_COLUMN_PREREQUISITE_CHANGED/);await c.query('rollback');}finally{c.release();}
   await pool.query('drop policy extra_read on public.app_notes');
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('dry-run leaves schema, rows and history unchanged',async()=>{
   const dry=await run('dry-run','9951');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);assert.deepEqual(await readOnly(precheck),beforeCheck);
  });
  await t.test('apply passes postcheck; existing rows get an empty list and the body is untouched; second apply refused',async()=>{
   const apply=await run('apply','9952');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck)),pre=values(beforeCheck);
   for(const [item,value] of Object.entries(post)){
    if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
    else if(pre[item]!==undefined)assert.equal(value,pre[item],item);
   }
   assert.deepEqual((await pool.query('select title,raw_text,tags from public.app_notes where id=$1',[NOTE_A])).rows,[{title:'합성 노트',raw_text:'합성 본문 #가상태그',tags:[]}]);
   const again=await run('apply','9953');assert.equal(again.ok,false);
  });
  await t.test('owner writes and reads tags; wrong shapes refused by the check',async()=>{
   const good=['가상태그','Plan_2026','a-b','_합성','가'+'a'.repeat(39)];
   assert.equal((await setTags(good)).rowCount,1);
   assert.deepEqual((await as('authenticated',OWNER,c=>c.query('select tags from public.app_notes where id=$1',[NOTE_A]))).rows[0].tags,good);
   assert.equal((await setTags([])).rowCount,1);
   const bad=[['123'],['-가'],['가 나'],['#가'],['가,나'],['가'+'　'+'나'],['가'+'a'.repeat(40)],['가',''],['__'],['가\n나'],
     Array.from({length:51},(_,i)=>'가'+i)];
   for(const tags of bad)await assert.rejects(setTags(tags),{code:'23514'},JSON.stringify(tags));
   await assert.rejects(as('authenticated',OWNER,c=>c.query("update public.app_notes set tags=array['가',null]::text[] where id=$1",[NOTE_A])),{code:'23514'});
   await assert.rejects(as('authenticated',OWNER,c=>c.query("update public.app_notes set tags='{{가,나},{다,라}}'::text[] where id=$1",[NOTE_A])),{code:'23514'});
   await assert.rejects(as('authenticated',OWNER,c=>c.query('update public.app_notes set tags=null where id=$1',[NOTE_A])),{code:'23502'});
   assert.equal((await as('authenticated',OWNER,c=>c.query('insert into public.app_notes(workspace_id,title,raw_text,tags) values ($1,$2,$3,$4::text[])',[WS_A,'합성 새 노트','합성',['가상']]))).rowCount,1);
   assert.equal((await setTags(Array.from({length:50},(_,i)=>'가'+i))).rowCount,1);
  });
  await t.test('security: a stranger cannot read or change the owner tags; anon cannot at all',async()=>{
   assert.equal((await setTags(['남의태그'],STRANGER)).rowCount,0);
   assert.equal((await setTags(['남의태그'],OWNER,NOTE_B)).rowCount,0);
   assert.equal((await as('authenticated',STRANGER,c=>c.query('select count(*)::int n from public.app_notes where cardinality(tags)>0'))).rows[0].n,0);
   assert.equal((await as('authenticated',STRANGER,c=>c.query('select count(*)::int n from public.app_notes where id=$1',[NOTE_A]))).rows[0].n,0);
   await assert.rejects(as('anon','',c=>c.query('select tags from public.app_notes')),{code:'42501'});
   await assert.rejects(as('anon','',c=>c.query("update public.app_notes set tags='{가}'")),{code:'42501'});
   assert.deepEqual((await pool.query('select tags from public.app_notes where id=$1',[NOTE_B])).rows[0].tags,[]);
  });
  await t.test('rollback: blocked while a note keeps tags; then the column is gone and apply works again',async()=>{
   const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),/NOTE_TAGS_COLUMN_ROLLBACK_BLOCKED: notes with tags exist/);await c.query('rollback');}finally{c.release();}
   await pool.query("delete from public.app_notes where title='합성 새 노트'");
   await pool.query("update public.app_notes set tags='{}'");
   await pool.query(rollbackSQL);
   assert.equal((await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1',[version])).rows[0].n,0);
   assert.equal(values(await readOnly(postcheck))['column, check and history agree'],'예');
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const again=await run('apply','9956');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
