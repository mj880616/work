// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic.
// NT3(20261209170000_note_subnote_depth3): 하위 노트 세 단계 — 4단계 만들기·옮겨서 넘기기·자기 하위로 옮기기 거절,
// 노트를 휴지통에 넣으면 하위까지 함께, 되살리면 함께 들어간 하위만 함께. 노트 표 모양은 note-parent-db.test.mjs와 같게 합성하고 앞 단계 migration을 먼저 적용한다.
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
const version='20261209170000',name='note_subnote_depth3',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const id=n=>`2c000000-0000-4000-8000-${String(n).padStart(12,'0')}`;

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
  create function private.app_trash_note_before_delete() returns trigger language plpgsql security definer set search_path = '' as $$
  begin
    if old.deleted_at is not null or old.kind not in ('basket', 'note') or pg_catalog.pg_trigger_depth() > 1 then return old; end if;
    update public.app_notes set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
    return null;
  end $$;
  revoke all on function private.app_trash_note_before_delete() from public, anon, authenticated, service_role;
  create trigger app_notes_a_trash_before_delete before delete on public.app_notes for each row execute function private.app_trash_note_before_delete();`;

test('NT3 DB: 3 levels, move height, self-subtree refused, trash cascades with sub-notes and restore brings them back, rollback',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'note-depth3-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(notesShape);
  await pool.query(await read('supabase/migrations/20261203120000_note_parent.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql');
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value??r.ok]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn);
  const mk=(n,parent=null,ws=WS_A)=>owner(c=>c.query('insert into public.app_notes(id,workspace_id,kind,parent_note_id) values($1,$2,$3,$4)',[id(n),ws,'note',parent==null?null:id(parent)]));
  const setParent=(n,p)=>owner(c=>c.query('update public.app_notes set parent_note_id=$2 where id=$1',[id(n),p==null?null:id(p)]));
  const trashed=async(...ns)=>(await pool.query('select id from public.app_notes where deleted_at is not null and id = any($1) order by id',[ns.map(id)])).rows.map(r=>r.id);
  // 지금 판(10단계)에서 이미 4단계까지 있는 노트(1›2›3›4)도 적용 뒤 그대로 둔다.
  await mk(1);await mk(2,1);await mk(3,2);await mk(4,3);
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('pair files pass the workflow parser (expanded flow); precheck all 예 and records the deep count',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.deepEqual(plan.targets,[]); // 표 모양을 바꾸지 않는다(함수·트리거만)
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).rules,'expanded');
   assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}));
   const summary=(await read('docs/'+stem+'.summary.md')).trim().split('\n');
   assert.deepEqual(summary.map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/to (anon|public)\b|rtw_|disable row level|drop policy|alter policy|grant /i);
   yes(beforeCheck);assert.equal(v(beforeCheck)['notes deeper than 3 levels'],'1');
  });
  await t.test('before apply: the depth 10 guard lets a 4th level through (the failure this fixes)',async()=>{
   await mk(5);await mk(6,5);await mk(7,6);
   await mk(8,7); // 4단계 — 지금 판은 받는다
   await pool.query('delete from public.app_notes where id=$1',[id(8)]);await pool.query('delete from public.app_notes where id=$1',[id(8)]);
  });
  await t.test('dry-run leaves no trace; apply passes postcheck; deep existing rows untouched',async()=>{
   await pool.query(migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   await pool.query(migration);assert.equal(await history(),1);
   yes((await pool.query(postcheck)).rows);
   assert.equal((await pool.query('select parent_note_id from public.app_notes where id=$1',[id(4)])).rows[0].parent_note_id,id(3));
   assert.equal((await pool.query("select has_table_privilege('anon','public.app_notes','select') g")).rows[0].g,false);
  });
  await t.test('2nd and 3rd levels are made; a 4th level is refused (insert and move)',async()=>{
   await mk(10);await mk(11,10);await mk(12,11);
   await assert.rejects(mk(13,12),/NOTE_PARENT_DEPTH/);
   await mk(13);await assert.rejects(setParent(13,12),/NOTE_PARENT_DEPTH/);
   await assert.rejects(pool.query("insert into public.app_notes(workspace_id,parent_note_id) values($1,$2)",[WS_A,id(12)]),/NOTE_PARENT_DEPTH/); // 서버 키 경로도 같은 검사
  });
  await t.test('moving a note with sub-notes counts their height; moving under its own sub-note is refused',async()=>{
   await mk(20);await mk(21,20); // 20›21 (높이 2)
   await setParent(20,10);       // 10›20›21 = 3단계: 받음
   await assert.rejects(setParent(20,11),/NOTE_PARENT_DEPTH/); // 10›11›20›21 = 4단계
   await setParent(20,null);
   await assert.rejects(setParent(20,21),/NOTE_PARENT_CYCLE/);  // 자기 하위로
   await assert.rejects(setParent(10,12),/NOTE_PARENT_CYCLE|NOTE_PARENT_DEPTH/);
   await assert.rejects(setParent(10,10),/app_notes_parent_not_self|NOTE_PARENT_CYCLE/);
  });
  await t.test('trashing a parent trashes its sub-notes (all levels); restore brings back only those trashed with it',async()=>{
   await mk(30);await mk(31,30);await mk(32,31);await mk(33,30);
   await owner(c=>c.query('delete from public.app_notes where id=$1',[id(33)])); // 따로 먼저 지운 하위
   await new Promise(r=>setTimeout(r,15));
   const del=await owner(c=>c.query('delete from public.app_notes where id=$1',[id(30)])); // 화면 삭제 = 휴지통 표시
   assert.equal(del.rowCount,0);
   assert.deepEqual(await trashed(30,31,32,33),[id(30),id(31),id(32),id(33)]);
   // 되살리기(app_trash_restore와 같은 표시 지우기)
   await pool.query('update public.app_notes set deleted_at=null where id=$1 and deleted_at is not null',[id(30)]);
   assert.deepEqual(await trashed(30,31,32,33),[id(33)]);
   // 하위 하나만 지우면 그 아래만 함께, 위는 그대로
   await owner(c=>c.query('delete from public.app_notes where id=$1',[id(31)]));
   assert.deepEqual(await trashed(30,31,32),[id(31),id(32)]);
   await pool.query('update public.app_notes set deleted_at=null where id=$1',[id(31)]);
   assert.deepEqual(await trashed(30,31,32),[]);
  });
  await t.test('the stranger cannot see, trash or move my notes; other workspaces are untouched',async()=>{
   await pool.query("insert into public.app_notes(id,workspace_id) values($1,$2)",[id(90),WS_B]);
   assert.equal((await as('authenticated',STRANGER,c=>c.query('delete from public.app_notes where id=$1',[id(10)]))).rowCount,0);
   assert.equal((await as('authenticated',STRANGER,c=>c.query('update public.app_notes set parent_note_id=null where id=$1',[id(11)]))).rowCount,0);
   assert.deepEqual(await trashed(10,11,12),[]);
   await assert.rejects(pool.query('update public.app_notes set parent_note_id=$2 where id=$1',[id(90),id(10)]),/NOTE_PARENT_INVALID/);
  });
  await t.test('rollback (SQL Editor) restores the depth 10 guard and removes the cascade',async()=>{
   await pool.query(rollbackSQL);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   yes((await pool.query(postcheck)).rows);
   await mk(14,12); // 앞 판: 4단계 다시 받음
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
