// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic.
// NOTE-하위노트 ①(20261203120000_note_parent): app_notes.parent_note_id — 하위 노트 칸.
// 서버 검사: 상위 노트는 같은 작업공간의 휴지통 밖 노트, 순환·자기 자신·깊이 10 초과 거절, 영구 삭제 시 하위 노트는 최상위로 남음.
// 노트 표는 이 migration이 쓰는 칸과 기존 정책 모양만 합성한다(운영 migration 체인 전체는 trash-notes-db.test.mjs가 이미 지킨다).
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
import {prepareMigration,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
const version='20261203120000',name='note_parent',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const id=n=>`2b000000-0000-4000-8000-${String(n).padStart(12,'0')}`;

const notesShape=`
  insert into supabase_migrations.schema_migrations(version,name) values ('20261026100000','trash_notes_db');
  create table public.app_notes(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    kind text not null default 'note',raw_text text not null default 'x',deleted_at timestamptz);
  alter table public.app_notes enable row level security;
  revoke all on public.app_notes from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_notes to authenticated;
  create policy notes_owner_all on public.app_notes for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy app_notes_trash_hidden on public.app_notes as restrictive for all to authenticated using (deleted_at is null) with check (deleted_at is null);
  -- 운영 휴지통 트리거(20261026100000)와 같은 동작: 종류 basket·note의 DELETE는 표시만, 이미 휴지통 행이면 진짜 삭제.
  create function private.app_trash_note_before_delete() returns trigger language plpgsql security definer set search_path = '' as $$
  begin
    if old.deleted_at is not null or old.kind not in ('basket', 'note') or pg_catalog.pg_trigger_depth() > 1 then return old; end if;
    update public.app_notes set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
    return null;
  end $$;
  revoke all on function private.app_trash_note_before_delete() from public, anon, authenticated, service_role;
  create trigger app_notes_a_trash_before_delete before delete on public.app_notes for each row execute function private.app_trash_note_before_delete();`;

test('NOTE-하위노트 DB: prechecks, apply, same-workspace live-note parent only, no cycles, set null on purge, rollback guard',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'note-parent-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(notesShape);
  const migration=await read('supabase/migrations/'+stem+'.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql');
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value??r.ok]));
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn);
  const mk=(n,{ws=WS_A,kind='note',parent=null}={})=>pool.query('insert into public.app_notes(id,workspace_id,kind) values($1,$2,$3)',[id(n),ws,kind]).then(()=>parent&&setParent(n,parent));
  const setParent=(n,p)=>owner(c=>c.query('update public.app_notes set parent_note_id=$2 where id=$1',[id(n),p==null?null:id(p)]));
  await mk(1);await mk(2);await mk(3);await mk(4,{kind:'basket'});await mk(50,{ws:WS_B});
  const before=(await pool.query(snapshot)).rows,beforeCheck=v((await pool.query(precheck)).rows);

  await t.test('pair files pass the workflow parser; the migration takes the approval-once expanded flow',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.deepEqual(plan.targets.sort(),['app_notes']);
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).rules,'expanded');
   const summary=(await read('docs/'+stem+'.summary.md')).trim().split('\n');
   assert.deepEqual(summary.map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=migration.replace(/--.*$/gm,'');
   assert.match(code,/^begin;\n/);assert.match(code,/\ncommit;\n$/);
   assert.doesNotMatch(code,/to (anon|public)\b|rtw_|disable row level|drop policy|alter policy|as permissive|grant /i);
   assert.match(rollbackSQL,/SQL Editor\(폰 경로 C\) 전용/);
   assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}));
  });
  await t.test('precheck: every condition is 예; a missing previous step stops apply and changes nothing',async()=>{
   for(const [k,x] of Object.entries(beforeCheck).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);
   await pool.query("update supabase_migrations.schema_migrations set name='x' where version='20261026100000'");
   await assert.rejects(pool.query(migration),/NOTE_PARENT_PREREQUISITE_CHANGED/);await pool.query('rollback');
   await pool.query("update supabase_migrations.schema_migrations set name='trash_notes_db' where version='20261026100000'");
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('dry-run leaves no trace; apply passes postcheck',async()=>{
   await pool.query(migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   await pool.query(migration);assert.equal(await history(),1);
   for(const [k,x] of Object.entries(v((await pool.query(postcheck)).rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);
   assert.equal((await pool.query("select count(*)::int n from pg_policy where polrelid='public.app_notes'::regclass")).rows[0].n,2);
   assert.equal((await pool.query("select has_table_privilege('anon','public.app_notes','select') g")).rows[0].g,false);
  });
  await t.test('a note goes under a live note of the same workspace; list by parent works',async()=>{
   await setParent(2,1);await setParent(3,2);
   const rows=(await owner(c=>c.query('select id from public.app_notes where parent_note_id=$1',[id(1)]))).rows;
   assert.deepEqual(rows.map(r=>r.id),[id(2)]);
   await setParent(3,null);await setParent(3,2);
  });
  await t.test('refused: itself, a cycle, another workspace, a non-note, a missing note, a trashed note',async()=>{
   await assert.rejects(setParent(1,1),/app_notes_parent_not_self|NOTE_PARENT_CYCLE/); // 자기 자신: 서버 검사(순환)와 칸 검사 어느 쪽이든 거절
   await assert.rejects(setParent(1,3),/NOTE_PARENT_CYCLE/);
   await assert.rejects(setParent(1,50),/NOTE_PARENT_INVALID/);
   await assert.rejects(setParent(1,4),/NOTE_PARENT_INVALID/);
   await assert.rejects(owner(c=>c.query('update public.app_notes set parent_note_id=$2 where id=$1',[id(1),id(999)])),/NOTE_PARENT_INVALID/);
   await assert.rejects(pool.query('update public.app_notes set parent_note_id=$2 where id=$1',[id(1),id(50)]),/NOTE_PARENT_INVALID/); // 서버 키 경로도 같은 검사
   await assert.rejects(pool.query("insert into public.app_notes(workspace_id,kind,parent_note_id) values($1,'basket',$2)",[WS_A,id(1)]),/NOTE_PARENT_KIND/);
   await pool.query('update public.app_notes set deleted_at=now() where id=$1',[id(2)]);
   await assert.rejects(pool.query("insert into public.app_notes(workspace_id,parent_note_id) values($1,$2)",[WS_A,id(2)]),/NOTE_PARENT_INVALID/);
   await pool.query('update public.app_notes set deleted_at=null where id=$1',[id(2)]);
  });
  await t.test('the stranger cannot see or move my notes; depth over 10 is refused',async()=>{
   assert.equal((await as('authenticated',STRANGER,c=>c.query('select count(*)::int n from public.app_notes where parent_note_id is not null'))).rows[0].n,0);
   assert.equal((await as('authenticated',STRANGER,c=>c.query('update public.app_notes set parent_note_id=null where id=$1',[id(2)]))).rowCount,0);
   for(let n=10;n<=21;n++)await mk(n);
   for(let n=11;n<=20;n++)await setParent(n,n-1); // 맨 위 10에서 20까지 10단계
   await assert.rejects(setParent(21,20),/NOTE_PARENT_DEPTH/);
   await assert.rejects(setParent(10,20),/NOTE_PARENT_CYCLE/);
  });
  await t.test('trashing a parent keeps the link (restore puts it back); permanent delete keeps the sub-note as a top-level note',async()=>{
   await pool.query('update public.app_notes set parent_note_id=$2 where id=$1',[id(3),id(1)]);
   await owner(c=>c.query('delete from public.app_notes where id=$1',[id(1)])); // 화면 삭제 = 휴지통 표시만
   const kept=(await pool.query('select parent_note_id from public.app_notes where id=$1',[id(3)])).rows[0];
   assert.equal(kept.parent_note_id,id(1));
   assert.equal((await pool.query('select count(*)::int n from public.app_notes where id=$1 and deleted_at is not null',[id(1)])).rows[0].n,1);
   await pool.query('delete from public.app_notes where id=$1',[id(1)]); // 이미 휴지통 행 = 영구 삭제
   const r=(await pool.query('select parent_note_id from public.app_notes where id=$1',[id(3)])).rows;
   assert.equal(r.length,1);assert.equal(r[0].parent_note_id,null);
  });
  await t.test('rollback stops while a sub-note exists, then removes everything and the record',async()=>{
   await pool.query('update public.app_notes set parent_note_id=$2 where id=$1',[id(3),id(2)]);
   await assert.rejects(pool.query(rollbackSQL),/NOTE_PARENT_ROLLBACK_BLOCKED/);await pool.query('rollback');
   await pool.query('update public.app_notes set parent_note_id=null');
   await pool.query(rollbackSQL);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   for(const [k,x] of Object.entries(v((await pool.query(postcheck)).rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
