// Fresh local PostgreSQL only. No Supabase, Google, OpenAI, Anthropic or production credentials. All data synthetic (made-up names).
// ORGNOW ⑤(20261216090000_org_now_mcp_read, 요청 #4511 ⑤): Claude 연결 org_status의 조직 summary가 '지금' 문단(30일 안)을 먼저,
// 없거나 오래되면 옛 요약, 그것도 없으면 오래된 문단을 쓴다(같은 사례 표: tests/fixtures/org-now-summary-cases.mjs — Drive 요약과 같은 규칙).
// 지키는 것: 승인형 workflow(확장 규칙·dry-run 무변경·apply 사후 확인·두 번째 apply 거절), 남의 작업공간 조직·문단은 안 나감,
// 문지기 그대로(위임 열쇠 없으면 거절), 실행권(anon·service_role 없음), 되돌리기 뒤 함수 원문·기록이 앞과 같음.
// 준비 블록(fakeCrypto·owned·prerequisites)은 mcp-claude-read-db.test.mjs와 같은 합성 모양이다(20261120090000을 그대로 적용하기 위함).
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
import {prepareMigration,toDryRun,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
import {ORG_NOW_SUMMARY_CASES} from '../fixtures/org-now-summary-cases.mjs';
const version='20261216090000',name='org_now_mcp_read',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const CLIENT='claude-test-client-0001';
const SESSION_NEW='40000000-0000-4000-8000-000000000002',SESSION_B='40000000-0000-4000-8000-000000000003';
const fakeCrypto=`
  create function extensions.gen_salt(p_type text, p_rounds integer) returns text language sql volatile as $$
    select '$2a$' || lpad(p_rounds::text, 2, '0') || '$' || substr(translate(encode(decode(md5(random()::text || clock_timestamp()::text), 'hex') || decode(md5(random()::text), 'hex'), 'base64'), '+/=', '.ab'), 1, 22) $$;
  create function extensions.crypt(p_password text, p_salt text) returns text language sql immutable as $$
    select substr(p_salt, 1, 29) || substr(md5(substr(p_salt, 1, 29) || p_password) || md5(p_password || substr(p_salt, 1, 29)), 1, 31) $$;`;
const owned=['app_suborganization_updates','app_suborganization_dispute_stages','app_business_records','app_project_workstreams','app_project_progress_updates',
  'app_project_milestones','app_record_links','app_documents','app_call_probe','app_tg_probe','app_feed_items'];
// 운영과 같은 모양의 칸(이 migration이 읽는 칸만) + 빼야 하는 표(통화·텔레그램·바깥 수집·다른 제품). 모두 owner RLS.
const prerequisites=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  create role authenticator noinherit login;
  grant anon, authenticated, service_role to authenticator;
  create function auth.jwt() returns jsonb language sql stable
    as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create table auth.sessions(id uuid primary key, user_id uuid not null, created_at timestamptz not null default now());
  revoke usage on schema private from service_role;
  create schema extensions;
  alter table public.app_spaces add column name text, add column parent_id uuid, add column status text default 'active',
    add column metadata jsonb not null default '{"project_system":"v2"}', add column deleted_at timestamptz;
  alter table public.app_spaces enable row level security;
  grant select on public.app_spaces to authenticated;
  create policy synthetic_owner on public.app_spaces for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  alter table public.app_suborganizations add column active boolean default true, add column recent_month_summary text, add column year_summary text,
    add column memo text, add column aliases text[] default '{}', add column deleted_at timestamptz;
  grant select on public.app_suborganizations to authenticated;
  create table public.app_suborganization_assignees(organization_id uuid not null, user_id uuid not null, workspace_id uuid not null);
  alter table public.app_suborganization_assignees enable row level security;
  grant select on public.app_suborganization_assignees to authenticated;
  create policy synthetic_owner on public.app_suborganization_assignees for all to authenticated using (private.app_is_workspace_owner(workspace_id));
  create table public.app_suborganization_updates(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, organization_id uuid not null,
    raw_text text, detail_text text, occurred_at timestamptz);
  create table public.app_suborganization_dispute_stages(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, organization_id uuid not null,
    stage_name text not null, stage_date date not null, created_at timestamptz not null default now());
  create table public.app_business_records(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, space_id uuid not null,
    day date not null, end_day date, body text not null, source_kind text not null default 'user', source_id uuid);
  create table public.app_project_workstreams(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, project_id uuid not null,
    title text, phase text, sort_order integer default 0);
  create table public.app_project_progress_updates(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, project_id uuid not null,
    workstream_id uuid, effective_on date, status_label text, summary text, next_step text);
  create table public.app_project_milestones(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, project_id uuid not null,
    title text, start_at timestamptz);
  create table public.app_record_links(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, project_id uuid,
    google_task_id text, task_completed boolean, status text default 'confirmed');
  create table public.app_documents(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, project_id uuid, title text, extracted_text text);
  create table public.app_call_probe(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, title text, raw_text text);
  create table public.app_tg_probe(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, one_line text);
  create table public.app_feed_items(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, title text, raw_text text);
  ${owned.map(t=>`
  grant select on public.${t} to authenticated;
  alter table public.${t} enable row level security;
  create policy synthetic_owner on public.${t} for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`).join('')}
  create table public.rtw_probe(id uuid primary key default gen_random_uuid(), user_id uuid, body text);
  alter table public.rtw_probe enable row level security;
  grant select on public.rtw_probe to authenticated;
  create policy synthetic_self on public.rtw_probe for all to authenticated using (user_id = (select auth.uid()));
  create table public.app_notes(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id),
    kind text not null default 'note', title text, raw_text text not null default '', archived_at timestamptz, deleted_at timestamptz,
    ai_export_allowed boolean not null default true, metadata jsonb not null default '{}'::jsonb,
    occurred_at timestamptz not null default now(), updated_at timestamptz not null default now());
  alter table public.app_notes enable row level security;
  grant select, insert, update, delete on public.app_notes to authenticated;
  create policy notes_owner_all on public.app_notes for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create table public.app_profiles(user_id uuid primary key, view_prefs jsonb not null default '{}'::jsonb, ledger_calendar jsonb not null default '{}'::jsonb);
  alter table public.app_profiles enable row level security;
  grant select, update on public.app_profiles to authenticated;
  create policy task12a_owner_all on public.app_profiles for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  create schema storage;
  grant usage on schema storage to anon, authenticated, service_role;
  create table storage.buckets(id text primary key, name text);
  create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select on storage.buckets, storage.objects to authenticated;
  create policy synthetic_read on storage.buckets for select to authenticated using (true);
  create policy synthetic_owner on storage.objects for select to authenticated using (owner = (select auth.uid()));`;

const caseOrg=i=>'23000000-0000-4000-8000-0000000005'+String(i).padStart(2,'0');

test('org now mcp read db: plan, dry-run, apply, now-first summary, own workspace only, gate, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'org-now-mcp-read-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  try{await pool.query('create extension if not exists pgcrypto with schema extensions');}catch{await pool.query(fakeCrypto);}
  await pool.query('grant usage on schema extensions to anon, authenticated, service_role');
  // 앞 단계 표·함수는 저장소 migration 원문 그대로(운영에 적용된 대로).
  for(const f of ['20261021082000_ledger_schema','20261028170000_note_folders','20261119200000_feature_pin_lock','20261119233000_note_folder_lock',
   '20261120090000_mcp_claude_read','20261029014700_org_key_people','20261215230000_org_now_columns'])
   await pool.query(await read('supabase/migrations/'+f+'.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,claims,sql,params=[]){const c=await pool.connect();try{await c.query('begin');
   await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true), set_config('request.path','',true), set_config('request.method','POST',true)",
    [claims?.sub||'',claims?JSON.stringify(claims):'']);
   await c.query('set local role '+role);const r=await c.query(sql,params);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const delegated=(sub=OWNER)=>({sub,role:'authenticated',client_id:CLIENT,session_id:sub===STRANGER?SESSION_B:SESSION_NEW});
  const rpc=(claims,args=[null],role='authenticated')=>as(role,claims,'select public.app_mcp_org_status($1) as r',args).then(r=>r[0].r);
  const clearLog=()=>pool.query('delete from public.app_mcp_read_log');

  // 합성 자료: 사례마다 조직 하나(WS_A). 남의 작업공간(WS_B)에도 '지금' 문단이 있는 조직을 둔다.
  await pool.query(`
   insert into auth.sessions(id,user_id,created_at) values ('${SESSION_NEW}','${OWNER}',now()-interval '1 hour'),('${SESSION_B}','${STRANGER}',now()-interval '1 hour');
   insert into public.app_mcp_settings(workspace_id,enabled,allowed_client_id) values ('${WS_A}',true,'${CLIENT}'),('${WS_B}',true,'${CLIENT}');
   update public.app_suborganizations set name='가상 갑지부',recent_month_summary='가상 갑 옛 요약' where id='${ORG_A}';
   update public.app_suborganizations set name='남의 지부',recent_month_summary='남의 옛 요약' where id='${ORG_B}';
   insert into public.app_org_key_people_briefs(organization_id,workspace_id,day,now_text,now_at,now_day) values ('${ORG_B}','${WS_B}',current_date,'남의 지금 문단 비밀',now(),current_date);`);
  for(const [i,c] of ORG_NOW_SUMMARY_CASES.entries()){
   await pool.query('insert into public.app_suborganizations(id,workspace_id,name,active,recent_month_summary) values ($1,$2,$3,true,$4)',[caseOrg(i),WS_A,'가상 사례 '+c.key,c.old]);
   if(c.ageDays!=null)await pool.query("insert into public.app_org_key_people_briefs(organization_id,workspace_id,day,now_text,now_at,now_day) values ($1,$2,current_date,$3,now()-make_interval(days=>$4),current_date)",[caseOrg(i),WS_A,c.nowText,c.ageDays]);
  }
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  const oldList=await rpc(delegated());await clearLog();

  await t.test('files: expanded rules, one invoker function, summary 3 lines, read-only checks',()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const mode of ['apply','dry-run']){const plan=prepareMigration({mode,version,runId:'1',root});assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');assert.equal(plan.functions.length,1);assert.deepEqual(plan.review.definer,[]);}
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
  });

  await t.test('before: the old function reads only the old summary',()=>{
   const byName=Object.fromEntries(oldList.records.map(r=>[r.name,r]));
   assert.equal(byName['가상 사례 fresh-now-over-old'].summary,'가상 옛 요약 하나');
   assert.equal('summary_from' in byName['가상 갑지부'],false);
  });

  await t.test('precheck yes, dry-run changes nothing, apply passes postcheck, second apply refused',async()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   const post=await readOnly(postcheck);
   for(const r of post)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   assert.equal(post.find(r=>r.item==='org status function grants').value,beforeCheck.find(r=>r.item==='org status function grants').value);
   assert.equal((await run('apply','9983')).ok,false);
  });

  await t.test('summary follows the shared case table: now paragraph first (30 days), old summary next, older paragraph last',async()=>{
   const list=await rpc(delegated());
   const byName=Object.fromEntries(list.records.map(r=>[r.name,r]));
   for(const [i,c] of ORG_NOW_SUMMARY_CASES.entries()){
    const r=byName['가상 사례 '+c.key];assert.ok(r,c.key);
    assert.equal(r.summary,c.from?c.text:null,c.key);
    assert.equal(r.summary_from,c.from,c.key);
    if(c.from==='now')assert.match(r.summary_at,/^\d{4}-\d{2}-\d{2}$/,c.key);else assert.equal(r.summary_at,null,c.key);
   }
   assert.equal(byName['가상 갑지부'].summary,'가상 갑 옛 요약');
   assert.equal(byName['가상 갑지부'].summary_from,'old');
   // 그 밖의 칸은 앞과 같다.
   for(const r of list.records){const o=oldList.records.find(x=>x.id===r.id);assert.deepEqual([r.type,r.name,r.active,r.dispute_stage],[o.type,o.name,o.active,o.dispute_stage]);}
   assert.equal(list.records.length,oldList.records.length);
   // 한 조직을 이름으로 물어도 같은 규칙.
   const one=await rpc(delegated(),['가상 사례 fresh-now-over-old']);
   assert.deepEqual([one.records[0].summary,one.records[0].summary_from],['가상 지금 문단 하나임.','now']);
   await clearLog();
  });

  await t.test('own workspace only: other workspace org and its now paragraph never come out; each owner sees only theirs',async()=>{
   const mine=JSON.stringify([await rpc(delegated()),await rpc(delegated(),[ORG_B]),await rpc(delegated(),['남의 지부'])]);
   assert.doesNotMatch(mine,/남의/);
   const theirs=await rpc(delegated(STRANGER));
   assert.deepEqual(theirs.records.map(r=>[r.name,r.summary,r.summary_from]),[['남의 지부','남의 지금 문단 비밀','now']]);
   assert.doesNotMatch(JSON.stringify(theirs),/가상/);
   await clearLog();
  });

  await t.test('gate and grants unchanged: normal login refused, anon and service_role cannot run it',async()=>{
   await assert.rejects(rpc({sub:OWNER,role:'authenticated',session_id:SESSION_NEW}),e=>{assert.equal(e.message,'NOT_ALLOWED');return true;});
   for(const role of ['anon','service_role'])await assert.rejects(rpc(delegated(),[null],role),/permission denied/);
  });

  await t.test('rollback restores the previous function and history exactly; old behavior is back',async()=>{
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const back=await rpc(delegated());
   assert.deepEqual(back.records,oldList.records);
  });
 }finally{
  await closePool(pool);
  await cluster.stop();
 }
});
