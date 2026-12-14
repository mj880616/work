// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (가상공사·가상지부).
// BARGAIN ① DB(20261214100000_bargaining_cases): 교섭 건·위임장·인준투표 차수·교섭 건 파일 표 + 운영자 기능 키 bargaining — through the approved DB workflow runner.
// 지킬 것: 네 표 모두 주인 + bargaining 켠 작업공간만 읽고 씀(꺼지면 읽기·쓰기 모두 거절, 자료는 남음), 남의 작업공간 0·anon·service_role 없음,
// 조직·하위 폴더·자료실 자료는 같은 작업공간 것만, 하위 표는 겹 열쇠로 같은 작업공간 교섭 건만, 연결 열쇠는 고칠 수 없음,
// 위임장 종류마다 여러 장·인준투표 차수 여러 개(차수 겹침 금지·숫자 모양), 교섭 건 지우면 하위 줄도, 함수·트리거·확장 없음, 허용 행 없음,
// 되돌리기는 줄이 있으면 멈추고, 비면 snapshot 그대로.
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
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261214100000',name='bargaining_cases',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const DOC_A='24000000-0000-4000-8000-0000000000a1',DOC_B='24000000-0000-4000-8000-0000000000b1';
const FOLDER_A='26000000-0000-4000-8000-0000000000a1',FOLDER_B='26000000-0000-4000-8000-0000000000b1';
const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;`;
// 연결 대상 표(자료실 자료·폴더)는 이 시험이 읽는 칸만 둔 합성 모양: 작업공간 칸 + 주인 RLS.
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
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  insert into public.app_documents(id,workspace_id) values ('${DOC_A}','${WS_A}'),('${DOC_B}','${WS_B}');
  insert into public.app_library_folders(id,workspace_id) values ('${FOLDER_A}','${WS_A}'),('${FOLDER_B}','${WS_B}');`;
// 앞 단계 photo_people(20261212040000)가 남기는 운영자 표 모양: 키 검사에 photo_people까지, 기록 1행.
const photoPeopleState=`
  alter table public.app_operator_features drop constraint app_operator_features_feature_check;
  alter table public.app_operator_features add constraint app_operator_features_feature_check
   check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people'));
  insert into supabase_migrations.schema_migrations(version,name) values ('20261212040000','photo_people');`;
const TABLES=['app_bargaining_cases','app_bargaining_mandates','app_bargaining_ratifications','app_bargaining_case_files'];

