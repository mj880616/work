// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// RLS 확인을 질의마다 한 번만(20261219060000_rls_owner_once): 정책 식만 바꾸고 뜻은 그대로인지, 표 12개 × 사람 7 × 읽기·넣기·고치기·지우기를
// 적용 전·후·되돌린 뒤로 견준다. 승인형 DB workflow 실행기로 계획 → 시험 적용 → 적용 → 되돌리기까지 돌고, 확인 함수가 질의당 한 번만 도는지 센다.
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
import {prepareMigration} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261219060000',name='rls_owner_once',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const WS_C='21000000-0000-4000-8000-000000000003',WS_D='21000000-0000-4000-8000-000000000004';
const EDITOR='20000000-0000-4000-8000-000000000003',HALF='20000000-0000-4000-8000-000000000004',NOBODY='20000000-0000-4000-8000-000000000005';
// OWNER: A의 owner(calls·telegram 허용). STRANGER: B의 owner(기능 허용 없음). EDITOR: A의 editor. HALF: C(telegram만)·D(허용 없음)의 owner이자 A의 editor. NOBODY: 작업공간 없음.
const ACTORS=[['owner','authenticated',OWNER],['other owner without features','authenticated',STRANGER],['member who is not owner','authenticated',EDITOR],
 ['owner of two, one feature','authenticated',HALF],['signed in without workspace','authenticated',NOBODY],['authenticated without sub','authenticated',''],['anon','anon','']];
const OWN='private.app_is_workspace_owner(workspace_id)',TG="private.app_workspace_has_feature(workspace_id, 'telegram')";
const FEED="private.app_workspace_has_feature(workspace_id, case source when 'call' then 'calls' when 'telegram' then 'telegram' else null end)";
// [표, 주인 정책, 명령, 좁히는 정책 식, 운영의 authenticated 표·칸 권한]
const TABLES=[['app_tg_day_senders','tg_day_senders_owner_read','select',TG,'select'],['app_tg_senders','tg_senders_owner_read','select',TG,'select'],
 ['app_feed_items','feed_items_owner_all','all',FEED,'select, update(note)'],['app_feed_room_days','feed_room_days_owner_read','select',TG,'select'],
 ['app_feed_bodies','feed_bodies_owner_select','select',null,'select'],['app_news_items','news_items_owner_all','all',null,'select, update(note)'],
 ['app_cloud_items','cloud_items_owner_read','select',null,'select'],['app_photo_words','photo_words_owner_all','all',null,'select, delete, insert(workspace_id,source,note), update(note)'],
 ['app_photo_alikes','photo_alikes_owner_all','all',null,'select, delete, insert(workspace_id,source,note)'],['app_photo_looks','photo_looks_owner_all','all',null,'select, delete, insert(workspace_id,source,note)'],
 ['app_outside_posts','outside_posts_owner_select','select',null,'select'],['app_outside_sentences','outside_sentences_owner_select','select',null,'select']];
