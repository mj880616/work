// Fresh local PostgreSQL 17 only. No Supabase, Google or production credentials. All data synthetic.
// V90-BR1 사업 보고 서식 저장 ① DB: app_meetings.transcript_doc + notes_doc jsonb null + ed1 shape check (<= 1 MiB)
// through the approved DB workflow runner (expanded rules, full flow), with a guarded SQL Editor rollback.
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
import {fixture,OWNER,STRANGER,WS_A,MEETING_A,MEETING_B} from './basket4-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261208140000',name='meeting_doc_columns',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

// Production-like app_meetings (owner RLS + trash restrictive policy, letters columns transcript_text·notes, attendees + 200-char check,
// anon revoked, updated_at touch trigger) — the shape after 20261025100000·20261110231000.
const schema=`
  alter table public.app_meetings
    add column series_name text, add column meeting_at timestamptz, add column transcript_text text, add column notes text,
    add column attendees text, add column deleted_at timestamptz,
    add column created_at timestamptz not null default now(), add column updated_at timestamptz not null default now();
  alter table public.app_meetings add constraint app_meetings_attendees_length_check check (attendees is null or char_length(attendees) <= 200);
  alter table public.app_meetings enable row level security;
  create policy task12a_owner_all on public.app_meetings for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy app_meetings_trash_hidden on public.app_meetings as restrictive for all to authenticated
    using (deleted_at is null) with check (deleted_at is null);
  revoke all on public.app_meetings from public, anon, authenticated, service_role;
  grant select, insert, update, delete on public.app_meetings to authenticated, service_role;
  create function private.app_touch_meeting() returns trigger language plpgsql as $$ begin new.updated_at = clock_timestamp(); return new; end $$;
  create trigger app_meetings_touch before update on public.app_meetings for each row execute function private.app_touch_meeting();
  update public.app_meetings set title='합성 운영위원회', transcript_text='| 합성 칸 |', notes='합성 특이' where id='${MEETING_A}';
  insert into supabase_migrations.schema_migrations(version,name,statements) values ('20261110231000','bizreport_meeting_attendees',array['x']);
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;`;

const DOC={v:'ed1',doc:{type:'doc',content:[{type:'table',content:[{type:'table_row',content:[{type:'table_cell',content:[
  {type:'paragraph',content:[{type:'text',text:'합성 제목',marks:[{type:'strong'}]}]},{type:'paragraph',content:[{type:'text',text:'1. 첫 줄'}]}]}]}]},{type:'paragraph'}]}};

