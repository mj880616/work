// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (가상공사).
// BARGAIN ② DB(20261214110000_bargaining_feature_on, 요청 #4399): 운영자 기능 키 bargaining을 통화(calls) 작업공간 하나에만 켠다.
// - 승인형 DB workflow 규칙을 통과하고(dry-run은 아무것도 안 바꿈), apply 뒤 사후 확인이 모두 예.
// - 앞 단계(bargaining_cases)가 없거나, 이미 켜져 있거나, calls가 하나가 아니면 멈춘다.
// - 허용 행은 calls 작업공간에만. 그 주인만 교섭 건을 쓰고, 다른 작업공간은 여전히 서버가 거절한다.
// - 권한을 넓히지 않는다: 운영자 표는 API 역할이 못 읽고 못 쓴다.
// - 되돌리기는 허용 행·기록만 지우고 키 검사·교섭 건 기록·다른 허용 행은 그대로 둔다.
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
import {blogPrerequisites} from './blog-tables-fixture.mjs';
import {prepareMigration,toDryRun,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261214110000',name='bargaining_feature_on',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;
// 교섭 건 표가 연결하는 표(자료실 자료·폴더)의 합성 모양: 작업공간 칸 + 주인 RLS.
const linkTargets=`
  create table public.app_documents(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id), title text);
  create table public.app_library_folders(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id), name text);
  alter table public.app_documents enable row level security;
  alter table public.app_library_folders enable row level security;
  revoke all on public.app_documents, public.app_library_folders from public, anon, authenticated, service_role;
  grant select, delete on public.app_documents, public.app_library_folders to authenticated;
  create policy docs_owner_all on public.app_documents for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy folders_owner_all on public.app_library_folders for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`;
// 앞앞 단계 photo_people(20261212040000)가 남기는 운영자 표 모양.
const photoPeopleState=`
  alter table public.app_operator_features drop constraint app_operator_features_feature_check;
  alter table public.app_operator_features add constraint app_operator_features_feature_check
   check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people'));
  insert into supabase_migrations.schema_migrations(version,name) values ('20261212040000','photo_people');`;

test('bargaining feature on: guard, pair files, one allow row on the calls workspace, no new privileges, rollback restores',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'bargaining-on-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(blogPrerequisites);
  await pool.query(linkTargets);
  await pool.query(photoPeopleState);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn),server=fn=>as('service_role','',fn),anon=fn=>as('anon','',fn);
  const one=async(fn,sql,args)=>(await fn(c=>c.query(sql,args))).rows[0];
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const allYes=async sql=>{for(const r of await readOnly(sql))assert.equal(r.ok,'예',r.item);};
  const feats=async()=>(await pool.query('select feature,workspace_id::text w from public.app_operator_features order by feature,workspace_id')).rows;
  const guardFails=async(pattern,sql=migration)=>{const c=await pool.connect();try{await assert.rejects(c.query(sql),pattern);await c.query('rollback');}finally{c.release();}};
  const addCase=(who,ws,org)=>who(c=>c.query(`insert into public.app_bargaining_cases(workspace_id,organization_id,year,kind,title,counterpart,status)
    values ($1,$2,2026,'wage','2026 임금교섭','가상공사','preparing') returning id`,[ws,org])).then(r=>r.rows[0].id);

  await t.test('guard: stops without changes before the bargaining_cases step (20261214100000) is recorded',async()=>{
   await guardFails(/BARGAINING_ON_PREREQUISITE_CHANGED/);
   await pool.query(await read('supabase/migrations/20261214100000_bargaining_cases.sql'));
   assert.equal((await pool.query("select count(*)::int n from public.app_operator_features where feature='bargaining'")).rows[0].n,0);
  });
  const before=(await pool.query(snapshot)).rows;
  const featsBefore=await feats();

  await t.test('files: rules pass, summary 3 lines, no grants/policies/functions/constraint change, no fixed id or names, snapshot reads catalogs only',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const sql of [precheck,postcheck,snapshot,rollbackSQL,migration])assert.doesNotMatch(sql.replace(/--.*$/gm,''),/information_schema/i);
   for(const mode of ['apply','dry-run']){
    const plan=prepareMigration({mode,version,runId:'1',root});
    assert.equal(plan.flow,'full');
    assert.deepEqual([...plan.createdTables],[]);
   }
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bgrant\b|\brevoke\b|create (or replace )?(function|policy|trigger|table)|disable row level security|security definer|alter table|drop constraint|rtw_/i);
   assert.match(code,/select f\.workspace_id, 'bargaining' from public\.app_operator_features f where f\.feature = 'calls'/,'allow row found inside SQL from the calls workspace');
   assert.doesNotMatch(rollbackSQL.replace(/--.*$/gm,''),/alter table|drop table|app_bargaining_/i,'rollback keeps key check and case tables');
   for(const text of [migration,precheck,postcheck,snapshot,rollbackSQL,summary]){
    assert.doesNotMatch(text,/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,'no fixed id');
    assert.doesNotMatch(text,/@/,'no mail');
   }
   assert.doesNotMatch(snapshot,/from public\./i,'snapshot reads no app table');
  });

  await t.test('precheck as the read-only role; guards on a second calls workspace and on already on; dry-run changes nothing; apply passes postcheck; second apply refused',async()=>{
   const v=values(await readOnly(precheck));
   for(const [item,value] of Object.entries(v))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   assert.equal(v['bargaining rows'],'0');
   await allYes(postcheck);
   const body=migration.replace(/^begin;/,'').replace(/commit;\s*$/,'');
   {const c=await pool.connect();try{await c.query('begin');await c.query("insert into public.app_operator_features(workspace_id,feature) values($1,'calls')",[WS_B]);
     await assert.rejects(c.query(body),/BARGAINING_ON_SEED_WORKSPACE_NOT_SINGLE/);}finally{await c.query('rollback');c.release();}}
   {const c=await pool.connect();try{await c.query('begin');await c.query("insert into public.app_operator_features(workspace_id,feature) values($1,'bargaining')",[WS_B]);
     await assert.rejects(c.query(body),/BARGAINING_ON_ALREADY_ON/);}finally{await c.query('rollback');c.release();}}
   await assert.rejects(addCase(owner,WS_A,ORG_A),{code:'42501'},'off before apply');
   const dry=await run('dry-run','9961');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.deepEqual(await feats(),featsBefore);
   const apply=await run('apply','9962');assert.equal(apply.ok,true,apply.summary);
   await allYes(postcheck);
   assert.deepEqual((await pool.query("select workspace_id::text w from public.app_operator_features where feature='bargaining'")).rows,[{w:WS_A}]);
   assert.equal((await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n,1);
   await guardFails(/BARGAINING_ON_PREREQUISITE_CHANGED/);
   assert.equal((await run('apply','9963')).ok,false);
  });

  let caseId;
  await t.test('only the operator owner sees the key and writes cases; others still refused; no API role reads or writes the operator table',async()=>{
   assert.ok((await one(owner,'select public.app_my_features() f')).f.includes('bargaining'));
   assert.ok(!(await one(stranger,'select public.app_my_features() f')).f.includes('bargaining'));
   assert.equal((await one(server,"select public.app_operator_feature_workspace('bargaining')::text w")).w,WS_A);
   caseId=await addCase(owner,WS_A,ORG_A);
   assert.ok(caseId);
   await assert.rejects(addCase(stranger,WS_B,ORG_B),{code:'42501'});
   await assert.rejects(addCase(stranger,WS_A,ORG_A),{code:'42501'});
   assert.equal((await one(stranger,'select count(*)::int n from public.app_bargaining_cases')).n,0);
   await assert.rejects(stranger(c=>c.query("insert into public.app_operator_features(workspace_id,feature) values($1,'bargaining')",[WS_B])),{code:'42501'});
   for(const fn of [owner,stranger,server,anon])await assert.rejects(fn(c=>c.query('select feature from public.app_operator_features')),{code:'42501'});
  });

  await t.test('rollback removes only the bargaining row and history; key check, case records and other allow rows stay',async()=>{
   await pool.query(rollbackSQL);
   await allYes(postcheck);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.deepEqual(await feats(),featsBefore);
   assert.equal((await pool.query('select count(*)::int n from public.app_bargaining_cases where id=$1',[caseId])).rows[0].n,1,'case record kept');
   assert.equal((await one(owner,'select count(*)::int n from public.app_bargaining_cases')).n,0,'owner cannot read while off');
   await guardFails(/BARGAINING_ON_ROLLBACK_BLOCKED/,rollbackSQL);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
