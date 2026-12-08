// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real organization or record text).
// TRASH-조직기록 ①(20261208100000_org_record_trash_cols, 이슈 #3636): 조직 기록 세 표에 deleted_at 칸 + restrictive 숨김 정책(Expand).
// - plan(확장 규칙)·사전 조건 멈춤(DEFINER 함수·보기·INVOKER가 아닌 읽기 함수·이미 있는 칸)·dry-run·apply·사후 확인(해시 같음)·두 번째 apply 거절.
// - 적용 직후 화면 변화 없음(아무도 deleted_at을 채우지 않음): 주인은 전과 같은 줄을 본다.
// - 휴지통 행(시험에서만 postgres가 표시)은 주인 REST 읽기·INVOKER 함수(실제 보고 표시 지킴이 + 읽기 함수 모양)에서 빠지고, 주인이 직접 표시할 수 없다.
//   남의 작업공간 경계 그대로, anon은 여전히 못 읽음, service_role은 정책을 건너뛴다(그래서 서버 키 Edge는 직접 거른다).
// - rollback(SQL Editor): 휴지통 행이 있으면 멈추고, 없으면 칸·정책·기록을 지워 적용 전 모양으로, 다시 적용 가능.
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
import {fixture,OWNER,STRANGER,WS_A,WS_B,ORG_A,ORG_B} from './basket4-fixture.mjs';
import {prerequisites,UPD_A,UPD_B,OLD} from './record-one-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261208100000',name='org_record_trash_cols',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const id=n=>`2a000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const TABLES=['app_suborganization_updates','app_suborganization_status_items','app_suborganization_timeline'];

// 조직 메모·타임라인: 운영처럼 조직 소유자 정책(task12a_owner_all)·표 단위 권한. 이름·내용은 가짜.
const orgTables=`
  create table public.app_suborganization_status_items(id uuid primary key, organization_id uuid not null references public.app_suborganizations(id) on delete cascade,
    body text not null, created_at timestamptz not null default now());
  create table public.app_suborganization_timeline(id uuid primary key, organization_id uuid not null references public.app_suborganizations(id) on delete cascade,
    title text not null, summary text, event_date date, event_year text, created_at timestamptz not null default now());
  ${['app_suborganization_status_items','app_suborganization_timeline'].map(t=>`
  alter table public.${t} enable row level security;
  revoke all on public.${t} from public, anon, authenticated, service_role;
  grant select, insert, update, delete on public.${t} to authenticated, service_role;
  create policy task12a_owner_all on public.${t} for all to authenticated
    using (private.app_is_owner_organization(organization_id)) with check (private.app_is_owner_organization(organization_id));`).join('')}
  grant select on public.app_suborganization_updates to service_role;
  insert into public.app_suborganization_status_items(id, organization_id, body) values ('${id(1)}', '${ORG_A}', '합성 메모'), ('${id(2)}', '${ORG_A}', '합성 메모 둘'), ('${id(3)}', '${ORG_B}', '남의 메모');
  insert into public.app_suborganization_timeline(id, organization_id, title) values ('${id(11)}', '${ORG_A}', '합성 사건'), ('${id(12)}', '${ORG_A}', '합성 사건 둘'), ('${id(13)}', '${ORG_B}', '남의 사건');`;

// 세 표를 읽는 운영 함수 중 이 시험 틀에 원문이 없는 다섯 개는 같은 서명·INVOKER 모양으로만 둔다(본문은 세 표를 세기만 함).
// 보고 표시 지킴이(private.app_report_line_marks_guard)는 진짜 migration(20261109100000_record_one_org)으로 만든다.
const readerShapes=`
  create function public.app_mcp_org_status(p_organization text default null) returns jsonb language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.jsonb_build_object('updates', (select count(*) from public.app_suborganization_updates),
      'status', (select count(*) from public.app_suborganization_status_items), 'timeline', (select count(*) from public.app_suborganization_timeline)) $f$;
  create function public.app_mcp_write(p_tool text, p_args jsonb) returns jsonb language sql security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_suborganization_updates)) $f$;
  create function public.app_mcp_write_undo(p_log_id uuid) returns jsonb language sql security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_suborganization_updates)) $f$;
  create function public.app_search_records(p_query text, p_kinds text[], p_per_kind integer, p_offset integer, p_kind text) returns jsonb
    language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_suborganization_timeline)) $f$;
  create function private.app_record_overlap_guard() returns trigger language plpgsql security invoker set search_path = '' as $f$
    begin perform 1 from public.app_suborganization_updates limit 1; return new; end $f$;
  create function private.app_weekly_org_lines_guard() returns trigger language plpgsql security invoker set search_path = '' as $f$
    begin perform 1 from public.app_suborganization_updates limit 1; return new; end $f$;
  revoke all on function public.app_mcp_org_status(text), public.app_mcp_write(text,jsonb), public.app_mcp_write_undo(uuid),
    public.app_search_records(text,text[],integer,integer,text) from public, anon, service_role;
  grant execute on function public.app_mcp_org_status(text), public.app_mcp_write(text,jsonb), public.app_mcp_write_undo(uuid),
    public.app_search_records(text,text[],integer,integer,text) to authenticated;
  revoke all on function private.app_record_overlap_guard(), private.app_weekly_org_lines_guard() from public, anon, authenticated, service_role;`;

test('org record trash columns: plan, guards, dry-run, apply, hidden rows, owner boundary, invoker readers, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'org-record-trash-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261109100000_record_one_org.sql'));
  await pool.query(orgTables);await pool.query(readerShapes);
  const q=(sql,p)=>pool.query(sql,p);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,rid)=>runMigrationPlan(prepareMigration({mode,version,runId:rid,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const history=async()=>(await q('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  const seen=(fn,table)=>fn(async c=>(await c.query(`select id from public.${table} order by id`)).rows.map(r=>r.id));
  const allRows=async()=>{const out={};for(const tb of TABLES)out[tb]=(await q(`select * from public.${tb} order by id`)).rows.map(r=>{const{deleted_at,...rest}=r;return JSON.stringify(rest);});return out;};
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck)),rowsBefore=await allRows();
  const ownerBefore={};for(const tb of TABLES)ownerBefore[tb]=await seen(owner,tb);
  const addMark=(key)=>owner(async c=>(await c.query(
   "insert into public.app_report_line_marks(workspace_id,week_start,section,ref_kind,ref_key) values ($1,'2026-12-07','org','org_update',$2) returning id",[WS_A,key])).rows[0].id);

  await t.test('approval plan: expanded rules, full flow, 3 restrictive policies, no definer, grants or triggers',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review,{definer:[],policies:3,restrictive:3,grants:0,triggers:0,revokes:0});
   assert.deepEqual([...plan.targets].sort(),[...TABLES].sort());
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).flow,'full');
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });

  await t.test('precheck: every yes/no item is yes; hashes recorded',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   for(const k of ['known readers definition hash','owner policies hash','table grants hash','other columns hash'])assert.match(beforeCheck[k],/^[0-9a-f]{32}$/,k);
  });

  await t.test('guard stops: a definer reader, a reader turned definer, a view, an existing column',async()=>{
   for(const change of [
    `create function public.synthetic_leak() returns bigint language sql security definer set search_path = '' as $f$ select count(*) from public.app_suborganization_timeline $f$`,
    `create or replace function public.app_mcp_write(p_tool text, p_args jsonb) returns jsonb language sql security definer set search_path = '' as $f$ select pg_catalog.to_jsonb((select count(*) from public.app_suborganization_updates)) $f$`,
    `create view public.synthetic_status_view as select id from public.app_suborganization_status_items`,
    `alter table public.app_suborganization_timeline add column deleted_at timestamptz`,
    `drop function public.app_mcp_write_undo(uuid)`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/ORG_RECORD_TRASH_COLS_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
  });

  await t.test('dry-run changes nothing; apply passes postcheck with equal hashes; second apply refused; rows untouched',async()=>{
   const dry=await run('dry-run','9961');assert.equal(dry.ok,true,dry.summary);
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
   const apply=await run('apply','9962');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(post))assert.equal(value,/hash$/.test(item)?beforeCheck[item]:'예',item);
   assert.equal((await run('apply','9963')).ok,false);
   assert.deepEqual(await allRows(),rowsBefore);
   for(const tb of TABLES)assert.equal((await q(`select count(*)::int n from public.${tb} where deleted_at is not null`)).rows[0].n,0,tb);
  });

  await t.test('no visible change right after apply: owner and stranger see the same rows; app writes still work',async()=>{
   for(const tb of TABLES)assert.deepEqual(await seen(owner,tb),ownerBefore[tb],tb);
   assert.deepEqual(await seen(stranger,'app_suborganization_updates'),[UPD_B]);
   const added=await owner(async c=>(await c.query("insert into public.app_suborganization_updates(workspace_id,organization_id,raw_text) values ($1,$2,'합성 새 기록') returning id",[WS_A,ORG_A])).rows[0].id);
   await owner(c=>c.query("update public.app_suborganization_updates set raw_text='합성 고친 기록' where id=$1",[added]));
   await owner(c=>c.query('delete from public.app_suborganization_updates where id=$1',[added]));
   assert.ok(await addMark(UPD_A));
  });

  await t.test('owner cannot mark rows as trash directly (with check), on any of the three tables',async()=>{
   await assert.rejects(owner(c=>c.query('update public.app_suborganization_updates set deleted_at=now() where id=$1',[UPD_A])),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_suborganization_status_items set deleted_at=now() where id=$1',[id(1)])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("insert into public.app_suborganization_timeline(id,organization_id,title,deleted_at) values ($1,$2,'합성',now())",[id(14),ORG_A])),{code:'42501'});
   for(const tb of TABLES)assert.equal((await q(`select count(*)::int n from public.${tb} where deleted_at is not null`)).rows[0].n,0,tb);
  });

  await t.test('trashed rows (set by postgres here) are hidden from owner reads, writes and invoker functions; service_role still sees them',async()=>{
   await q('update public.app_suborganization_updates set deleted_at=now() where id=$1',[UPD_A]);
   await q('update public.app_suborganization_status_items set deleted_at=now() where id=$1',[id(1)]);
   await q('update public.app_suborganization_timeline set deleted_at=now() where id=$1',[id(11)]);
   assert.deepEqual(await seen(owner,'app_suborganization_updates'),[OLD]);
   assert.deepEqual(await seen(owner,'app_suborganization_status_items'),[id(2)]);
   assert.deepEqual(await seen(owner,'app_suborganization_timeline'),[id(12)]);
   // 고치기·지우기도 휴지통 행에는 닿지 않는다(0줄).
   assert.equal(await owner(async c=>(await c.query("update public.app_suborganization_updates set raw_text='합성' where id=$1",[UPD_A])).rowCount),0);
   assert.equal(await owner(async c=>(await c.query('delete from public.app_suborganization_timeline where id=$1',[id(11)])).rowCount),0);
   // INVOKER 읽기 함수 모양: 호출한 사람 권한이라 휴지통 행을 세지 않는다.
   assert.deepEqual(await owner(async c=>(await c.query('select public.app_mcp_org_status(null) j')).rows[0].j),{updates:1,status:1,timeline:1});
   assert.equal(await owner(async c=>(await c.query("select public.app_search_records('x',null,1,0,null) j")).rows[0].j),1);
   // 실제 INVOKER 지킴이(20261109100000 원문): 휴지통 기록을 가리키는 보고 표시는 없는 기록으로 거절, 살아 있는 기록은 받음.
   await assert.rejects(addMark(UPD_A),e=>e.code==='23514'&&/REPORT_MARKS_SCOPE/.test(e.message));
   assert.ok(await addMark(OLD));
   // 남의 작업공간 경계 그대로.
   assert.deepEqual(await seen(stranger,'app_suborganization_updates'),[UPD_B]);
   assert.deepEqual(await seen(stranger,'app_suborganization_status_items'),[id(3)]);
   assert.deepEqual(await seen(stranger,'app_suborganization_timeline'),[id(13)]);
   assert.equal(await stranger(async c=>(await c.query('update public.app_suborganization_updates set raw_text=$2 where id=$1',[OLD,'합성'])).rowCount),0);
   // anon은 여전히 못 읽음.
   for(const tb of TABLES)await assert.rejects(as('anon','',c=>c.query(`select id from public.${tb}`)),{code:'42501'},tb);
   // service_role은 RLS를 건너뛴다 → 서버 키로 읽는 Edge(drive-summary)가 deleted_at=is.null을 직접 보내는 까닭.
   assert.equal(await as('service_role','',async c=>(await c.query('select count(*)::int n from public.app_suborganization_updates where id=$1',[UPD_A])).rows[0].n),1);
   assert.equal(await as('service_role','',async c=>(await c.query('select count(*)::int n from public.app_suborganization_updates where id=$1 and deleted_at is null',[UPD_A])).rows[0].n),0);
  });

  await t.test('rollback (SQL Editor): blocked while trash rows exist; then schema, policies and record restored; re-apply works',async()=>{
   await assert.rejects(q(rollbackSQL),/ORG_RECORD_TRASH_COLS_ROLLBACK_BLOCKED/);
   assert.equal(await history(),1);
   for(const tb of TABLES)await q(`update public.${tb} set deleted_at=null where deleted_at is not null`);
   await q("delete from public.app_report_line_marks where workspace_id=$1",[WS_A]);
   await q(rollbackSQL);
   assert.equal(await history(),0);
   assert.deepEqual((await q(snapshot)).rows,before);
   assert.deepEqual(await allRows(),rowsBefore);
   const again=await run('apply','9964');assert.equal(again.ok,true,again.summary);
   assert.equal(await history(),1);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