test('meeting doc columns: plan, precheck, dry-run, apply, shape check, owner boundary, guarded rollback',{timeout:180000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'meeting-doc-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const setDoc=(column,value,sub=OWNER,id=MEETING_A)=>as('authenticated',sub,c=>c.query(`update public.app_meetings set ${column}=$2::jsonb where id=$1`,[id,value===null?null:JSON.stringify(value)]));
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, one table; summary has three lines; workflow rollback refused (SQL Editor only)',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.targets,['app_meetings']);
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).flow,'full');
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}));
   const code=sql=>sql.replace(/--[^\n]*/g,''); // 주석 밖 SQL만
   for(const file of [migration,precheck,postcheck,snapshot,rollbackSQL])assert.doesNotMatch(code(file),/information_schema/);
   assert.doesNotMatch(code(migration),/\b(grant|revoke|create policy|alter policy|drop policy|create function|create trigger|create index|security definer)\b/i);
   assert.doesNotMatch(code(migration),/\b(anon|public)\s*;/i);
   assert.match(code(migration),/insert into supabase_migrations\.schema_migrations[\s\S]*'20261208140000', 'meeting_doc_columns'[\s\S]*\);\s*commit;\s*$/);
   const lines=summary.trim().split('\n');assert.equal(lines.length,3);
   assert.match(lines[0],/^무엇이 바뀌나: /);assert.match(lines[1],/^잘못되면: /);assert.match(lines[2],/^되돌리는 법: /);
  });
  await t.test('precheck as the read-only role: expected values; owner sees the same',async()=>{
   const v=values(beforeCheck);
   for(const [item,value] of Object.entries(v))if(/^(예|아니오)$/.test(value))assert.equal(value,item==='anon or public table privilege'?'아니오':'예',item);
   assert.deepEqual([v['new column count'],v['new check count'],v['meetings rows']],['0','0','2']);
   assert.deepEqual((await pool.query(precheck)).rows,beforeCheck);
  });
  await t.test('before apply the columns do not exist',async()=>{
   await assert.rejects(setDoc('transcript_doc',DOC),{code:'42703'});
  });
  await t.test('a second permissive policy stops the migration before any change',async()=>{
   await pool.query('create policy extra_read on public.app_meetings for select to authenticated using (private.app_is_workspace_owner(workspace_id))');
   assert.equal(values(await readOnly(precheck))['one permissive owner policy (task12a shape)'],'아니오');
   const c=await pool.connect();try{await assert.rejects(c.query(migration),/MEETING_DOC_COLUMNS_PREREQUISITE_CHANGED/);await c.query('rollback');}finally{c.release();}
   await pool.query('drop policy extra_read on public.app_meetings');
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('dry-run leaves schema, rows and history unchanged',async()=>{
   const dry=await run('dry-run','9941');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);assert.deepEqual(await readOnly(precheck),beforeCheck);
  });
  await t.test('apply passes postcheck; existing rows null and letters untouched; second apply refused',async()=>{
   const apply=await run('apply','9942');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck)),pre=values(beforeCheck);
   for(const [item,value] of Object.entries(post)){
    if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
    else if(pre[item]!==undefined)assert.equal(value,pre[item],item);
   }
   assert.deepEqual((await pool.query('select transcript_text,notes,transcript_doc,notes_doc from public.app_meetings where id=$1',[MEETING_A])).rows,
     [{transcript_text:'| 합성 칸 |',notes:'합성 특이',transcript_doc:null,notes_doc:null}]);
   const again=await run('apply','9943');assert.equal(again.ok,false);
  });
  await t.test('owner writes and reads a doc; wrong shapes and over 1 MiB refused; stranger and anon cannot',async()=>{
   assert.equal((await setDoc('transcript_doc',DOC)).rowCount,1);
   assert.equal((await setDoc('notes_doc',DOC)).rowCount,1);
   assert.deepEqual((await as('authenticated',OWNER,c=>c.query('select transcript_doc from public.app_meetings where id=$1',[MEETING_A]))).rows[0].transcript_doc,DOC);
   for(const bad of [{v:'ed1'},{v:'ed2',doc:{content:[]}},{v:'ed1',doc:{content:{}}},[1],'글자'])
     await assert.rejects(setDoc('transcript_doc',bad),{code:'23514'},JSON.stringify(bad));
   const big={v:'ed1',doc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'가'.repeat(400000)}]}]}};
   await assert.rejects(setDoc('notes_doc',big),{code:'23514'});
   assert.equal((await as('authenticated',OWNER,c=>c.query('insert into public.app_meetings(id,workspace_id,title,transcript_text,transcript_doc) values (gen_random_uuid(),$1,$2,$3,$4::jsonb)',[WS_A,'합성 새 회의','합성 글',JSON.stringify(DOC)]))).rowCount,1);
   assert.equal((await setDoc('transcript_doc',DOC,STRANGER)).rowCount,0);
   assert.equal((await setDoc('transcript_doc',DOC,OWNER,MEETING_B)).rowCount,0);
   assert.equal((await as('authenticated',STRANGER,c=>c.query('select count(*)::int n from public.app_meetings where transcript_doc is not null'))).rows[0].n,0);
   await assert.rejects(as('anon','',c=>c.query('select transcript_doc from public.app_meetings')),{code:'42501'});
   assert.equal((await setDoc('notes_doc',null)).rowCount,1);
  });
  await t.test('rollback: blocked while a report keeps a doc; then the columns are gone and apply works again',async()=>{
   const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),/MEETING_DOC_COLUMNS_ROLLBACK_BLOCKED: reports with a saved format/);await c.query('rollback');}finally{c.release();}
   await pool.query("delete from public.app_meetings where title='합성 새 회의'");
   await pool.query('update public.app_meetings set transcript_doc=null,notes_doc=null');
   await pool.query(rollbackSQL);
   assert.equal((await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1',[version])).rows[0].n,0);
   assert.equal(values(await readOnly(postcheck))['columns, checks and history agree'],'예');
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const again=await run('apply','9946');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
