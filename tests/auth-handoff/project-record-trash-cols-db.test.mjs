// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real business or record text).
// TRASH-사업기록 ①(20261210300000_project_record_trash_cols, 이슈 #3636): 사업 기록 세 표에 deleted_at 칸 + restrictive 숨김 정책(Expand).
// - plan(확장 규칙)·사전 조건 멈춤(알려지지 않은 DEFINER 함수·보기·INVOKER가 아닌 읽기 함수·이미 있는 칸·anon 정책·넓은 PUBLIC 정책·anon/PUBLIC 표 권한)
// - TRASH4-fix: 진행상황 표는 운영처럼 PUBLIC 대상 허용 정책(주인 검사)으로 만든다 — 옛 사전 확인은 여기서 멈췄고, 고친 사전 확인은 통과하며 숨김 정책은 PUBLIC 대상이다·dry-run·apply·사후 확인(해시 같음)·두 번째 apply 거절.
// - 적용 직후 화면 변화 없음: 주인은 전과 같은 줄을 보고, 사업 기록 줄 넣기·고치기·지우기가 그대로 된다.
// - 휴지통 행(시험에서만 postgres가 표시)은 주인 읽기·INVOKER 함수(실제 사업 기록 지킴이 + 읽기 함수 모양)에서 빠지고, 주인이 직접 표시할 수 없다.
//   남의 작업공간 0, anon은 여전히 못 읽음, service_role은 정책을 건너뛴다(그래서 서버 키 Edge는 직접 거른다).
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
import {fixture,OWNER,STRANGER,WS_A,WS_B,PROJECT_A,PROJECT_B} from './basket4-fixture.mjs';
import {prerequisites} from './record-one-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261210300000',name='project_record_trash_cols',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const id=n=>`2b000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const TABLES=['app_business_records','app_project_progress_updates','app_project_workstreams'];

// 진행상황·진행 기록: 운영처럼 사업(공간) 소유자 허용 정책·표 단위 권한(운영에만 있는 정책을 같은 뜻으로 흉내). 이름·내용은 가짜.
const projectTables=`
  grant select on public.app_spaces to authenticated; alter table public.app_spaces enable row level security;
  create policy synthetic_owner on public.app_spaces for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create table public.app_project_workstreams(id uuid primary key, project_id uuid not null references public.app_spaces(id) on delete cascade,
    title text not null, phase text, sort_order int not null default 0);
  create table public.app_project_progress_updates(id uuid primary key, project_id uuid not null references public.app_spaces(id) on delete cascade,
    workstream_id uuid references public.app_project_workstreams(id) on delete set null, effective_on date not null default current_date, summary text not null);
  ${['app_project_workstreams','app_project_progress_updates'].map(t=>`
  alter table public.${t} enable row level security;
  revoke all on public.${t} from public, anon, authenticated, service_role;
  grant select, insert, update, delete on public.${t} to authenticated, service_role;`).join('')}
  -- 진행 기록: 20261023232000이 대상을 authenticated로 좁힌 운영 모양.
  create policy synthetic_space_owner_select on public.app_project_progress_updates for select to authenticated using (exists (select 1 from public.app_spaces s where s.id = project_id and private.app_is_workspace_owner(s.workspace_id)));
  create policy synthetic_space_owner_write on public.app_project_progress_updates for all to authenticated
    using (exists (select 1 from public.app_spaces s where s.id = project_id and private.app_is_workspace_owner(s.workspace_id)))
    with check (exists (select 1 from public.app_spaces s where s.id = project_id and private.app_is_workspace_owner(s.workspace_id)));
  -- 진행상황: 정책 정의가 저장소에 없고 운영에만 있는 표. 운영처럼 TO 절 없이(대상 PUBLIC) 공간 권한 함수(주인 검사)로 만든다(TRASH4-fix: 이 모양에서 옛 사전 확인이 멈췄다).
  create function private.app_can_view_space(p_space uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $f$
    select coalesce((select private.app_is_workspace_owner(s.workspace_id) from public.app_spaces s where s.id = p_space), false) $f$;
  create function private.app_can_edit_space(p_space uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $f$
    select coalesce((select private.app_is_workspace_owner(s.workspace_id) from public.app_spaces s where s.id = p_space), false) $f$;
  revoke all on function private.app_can_view_space(uuid), private.app_can_edit_space(uuid) from public, anon;
  grant execute on function private.app_can_view_space(uuid), private.app_can_edit_space(uuid) to authenticated;
  create policy synthetic_ws_select on public.app_project_workstreams for select using (private.app_can_view_space(project_id));
  create policy synthetic_ws_insert on public.app_project_workstreams for insert with check (private.app_can_edit_space(project_id));
  create policy synthetic_ws_update on public.app_project_workstreams for update using (private.app_can_edit_space(project_id)) with check (private.app_can_edit_space(project_id));
  create policy synthetic_ws_delete on public.app_project_workstreams for delete using (private.app_can_edit_space(project_id));
  insert into public.app_project_workstreams(id, project_id, title) values ('${id(1)}', '${PROJECT_A}', '합성 진행상황'), ('${id(2)}', '${PROJECT_A}', '합성 진행상황 둘'), ('${id(3)}', '${PROJECT_B}', '남의 진행상황');
  insert into public.app_project_progress_updates(id, project_id, summary) values ('${id(11)}', '${PROJECT_A}', '합성 진행 기록'), ('${id(12)}', '${PROJECT_A}', '합성 진행 기록 둘'), ('${id(13)}', '${PROJECT_B}', '남의 진행 기록');`;

// 세 표를 읽는 운영 함수 중 이 시험 틀에 원문이 없는 것은 같은 서명·같은 권한 모양으로만 둔다(본문은 세 표를 세기만 함).
// 사업 기록 지킴이(private.app_business_records_guard)·보고 표시 지킴이는 진짜 migration(20261109100000·20261109110000)으로 만든다.
const readerShapes=`
  create function public.app_mcp_business_reports(p_from date default null, p_to date default null, p_project text default null) returns jsonb language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_business_records)) $f$;
  create function public.app_mcp_project_status(p_project text default null) returns jsonb language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.jsonb_build_object('workstreams', (select count(*) from public.app_project_workstreams), 'progress', (select count(*) from public.app_project_progress_updates)) $f$;
  create function public.app_mcp_write(p_tool text, p_args jsonb) returns jsonb language sql security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_business_records)) $f$;
  create function public.app_mcp_write_undo(p_log_id uuid) returns jsonb language sql security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_business_records)) $f$;
  create function public.app_search_records(p_query text, p_kinds text[], p_per_kind integer, p_offset integer, p_kind text) returns jsonb
    language sql stable security invoker set search_path = '' as $f$
    select pg_catalog.to_jsonb((select count(*) from public.app_project_progress_updates)) $f$;
  create function private.app_record_overlap_guard() returns trigger language plpgsql security invoker set search_path = '' as $f$
    begin perform 1 from public.app_project_progress_updates limit 1; return new; end $f$;
  -- 내용을 내보내지 않는 DEFINER 둘(참조 검사·사업 삭제 때 연결 비우기)은 사전 확인이 허용한다.
  create function private.app_workstream_in_context(p_workstream uuid, p_project uuid, p_workspace uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $f$
    select p_workstream is null or exists (select 1 from public.app_project_workstreams w where w.id = p_workstream and w.project_id = p_project) $f$;
  create function private.app_unlink_retained_project_records() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $f$
    begin perform 1 from public.app_project_workstreams w where w.project_id = old.id; return old; end $f$;
  revoke all on function public.app_mcp_business_reports(date,date,text), public.app_mcp_project_status(text), public.app_mcp_write(text,jsonb), public.app_mcp_write_undo(uuid),
    public.app_search_records(text,text[],integer,integer,text) from public, anon, service_role;
  grant execute on function public.app_mcp_business_reports(date,date,text), public.app_mcp_project_status(text), public.app_mcp_write(text,jsonb), public.app_mcp_write_undo(uuid),
    public.app_search_records(text,text[],integer,integer,text) to authenticated;
  revoke all on function private.app_record_overlap_guard(), private.app_workstream_in_context(uuid,uuid,uuid), private.app_unlink_retained_project_records() from public, anon, authenticated, service_role;`;

test('project record trash columns: plan, guards, dry-run, apply, hidden rows, owner boundary, invoker readers, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'project-record-trash-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(projectTables);
  await pool.query(await read('supabase/migrations/20261109100000_record_one_org.sql'));
  await pool.query(await read('supabase/migrations/20261109110000_record_one_biz.sql'));
  await pool.query(readerShapes);
  await pool.query('grant select on public.app_business_records to service_role');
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
  const addRecord=(sub,ws,space,body='합성 사업 기록')=>as('authenticated',sub,async c=>(await c.query(
   "insert into public.app_business_records(workspace_id,space_id,day,body,source_kind) values ($1,$2,'2026-12-10',$3,'user') returning id",[ws,space,body])).rows[0].id);
  const REC_A=await addRecord(OWNER,WS_A,PROJECT_A),REC_A2=await addRecord(OWNER,WS_A,PROJECT_A,'합성 사업 기록 둘'),REC_B=await addRecord(STRANGER,WS_B,PROJECT_B,'남의 사업 기록');
  const allRows=async()=>{const out={};for(const tb of TABLES)out[tb]=(await q(`select * from public.${tb} order by id`)).rows.map(r=>{const{deleted_at,...rest}=r;return JSON.stringify(rest);});return out;};
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck)),rowsBefore=await allRows();
  const ownerBefore={};for(const tb of TABLES)ownerBefore[tb]=await seen(owner,tb);

  await t.test('approval plan: expanded rules, full flow, 3 restrictive policies, no definer, grants or triggers',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review,{definer:[],policies:3,restrictive:3,grants:0,triggers:0,revokes:0});
   assert.deepEqual([...plan.targets].sort(),[...TABLES].sort());
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });

  await t.test('precheck: every yes/no item is yes; hashes recorded',()=>{
   for(const [item,value] of Object.entries(beforeCheck))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   for(const k of ['known readers definition hash','other policies hash','table grants hash','other columns hash'])assert.match(beforeCheck[k],/^[0-9a-f]{32}$/,k);
  });

  await t.test('guard stops: unknown definer reader, a reader turned definer, a view, an existing column, a missing reader, an anon policy, wide PUBLIC policies or grants',async()=>{
   for(const change of [
    `create function public.synthetic_leak() returns bigint language sql security definer set search_path = '' as $f$ select count(*) from public.app_business_records $f$`,
    `create or replace function public.app_mcp_project_status(p_project text default null) returns jsonb language sql stable security definer set search_path = '' as $f$ select pg_catalog.to_jsonb((select count(*) from public.app_project_workstreams)) $f$`,
    `create view public.synthetic_progress_view as select id from public.app_project_progress_updates`,
    `alter table public.app_project_workstreams add column deleted_at timestamptz`,
    `drop function public.app_mcp_write_undo(uuid)`,
    `create policy synthetic_anon on public.app_project_progress_updates for select to anon using (true)`,
    // TRASH4-fix: PUBLIC 대상 정책은 진행상황 표에서만, 주인 검사·표 권한 없음일 때만 받는다.
    `create policy synthetic_public_biz on public.app_business_records for select using (private.app_is_workspace_owner(workspace_id))`,
    `create policy synthetic_public_progress on public.app_project_progress_updates for select using (private.app_can_view_space(project_id))`,
    `create policy synthetic_public_true on public.app_project_workstreams for select using (true)`,
    `create policy synthetic_public_nocheck on public.app_project_workstreams for select using (project_id is not null)`,
    `grant select on public.app_project_workstreams to anon`,
    `grant select on public.app_project_workstreams to public`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/PROJECT_RECORD_TRASH_COLS_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
  });

  await t.test('dry-run changes nothing; apply passes postcheck with equal hashes; second apply refused; rows untouched',async()=>{
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.equal(await history(),0);assert.deepEqual((await q(snapshot)).rows,before);
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(post))assert.equal(value,/hash$/.test(item)?beforeCheck[item]:'예',item);
   assert.equal((await run('apply','9973')).ok,false);
   assert.deepEqual(await allRows(),rowsBefore);
   for(const tb of TABLES)assert.equal((await q(`select count(*)::int n from public.${tb} where deleted_at is not null`)).rows[0].n,0,tb);
  });

  await t.test('no visible change right after apply: owner and stranger see the same rows; app writes still work',async()=>{
   for(const tb of TABLES)assert.deepEqual(await seen(owner,tb),ownerBefore[tb],tb);
   assert.deepEqual(await seen(stranger,'app_business_records'),[REC_B]);
   const added=await addRecord(OWNER,WS_A,PROJECT_A,'합성 새 기록');
   await owner(c=>c.query("update public.app_business_records set body='합성 고친 기록' where id=$1",[added]));
   await owner(c=>c.query('delete from public.app_business_records where id=$1',[added]));
   await owner(c=>c.query("insert into public.app_project_progress_updates(id,project_id,summary) values ($1,$2,'합성') ",[id(14),PROJECT_A]));
   await owner(c=>c.query('delete from public.app_project_progress_updates where id=$1',[id(14)]));
  });

  await t.test('owner cannot mark rows as trash directly (with check / no column grant)',async()=>{
   await assert.rejects(owner(c=>c.query('update public.app_business_records set deleted_at=now() where id=$1',[REC_A])),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_project_progress_updates set deleted_at=now() where id=$1',[id(11)])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("insert into public.app_project_workstreams(id,project_id,title,deleted_at) values ($1,$2,'합성',now())",[id(4),PROJECT_A])),{code:'42501'});
   for(const tb of TABLES)assert.equal((await q(`select count(*)::int n from public.${tb} where deleted_at is not null`)).rows[0].n,0,tb);
  });

  await t.test('trashed rows (set by postgres here) are hidden from owner reads, writes and invoker functions; stranger 0; service_role still sees them',async()=>{
   await q('update public.app_business_records set deleted_at=now() where id=$1',[REC_A]);
   await q('update public.app_project_progress_updates set deleted_at=now() where id=$1',[id(11)]);
   await q('update public.app_project_workstreams set deleted_at=now() where id=$1',[id(1)]);
   assert.deepEqual(await seen(owner,'app_business_records'),[REC_A2]);
   assert.deepEqual(await seen(owner,'app_project_progress_updates'),[id(12)]);
   assert.deepEqual(await seen(owner,'app_project_workstreams'),[id(2)]);
   assert.equal(await owner(async c=>(await c.query("update public.app_business_records set body='합성' where id=$1",[REC_A])).rowCount),0);
   assert.equal(await owner(async c=>(await c.query('delete from public.app_project_workstreams where id=$1',[id(1)])).rowCount),0);
   assert.equal(await owner(async c=>(await c.query('select public.app_mcp_business_reports() j')).rows[0].j),1);
   assert.deepEqual(await owner(async c=>(await c.query('select public.app_mcp_project_status() j')).rows[0].j),{workstreams:1,progress:1});
   assert.equal(await owner(async c=>(await c.query("select public.app_search_records('x',null,1,0,null) j")).rows[0].j),1);
   // 남의 작업공간: 남은 내 휴지통 행을 못 보고, 내 줄도 0.
   assert.deepEqual(await seen(stranger,'app_business_records'),[REC_B]);
   assert.deepEqual(await seen(stranger,'app_project_progress_updates'),[id(13)]);
   assert.deepEqual(await seen(stranger,'app_project_workstreams'),[id(3)]);
   assert.equal(await stranger(async c=>(await c.query('select count(*)::int n from public.app_business_records where workspace_id=$1',[WS_A])).rows[0].n),0);
   for(const tb of TABLES)await assert.rejects(as('anon','',c=>c.query(`select id from public.${tb}`)),{code:'42501'},tb);
   // 진행상황 표의 PUBLIC 허용 정책을 타는 역할(시험용 역할, anon과 달리 표 권한을 줌)에도 숨김 정책이 걸린다: PUBLIC 대상 restrictive.
   await q("do $$ begin if not exists (select 1 from pg_roles where rolname='synthetic_other') then create role synthetic_other nologin; end if; end $$");
   await q('grant usage on schema public, private to synthetic_other; grant select on public.app_project_workstreams, public.app_spaces to synthetic_other; grant execute on function private.app_can_view_space(uuid), private.app_is_workspace_owner(uuid) to synthetic_other');
   assert.deepEqual(await seen(fn=>as('synthetic_other',OWNER,fn),'app_project_workstreams'),[id(2)]);
   await q('revoke select on public.app_project_workstreams, public.app_spaces from synthetic_other; revoke usage on schema public, private from synthetic_other; revoke execute on function private.app_can_view_space(uuid), private.app_is_workspace_owner(uuid) from synthetic_other');
   // service_role은 RLS를 건너뛴다 → 서버 키로 읽는 Edge(drive-summary)가 deleted_at=is.null을 직접 보내는 까닭.
   assert.equal(await as('service_role','',async c=>(await c.query('select count(*)::int n from public.app_project_progress_updates where id=$1',[id(11)])).rows[0].n),1);
   assert.equal(await as('service_role','',async c=>(await c.query('select count(*)::int n from public.app_project_progress_updates where id=$1 and deleted_at is null',[id(11)])).rows[0].n),0);
  });

  await t.test('rollback (SQL Editor): blocked while trash rows exist; then schema, policies and record restored; re-apply works',async()=>{
   await assert.rejects(q(rollbackSQL),/PROJECT_RECORD_TRASH_COLS_ROLLBACK_BLOCKED/);
   assert.equal(await history(),1);
   for(const tb of TABLES)await q(`update public.${tb} set deleted_at=null where deleted_at is not null`);
   await q(rollbackSQL);
   assert.equal(await history(),0);
   assert.deepEqual((await q(snapshot)).rows,before);
   const again=await run('apply','9974');assert.equal(again.ok,true,again.summary);
   assert.equal(await history(),1);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