const SOURCES=['call','telegram','other',null],SPACES=[WS_A,WS_B,WS_C,WS_D,null];
// 기존 확인 함수 둘은 운영 원문 그대로(해시 확인을 통과해야 한다).
const helpers=`
create or replace function private.app_is_workspace_owner(p_workspace uuid) returns boolean language sql stable security definer set search_path to 'pg_catalog','public' as $function$
  select exists (
    select 1
    from public.app_workspace_members wm
    where wm.workspace_id = p_workspace
      and wm.user_id = (select auth.uid())
      and wm.role = 'owner'
  )
$function$;
create table public.app_operator_features(workspace_id uuid not null references public.app_workspaces(id), feature text not null, created_at timestamptz not null default now(), primary key(workspace_id,feature));
alter table public.app_operator_features enable row level security;
revoke all on public.app_operator_features from public, anon, authenticated, service_role;
create function private.app_workspace_has_feature(p_workspace uuid, p_feature text) returns boolean language sql stable security definer set search_path to '' as $function$
  select p_workspace is not null
     and p_feature is not null
     and private.app_is_workspace_owner(p_workspace)
     and exists (select 1 from public.app_operator_features f
                  where f.workspace_id = p_workspace and f.feature = p_feature)
$function$;
revoke all on function private.app_workspace_has_feature(uuid,text) from public, anon, authenticated, service_role;
grant execute on function private.app_workspace_has_feature(uuid,text) to authenticated;`;
// 시험 표는 workspace_id·source에 NULL도 넣어 경계를 본다(운영 칸은 NOT NULL).
const tableSQL=TABLES.map(([t,p,cmd,narrow])=>`
create table public.${t}(id bigint generated always as identity primary key, workspace_id uuid, source text, note text);
create index on public.${t}(workspace_id);
alter table public.${t} enable row level security;
create policy ${p} on public.${t} for ${cmd} to authenticated using (${OWN})${cmd==='all'?` with check (${OWN})`:''};
${narrow?`create policy op_feature_read on public.${t} as restrictive for select to authenticated using (${narrow});`:''}
insert into public.${t}(workspace_id,source,note) select w::uuid,s,'가상' from unnest(array[${SPACES.map(x=>x?`'${x}'`:'null').join(',')}]) w, unnest(array[${SOURCES.map(x=>x?`'${x}'`:'null').join(',')}]) s;`).join('\n');
const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}'), ('${EDITOR}'), ('${HALF}'), ('${NOBODY}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  insert into public.app_workspaces values ('${WS_C}'), ('${WS_D}');
  insert into public.app_workspace_members values ('${WS_A}','${EDITOR}','editor'),('${WS_C}','${HALF}','owner'),('${WS_D}','${HALF}','owner'),('${WS_A}','${HALF}','editor');
  ${helpers}
  insert into public.app_operator_features(workspace_id,feature) values ('${WS_A}','calls'),('${WS_A}','telegram'),('${WS_C}','telegram');
  ${tableSQL}`;

test('rls owner once db: plan, dry-run, apply, same answers for everyone, one check per query, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'rls-owner-once-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  const grants=async full=>{for(const [t,,,,acl] of TABLES)await pool.query(`revoke all on public.${t} from anon, authenticated; revoke all (workspace_id,source,note) on public.${t} from anon, authenticated; grant ${full?'all':acl} on public.${t} to ${full?'anon, authenticated':'authenticated'}`);};
  // 한 사람 × 한 표의 모든 결과. 늘 되돌린다.
  async function answers(c,table){
   const out={};const n=async(key,sql,args)=>{await c.query('savepoint s');try{const r=await c.query(sql,args);out[key]=r.command==='SELECT'||/returning/.test(sql)?r.rows.map(x=>Object.values(x).join('|')):r.rowCount;}catch(e){out[key]=e.code;}await c.query('rollback to savepoint s');};
   await n('read',`select id,workspace_id,source from public.${table} order by id`);
   await n('read nothing filter',`select count(*) from public.${table} where workspace_id is null`);
   for(const ws of SPACES)for(const s of SOURCES){
    await n(`insert ${ws} ${s}`,`insert into public.${table}(workspace_id,source,note) values ($1,$2,'새 줄')`,[ws,s]);
    await n(`insert returning ${ws} ${s}`,`insert into public.${table}(workspace_id,source,note) values ($1,$2,'새 줄') returning workspace_id,source`,[ws,s]);
   }
   await n('update note',`update public.${table} set note='고침' returning id`);
   await n('update note blind',`update public.${table} set note='고침'`);
   for(const ws of SPACES)await n(`move to ${ws}`,`update public.${table} set workspace_id=$1 where source='telegram'`,[ws]);
   await n('change source',`update public.${table} set source='other'`);
   await n('delete',`delete from public.${table} returning id`);
   await n('delete blind',`delete from public.${table}`);
   return out;
  }
  async function matrix(){
   const out={};
   for(const full of [false,true]){
    await grants(full);
    for(const [label,role,sub] of ACTORS){const c=await pool.connect();try{
     await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub]);await c.query('set local role '+role);
     for(const [table] of TABLES)out[`${full?'all grants':'app grants'} / ${label} / ${table}`]=await answers(c,table);
     await c.query('rollback');
    }finally{c.release();}}
   }
   await grants(false);
   return out;
  }
  // 가짜 6천 줄을 넣고 주인이 한 번 읽을 때 확인 함수가 몇 번 불렸나·걸린 시간·계획.
  async function cost(table='app_tg_day_senders'){const c=await pool.connect();try{
   await c.query('begin');await c.query("set local track_functions='all'");
   await c.query(`insert into public.${table}(workspace_id,source,note) select case when g%10=0 then '${WS_B}' else '${WS_A}' end::uuid,case when g%2=0 then 'telegram' else 'call' end,'가상'||g from generate_series(1,6000) g`);
   await c.query(`select set_config('request.jwt.claim.sub','${OWNER}',true)`);await c.query('set local role authenticated');
   const start=process.hrtime.bigint(),rows=(await c.query(`select count(*)::int n from public.${table}`)).rows[0].n,ms=Number(process.hrtime.bigint()-start)/1e6;
   const plan=(await c.query(`explain (analyze, timing off, format json) select * from public.${table}`)).rows[0]['QUERY PLAN'];
   await c.query('reset role');
   const calls=Object.fromEntries((await c.query("select funcname,calls::int from pg_stat_xact_user_functions where schemaname='private'")).rows.map(r=>[r.funcname,r.calls]));
   return {rows,ms,calls,plan};
  }finally{await c.query('rollback');c.release();}}
  const rowsNow=async()=>{const out={};for(const [x] of TABLES)out[x]=(await pool.query(`select * from public.${x} order by id`)).rows;return out;};
  await grants(false);
  const before=(await pool.query(snapshot)).rows,rowsBefore=await rowsNow();
  const answersBefore=await matrix(),costBefore=await cost();

  await t.test('plan: full flow, 16 policies replaced, no table in the backup list',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.flow,'full');assert.equal(plan.policyReplacements.length,16);assert.equal(plan.review.restrictive,4);assert.deepEqual(plan.targets,[]);
   assert.deepEqual(plan.review.definer.sort(),['private.app_my_feature_workspaces','private.app_my_owner_workspaces']);
  });
  await t.test('before: the matrix means something (owner sees own rows, others do not)',()=>{
   const at=(who,table,full='all grants')=>answersBefore[`${full} / ${who} / ${table}`];
   const spaces=list=>[...new Set(list.map(x=>x.split('|')[1]))];
   assert.deepEqual(spaces(at('owner','app_news_items').read),[WS_A]);assert.equal(at('owner','app_news_items').read.length,4);
   assert.deepEqual(at('owner','app_feed_items').read.map(x=>x.split('|')[2]).sort(),['call','telegram']);
   assert.deepEqual(at('owner of two, one feature','app_feed_items').read.map(x=>x.split('|').slice(1).join('|')),[WS_C+'|telegram']);
   assert.deepEqual(at('other owner without features','app_tg_senders').read,[]);assert.equal(at('other owner without features','app_cloud_items').read.length,4);
   for(const who of ['member who is not owner','signed in without workspace','authenticated without sub','anon'])for(const [table] of TABLES){const r=at(who,table);assert.deepEqual(r.read,[],who+table);assert.equal(r[`insert ${WS_A} call`],'42501');assert.equal(r['delete blind'],0);}
   assert.equal(at('owner','app_photo_words')[`insert ${WS_A} call`],1);assert.equal(at('owner','app_photo_words')[`insert ${WS_B} call`],'42501');assert.equal(at('owner','app_photo_words')[`insert null call`],'42501');
   assert.equal(at('owner','app_photo_words')[`move to ${WS_B}`],'42501');assert.equal(at('owner','app_photo_words')['delete blind'],4);
   assert.equal(at('anon','app_photo_words','app grants').read,'42501');
  });
  await t.test('before apply: precheck all yes',async()=>{
   for(const r of await readOnly(precheck))if(r.item!=='recent migrations')assert.equal(r.value,'예',r.item);
  });
  await t.test('a policy that is not the known text stops the run, nothing changes',async()=>{
   await pool.query(`alter policy cloud_items_owner_read on public.app_cloud_items using (${OWN} and note is not null)`);
   const changed=(await pool.query(snapshot)).rows;
   assert.equal((await run('apply','9970')).ok,false);
   await assert.rejects(pool.query(await read('supabase/migrations/'+stem+'.sql')),/RLS_OWNER_ONCE_PREREQUISITE_CHANGED/);
   await pool.query('rollback').catch(()=>{});
   assert.deepEqual((await pool.query(snapshot)).rows,changed);
   await pool.query(`alter policy cloud_items_owner_read on public.app_cloud_items using (${OWN})`);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('dry-run leaves policies, functions, history and rows unchanged',async()=>{
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);assert.deepEqual(await rowsNow(),rowsBefore);
  });
  await t.test('apply passes postcheck without touching rows; second apply refused',async()=>{
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.value,'예',r.item);
   assert.deepEqual(await rowsNow(),rowsBefore);
   const after=(await pool.query(snapshot)).rows,kind=k=>rows=>rows.filter(r=>r.kind===k);
   assert.deepEqual(kind('table ACL')(after),kind('table ACL')(before));
   assert.deepEqual(kind('function')(after).filter(r=>!/_my_/.test(r.name)),kind('function')(before));
   const acl=Object.fromEntries((await pool.query("select proname,proacl::text a from pg_proc where pronamespace='private'::regnamespace and proname like 'app_my_%'")).rows.map(r=>[r.proname,r.a]));
   assert.deepEqual(acl,{app_my_owner_workspaces:'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',app_my_feature_workspaces:'{postgres=X/postgres,authenticated=X/postgres}'});
   assert.equal((await run('apply','9973')).ok,false);
  });
  await t.test('after: every read, insert, update and delete answer is the same for all seven people on all twelve tables',async()=>{
   const after=await matrix();let count=0;
   assert.equal(Object.keys(after).length,2*ACTORS.length*TABLES.length);
   for(const key of Object.keys(answersBefore)){assert.deepEqual(after[key],answersBefore[key],key);count+=Object.keys(after[key]).length;}
   t.diagnostic(`${count} answers compared`);
  });
  await t.test('6,000 rows: the check runs once per query instead of once per row',async()=>{
   const after=await cost();
   assert.equal(after.rows,costBefore.rows);
   assert.ok(costBefore.calls.app_is_workspace_owner>=12000,JSON.stringify(costBefore.calls));
   // 질의 둘(세기·EXPLAIN): 주인 확인은 정책에서 한 번 + 기능 함수 안에서 한 번, 기능 확인은 한 번.
   assert.deepEqual(after.calls,{app_my_owner_workspaces:4,app_my_feature_workspaces:2});
   const init=[];const walk=p=>{if(p['Parent Relationship']==='InitPlan')init.push(p['Actual Loops']);assert.notEqual(p['Parent Relationship'],'SubPlan');(p.Plans||[]).forEach(walk);};walk(after.plan[0].Plan);
   assert.deepEqual(init,[1,1]);
   assert.ok(after.ms<costBefore.ms/2,`${costBefore.ms} → ${after.ms}`);
   t.diagnostic(`count over 6000 rows: ${costBefore.ms.toFixed(1)}ms → ${after.ms.toFixed(1)}ms`);
   // source별로 허용을 따로 보는 표는 계획 모양에 따라 질의당 몇 번 더 부르지만 줄 수와는 상관없다.
   const feed=await cost('app_feed_items');assert.ok(feed.calls.app_my_owner_workspaces<=12&&feed.calls.app_my_feature_workspaces<=8,JSON.stringify(feed.calls));
   assert.deepEqual(Object.keys(feed.calls).sort(),['app_my_feature_workspaces','app_my_owner_workspaces']);
  });
  await t.test('the new helpers answer only for the caller and cannot be run by anon or (feature) service_role',async()=>{
   const as=async(role,sub,sql)=>{const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub]);await c.query('set local role '+role);return (await c.query(sql)).rows.map(r=>r.w).sort();}finally{await c.query('rollback');c.release();}};
   assert.deepEqual(await as('authenticated',HALF,'select private.app_my_owner_workspaces() w'),[WS_C,WS_D]);
   assert.deepEqual(await as('authenticated',HALF,"select private.app_my_feature_workspaces('telegram') w"),[WS_C]);
   for(const f of ["'calls'","'nope'",'null'])assert.deepEqual(await as('authenticated',HALF,`select private.app_my_feature_workspaces(${f}) w`),[]);
   for(const sub of [EDITOR,NOBODY,''])assert.deepEqual(await as('authenticated',sub,'select private.app_my_owner_workspaces() w'),[]);
   await assert.rejects(as('anon','','select private.app_my_owner_workspaces() w'),{code:'42501'});
   await assert.rejects(as('service_role','',"select private.app_my_feature_workspaces('calls') w"),{code:'42501'});
  });
  await t.test('rollback returns the original policies and removes the helpers',async()=>{
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);assert.deepEqual(await rowsNow(),rowsBefore);
   for(const r of await readOnly(precheck))if(r.item!=='recent migrations')assert.equal(r.value,'예',r.item);
   assert.deepEqual(await matrix(),answersBefore);
   await assert.rejects(pool.query(rollbackSQL),/RLS_OWNER_ONCE_ROLLBACK_BLOCKED/);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