test('bargaining cases db: plan, dry-run, apply, owner + feature, same workspace links, shape, cascade, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'bargaining-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(blogPrerequisites);
  await pool.query(linkTargets);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const addCase=(who,ws,org,f={})=>who(c=>c.query(`insert into public.app_bargaining_cases(workspace_id,organization_id,folder_id,year,kind,title,counterpart,status,valid_from,valid_to,demand_summary)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [ws,org,f.folder??null,f.year??2026,f.kind??'wage',f.title??'2026 임금교섭',f.counterpart??'가상공사',f.status??'preparing',f.from??null,f.to??null,f.summary??null])).then(r=>r.rows[0].id);
  const mandate=(who,ws,cs,f={})=>who(c=>c.query(`insert into public.app_bargaining_mandates(workspace_id,case_id,kind,serial,issued_on,recipient,scope,scope_note)
    values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,[ws,cs,f.kind??'negotiate',f.serial??'2026-03',f.on??'2026-03-02',f.recipient??'가상연맹',f.scope??'wage_collective',f.note??null])).then(r=>r.rows[0].id);
  const round=(who,ws,cs,f={})=>who(c=>c.query(`insert into public.app_bargaining_ratifications(workspace_id,case_id,round,eligible,voted,yes,method,vote_from,vote_to,result)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,[ws,cs,f.round??1,f.eligible??120,f.voted??100,f.yes??70,f.method??'electronic',f.from??'2026-09-20',f.to??'2026-09-22',f.result??'passed'])).then(r=>r.rows[0].id);
  const file=(who,ws,cs,doc,kind='agreement')=>who(c=>c.query('insert into public.app_bargaining_case_files(workspace_id,case_id,document_id,file_kind) values ($1,$2,$3,$4) returning id',[ws,cs,doc,kind])).then(r=>r.rows[0].id);
  const count=(who,table)=>who(c=>c.query(`select count(*)::int n from public.${table}`)).then(r=>r.rows[0].n);
  const allow=ws=>pool.query(`insert into public.app_operator_features(workspace_id,feature) values ('${ws}','bargaining')`);
  const disallow=ws=>pool.query(`delete from public.app_operator_features where workspace_id='${ws}' and feature='bargaining'`);
  // 앞 단계 기록이 없으면 바꾸지 않고 멈춘다.
  {const c=await pool.connect();try{await assert.rejects(c.query(migration),/BARGAINING_CASES_PREREQUISITE_CHANGED/);await c.query('rollback');}finally{c.release();}}
  await pool.query(photoPeopleState);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  await t.test('approval plan: expanded rules, full flow, no definer function, no function/trigger/extension',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.equal(plan.review.policies,8);assert.equal(plan.review.restrictive,4);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.doesNotMatch(migration.replace(/--[^\n]*/g,''),/create\s+extension|security\s+definer|create\s+(or\s+replace\s+)?function|create\s+trigger|insert\s+into\s+public\.app_operator_features|rtw_|app_collab_/i);
   assert.match(summary,/^무엇이 바뀌나:/m);assert.match(summary,/^잘못되면:/m);assert.match(summary,/^되돌리는 법:/m);
  });
  await t.test('precheck: all yes before apply',()=>{for(const r of beforeCheck)assert.equal(r.value,'예',r.item);});
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused; no allow row yet',async()=>{
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.value,'예',r.item);
   assert.equal((await run('apply','9973')).ok,false);
   assert.equal((await pool.query("select count(*)::int n from public.app_operator_features where feature='bargaining'")).rows[0].n,0);
  });
  await t.test('without bargaining the server refuses writes',async()=>{
   await assert.rejects(addCase(owner,WS_A,ORG_A),{code:'42501'});
  });
  let c1,c2;
  await t.test('with bargaining the owner adds cases, many mandates per kind, ratification rounds and files',async()=>{
   await allow(WS_A);
   c1=await addCase(owner,WS_A,ORG_A,{folder:FOLDER_A,summary:'가'.repeat(1000)});
   c2=await addCase(owner,WS_A,ORG_A,{kind:'collective',title:'2026 단체교섭',status:'concluded',from:'2026-01-01',to:'2027-12-31'});
   await addCase(owner,WS_A,ORG_A); // 같은 조직·해·구분 여러 건 허용
   await mandate(owner,WS_A,c1);await mandate(owner,WS_A,c1,{kind:'conclude',serial:'2026-09'});await mandate(owner,WS_A,c1,{kind:'conclude',serial:'2026-10',scope:'other',note:'가상 범위'});
   await round(owner,WS_A,c1,{round:1,yes:40,result:'failed'});await round(owner,WS_A,c1,{round:2,from:'2026-10-01',to:'2026-10-01'});
   await file(owner,WS_A,c1,DOC_A,'agreement');await file(owner,WS_A,c2,DOC_A,'demand');
   assert.equal(await count(owner,'app_bargaining_cases'),3);
   assert.equal(await count(owner,'app_bargaining_mandates'),3);
   assert.equal(await count(owner,'app_bargaining_ratifications'),2);
   assert.equal(await count(owner,'app_bargaining_case_files'),2);
   await assert.rejects(round(owner,WS_A,c1,{round:2}),{code:'23505'});
   await assert.rejects(file(owner,WS_A,c1,DOC_A,'demand'),{code:'23505'});
  });
  await t.test('shape checks',async()=>{
   for(const f of [{year:1999},{year:2101},{kind:'other'},{status:'done'},{title:''},{title:'  '},{title:'가'.repeat(61)},{title:'가\n나'},{counterpart:'가'.repeat(81)},
     {from:'2026-12-31',to:'2026-01-01'},{summary:'가'.repeat(1001)}])
    await assert.rejects(addCase(owner,WS_A,ORG_A,f),{code:'23514'},JSON.stringify(f).slice(0,40));
   for(const f of [{kind:'both'},{scope:'all'},{serial:'1'.repeat(41)},{recipient:'가'.repeat(81)},{note:'가'.repeat(101)}])
    await assert.rejects(mandate(owner,WS_A,c1,f),{code:'23514'},JSON.stringify(f).slice(0,40));
   for(const f of [{round:0},{round:21},{voted:121},{yes:101},{eligible:-1},{method:'mail'},{result:'maybe'},{from:'2026-09-23',to:'2026-09-22'}])
    await assert.rejects(round(owner,WS_A,c1,{round:5,...f}),{code:'23514'},JSON.stringify(f));
   await assert.rejects(file(owner,WS_A,c2,DOC_A,'other'),{code:'23514'});
   // 날짜 사이 앞뒤는 DB가 막지 않는다(화면 경고만)
   await owner(c=>c.query("update public.app_bargaining_cases set signed_on='2026-01-01', demand_sent_on='2026-12-01' where id=$1",[c1]));
  });
  await t.test('links must stay in the same workspace; link keys cannot change',async()=>{
   await assert.rejects(addCase(owner,WS_A,ORG_B),{code:'42501'});
   await assert.rejects(addCase(owner,WS_A,ORG_A,{folder:FOLDER_B}),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_bargaining_cases set folder_id=$1 where id=$2',[FOLDER_B,c1])),{code:'42501'});
   await assert.rejects(file(owner,WS_A,c2,DOC_B),{code:'42501'});
   for(const sql of ['update public.app_bargaining_cases set organization_id=organization_id','update public.app_bargaining_cases set workspace_id=workspace_id',
     'update public.app_bargaining_mandates set case_id=case_id','update public.app_bargaining_ratifications set case_id=case_id','update public.app_bargaining_case_files set document_id=document_id',
     'update public.app_bargaining_case_files set case_id=case_id','update public.app_bargaining_cases set created_at=now()'])
    await assert.rejects(owner(c=>c.query(sql)),{code:'42501'},sql);
   // 하위 폴더 비우기·바꾸기(같은 작업공간)와 휴지통 시각은 고칠 수 있다
   await owner(c=>c.query('update public.app_bargaining_cases set folder_id=null, deleted_at=now() where id=$1',[c2]));
   await owner(c=>c.query('update public.app_bargaining_cases set deleted_at=null where id=$1',[c2]));
  });
  await t.test('stranger sees 0 and cannot write into or point at the owner workspace; anon and service_role have nothing',async()=>{
   await allow(WS_B);
   for(const table of TABLES){
    assert.equal(await count(stranger,table),0,table);
    assert.equal((await stranger(c=>c.query(`delete from public.${table}`))).rowCount,0,table);
    await assert.rejects(as('anon','',c=>c.query(`select 1 from public.${table}`)),{code:'42501'});
    await assert.rejects(as('service_role','',c=>c.query(`select 1 from public.${table}`)),{code:'42501'});
   }
   assert.equal((await stranger(c=>c.query("update public.app_bargaining_cases set title='가상'"))).rowCount,0);
   await assert.rejects(addCase(stranger,WS_A,ORG_A),{code:'42501'});
   await assert.rejects(mandate(stranger,WS_A,c1),{code:'42501'});
   await assert.rejects(mandate(stranger,WS_B,c1),{code:'23503'}); // 겹 열쇠: 남의 교섭 건은 가리킬 수 없음
   await assert.rejects(round(stranger,WS_B,c1,{round:9}),{code:'23503'});
   await assert.rejects(file(stranger,WS_B,c1,DOC_B),{code:'23503'});
   await assert.rejects(addCase(owner,WS_B,ORG_B),{code:'42501'});
   await disallow(WS_B);
  });
  await t.test('feature off: owner reads nothing and cannot write; rows are kept and come back when on',async()=>{
   await disallow(WS_A);
   for(const table of TABLES)assert.equal(await count(owner,table),0,table);
   assert.equal((await owner(c=>c.query('delete from public.app_bargaining_cases'))).rowCount,0);
   await assert.rejects(addCase(owner,WS_A,ORG_A),{code:'42501'});
   assert.equal((await pool.query('select count(*)::int n from public.app_bargaining_cases')).rows[0].n,3);
   await allow(WS_A);
   assert.equal(await count(owner,'app_bargaining_cases'),3);
  });
  await t.test('deleting a case deletes its mandates, rounds and file links (library document stays)',async()=>{
   assert.equal((await owner(c=>c.query('delete from public.app_bargaining_cases where id=$1',[c1]))).rowCount,1);
   for(const table of ['app_bargaining_mandates','app_bargaining_ratifications'])assert.equal(await count(owner,table),0,table);
   assert.equal(await count(owner,'app_bargaining_case_files'),1);
   assert.equal((await pool.query(`select count(*)::int n from public.app_documents where id='${DOC_A}'`)).rows[0].n,1);
   const fks=(await pool.query(`select conrelid::regclass::text t, confrelid::regclass::text r, confdeltype d from pg_constraint
     where contype='f' and conrelid = any(array['public.app_bargaining_cases','public.app_bargaining_mandates','public.app_bargaining_ratifications','public.app_bargaining_case_files']::regclass[])`)).rows;
   for(const f of fks)assert.equal(f.d,f.r==='app_library_folders'?'n':'c',f.t+'→'+f.r);
  });
  await t.test('rollback stops while rows exist, then returns to the snapshot',async()=>{
   {const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),/BARGAINING_CASES_ROLLBACK_BLOCKED/);await c.query('rollback');}finally{c.release();}}
   await pool.query('delete from public.app_bargaining_cases');
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
