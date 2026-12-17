// Fresh local PostgreSQL only. No Supabase, Telegram or production credentials. All data synthetic (가상 이름·지어낸 암호문).
// TGSEND PR2(20261215030000_tg_send_db, 요청 #4380, 설계 docs/design/tg-send.md 5·6·7절) — through the approved DB workflow runner.
// 지킬 것: 허용 표 tg_send 없으면 도구 목록 거짓·모든 도구 NOT_ALLOWED·기록 0, 세션 없으면 TG_NOT_CONNECTED, 받는 사람은 60분 안 찾은 후보만(NOT_CONFIRMED·아무것도 줄 서지 않음),
// 21명·숫자 아이디·겹친 아이디 BAD_INPUT, 하루 50통 DAILY_LIMIT, 보내는 중 BUSY, 같은 글 10분 DUPLICATE, 2분 지난 일 잡기 거절·EXPIRED, 10분 넘은 보내는 중 INTERRUPTED,
// 세션·후보 표는 authenticated·anon·service_role이 직접 못 읽음, 서버 키 전용 함수는 authenticated 실행 거절, 화면 확인은 위임 열쇠 거절,
// 보낸 기록은 주인만(남의 작업공간 0, 허용 끄면 0), 호출 기록에 글 없음, 공유 함수(app_collab_*)·수집 표가 닿지 않음, 로그인 하루 5번,
// dry-run 무변화·apply·postcheck·두 번째 apply 거절, 되돌리기는 허용 행·연결 세션·보낸 기록이 있으면 멈추고 비면 snapshot 그대로.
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
const version='20261215030000',name='tg_send_db',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const CLIENT='claude-test-client-0001';
const SECRET_SESSION='SYNTHETICSESSIONCIPHERTEXT0000000000aaaa',SECRET_PENDING='SYNTHETICPENDINGCIPHERTEXT0000000000bbbb';
const MSG='가상 공지: 내일 회의는 3시입니다';

// 앞 단계 함수 원문은 저장소 migration 파일에서 그대로 가져온다(운영 원문 해시와 같게 — 사전 확인이 해시를 본다).
const fnBlock=(src,fname)=>{
 const re=new RegExp('create (or replace )?function '+fname.replace('.','\\.')+'\\(','g');const all=[...src.matchAll(re)];
 if(!all.length)throw new Error('missing '+fname);const i=all.at(-1).index,a=src.indexOf('$$',i),b=src.indexOf('$$',a+2)+2;
 return src.slice(i,b).replace(/^create function/,'create or replace function')+';';
};
const prereqTables=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create function auth.jwt() returns jsonb language sql stable
    as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant execute on function auth.jwt() to anon, authenticated, service_role;
  create table auth.sessions(id uuid primary key, user_id uuid not null, created_at timestamptz not null default now());
  -- 운영 모양: 허용 표(기능 이름 17개, bargaining까지)·판정 함수.
  create table public.app_operator_features(workspace_id uuid not null references public.app_workspaces(id) on delete cascade, feature text not null,
    primary key (workspace_id, feature),
    constraint app_operator_features_feature_check check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people', 'bargaining')));
  alter table public.app_operator_features enable row level security;
  revoke all on table public.app_operator_features from public, anon, authenticated, service_role;
  create function private.app_workspace_has_feature(p_workspace uuid, p_feature text) returns boolean language sql stable security definer set search_path = '' as $$
    select p_workspace is not null and p_feature is not null and private.app_is_workspace_owner(p_workspace)
       and exists (select 1 from public.app_operator_features f where f.workspace_id = p_workspace and f.feature = p_feature) $$;
  revoke all on function private.app_workspace_has_feature(uuid, text) from public, anon, service_role;
  grant execute on function private.app_workspace_has_feature(uuid, text) to authenticated;
  -- Claude 연결 설정·쓰기 기록(운영 모양의 칸만).
  create table public.app_mcp_settings(workspace_id uuid primary key references public.app_workspaces(id) on delete cascade, enabled boolean not null default false,
    allowed_client_id text, revoked_before timestamptz, write_enabled boolean not null default false, updated_at timestamptz not null default now());
  alter table public.app_mcp_settings enable row level security;
  revoke all on table public.app_mcp_settings from public, anon, authenticated, service_role;
  create table public.app_mcp_write_log (
    id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    called_at timestamptz not null default now(), tool text not null, kind text not null, target_id uuid, target_day date, action text not null,
    chars_before integer, chars_after integer, after_version timestamptz, undone_at timestamptz,
    constraint app_mcp_write_log_tool_check check (tool in ('web2_record_get')), constraint app_mcp_write_log_kind_check check (kind in ('note')),
    constraint app_mcp_write_log_action_check check (action in ('read')));
  create table public.app_mcp_write_before(log_id uuid primary key references public.app_mcp_write_log(id) on delete cascade,
    workspace_id uuid not null references public.app_workspaces(id) on delete cascade, created_at timestamptz not null default now(), vals jsonb not null);
  alter table public.app_mcp_write_log enable row level security;
  alter table public.app_mcp_write_before enable row level security;
  revoke all on table public.app_mcp_write_log, public.app_mcp_write_before from public, anon, authenticated, service_role;
  grant select on table public.app_mcp_write_log to authenticated;
  create policy app_mcp_write_log_owner_select on public.app_mcp_write_log for select to authenticated using (private.app_is_workspace_owner(workspace_id));
  insert into public.app_mcp_settings(workspace_id, enabled, allowed_client_id, write_enabled) values ('${WS_A}', true, '${CLIENT}', true), ('${WS_B}', true, '${CLIENT}', true);
  insert into public.app_operator_features values ('${WS_A}', 'mcp_write'), ('${WS_B}', 'mcp_write');
  insert into supabase_migrations.schema_migrations(version, name) values ('20261214100000', 'bargaining_cases'), ('20261214150000', 'mcp_note_folder_id');`;

test('tg send db: plan, dry-run, apply, allow table, session, candidates, limits, owner-only records, service-only functions, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'tg-send-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prereqTables);
  const [w1,rA,x1,r1]=await Promise.all(['20261128100000_mcp_claude_write','20261127120000_mcp_claude_read_areas','20261212130000_mcp_claude_open_all','20261120090000_mcp_claude_read'].map(f=>read('supabase/migrations/'+f+'.sql')));
  for(const c of x1.match(/alter table public\.app_mcp_write_log (?:drop|add) constraint [^;]*;/g))await pool.query(c);
  for(const [src,fname,grant] of [[w1,'private.app_mcp_write_check','(boolean)'],[w1,'private.app_mcp_write_note','(uuid, text, text, uuid, date, text, jsonb, integer, integer, timestamptz)'],
    [w1,'private.app_mcp_w_text','(jsonb, text, integer, boolean)'],[r1,'private.app_mcp_arg','(text, integer)'],[rA,'private.app_mcp_uuid','(text)'],[x1,'private.app_mcp_w_keys','(jsonb, text[])'],
    [x1,'private.app_mcp_write_ext_tools','()'],[x1,'private.app_mcp_write_gate','(text)'],[x1,'private.app_mcp_write_ext','(text, jsonb)'],[w1,'public.app_mcp_write_tools','()']]){
   await pool.query(fnBlock(src,fname));
   await pool.query(`revoke all on function ${fname}${grant} from public, anon, service_role; grant execute on function ${fname}${grant} to authenticated;`);
  }
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,claims,sql,params=[]){const c=await pool.connect();try{await c.query('begin');
   await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true)",[claims?.sub||'',claims?JSON.stringify(claims):'']);
   await c.query('set local role '+role);const r=await c.query(sql,params);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const delegated=(sub=OWNER)=>({sub,role:'authenticated',client_id:CLIENT});
  const normal=(sub=OWNER)=>({sub,role:'authenticated'});
  const tool=(claims,name,args={})=>as('authenticated',claims,'select public.app_mcp_write_tool_probe($1,$2::jsonb) as r',[name,JSON.stringify(args)]).then(r=>r[0].r);
  const svc=(sql,params=[])=>as('service_role',null,sql,params).then(r=>r[0]?.r);
  const refuse=async(p,msg)=>{await assert.rejects(p,e=>{assert.equal(e.message,msg);return true;});};
  const logCount=async(ws=WS_A)=>(await pool.query("select count(*)::int n from public.app_mcp_write_log where workspace_id=$1",[ws])).rows[0].n;
  const age=()=>pool.query("update public.app_mcp_write_log set called_at=called_at-interval '61 seconds' where called_at > now()-interval '61 seconds'");
  const allow=ws=>pool.query(`insert into public.app_operator_features values ('${ws}','tg_send')`);
  const disallow=ws=>pool.query(`delete from public.app_operator_features where workspace_id='${ws}' and feature='tg_send'`);
  // 한 입구 public.app_mcp_write는 이 시험에 없으므로 같은 갈래(묶음 함수)를 부르는 시험용 입구를 둔다(운영 입구도 묶음 도구는 이 함수로 바로 넘긴다).
  await pool.query(`create function public.app_mcp_write_tool_probe(p_tool text, p_args jsonb) returns jsonb language plpgsql security invoker set search_path = '' as $$
    begin if p_tool = any (private.app_mcp_write_ext_tools()) then return private.app_mcp_write_ext(p_tool, p_args); end if;
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED'; end $$;
    revoke all on function public.app_mcp_write_tool_probe(text, jsonb) from public, anon, service_role; grant execute on function public.app_mcp_write_tool_probe(text, jsonb) to authenticated;`);

  // 앞 단계 기록이 없으면 바꾸지 않고 멈춘다.
  await pool.query("delete from supabase_migrations.schema_migrations where version='20261214150000'");
  {const c=await pool.connect();try{await assert.rejects(c.query(migration),/TG_SEND_DB_PREREQUISITE_CHANGED/);await c.query('rollback');}finally{c.release();}}
  await pool.query("insert into supabase_migrations.schema_migrations(version, name) values ('20261214150000', 'mcp_note_folder_id')");
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('files: expanded rules, full flow, 16 definer functions, no widening, summary 3 lines',()=>{
   for(const mode of ['apply','dry-run']){const plan=prepareMigration({mode,version,runId:'1',root});assert.equal(plan.rules,'expanded',JSON.stringify(plan.reason||''));assert.equal(plan.flow,'full');assert.equal(plan.functions.length,24);assert.equal(plan.review.definer.length,16);}
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const code=migration.replace(/--[^\n]*/g,'');
   for(const g of [...code.matchAll(/^grant [^;]*;/gim)].map(m=>m[0].replace(/\s+/g,' ')))assert.match(g,/ to (authenticated|service_role);$/,g);
   assert.doesNotMatch(code,/\bto (anon|public)\b|disable row level|alter role|create extension|vault\.|cron\.|rtw_|app_collab_|app_tg_archive|app_feed_items|app_call_|insert into public\.app_operator_features|app_mcp_pre_request/i);
   assert.doesNotMatch(code,/create (temporary |temp )?table [^;]* as |execute\s+format|set_config/i);
   assert.equal(summary.trim().split('\n').length,3);
   assert.match(summary,/^무엇이 바뀌나:/m);assert.match(summary,/^잘못되면:/m);assert.match(summary,/^되돌리는 법:/m);
  });
  await t.test('precheck yes; dry-run leaves the catalog; apply passes postcheck; second apply refused; no allow row',async()=>{
   assert.deepEqual(beforeCheck.filter(r=>r.value==='아니오').map(r=>r.item),[]);
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const ap=await run('apply','9982');assert.equal(ap.ok,true,ap.summary);
   const after=await readOnly(postcheck);
   assert.deepEqual(after.filter(r=>r.value==='아니오').map(r=>r.item),[]);
   for(const k of ['write tools grants','bundle router grants'])assert.equal(after.find(r=>r.item===k).value,beforeCheck.find(r=>r.item===k).value,k);
   assert.equal((await run('apply','9983')).ok,false);
   assert.equal((await pool.query("select count(*)::int n from public.app_operator_features where feature='tg_send'")).rows[0].n,0);
  });
  await t.test('closed: tables and service functions are not reachable by API roles; anon runs nothing',async()=>{
   for(const tb of ['app_tg_send_sessions','app_tg_send_candidates'])for(const role of ['authenticated','anon','service_role'])
    await assert.rejects(as(role,role==='authenticated'?normal():null,`select 1 from public.${tb}`),{code:'42501'},role+' '+tb);
   for(const tb of ['app_tg_sends','app_tg_send_items']){
    await assert.rejects(as('anon',null,`select 1 from public.${tb}`),{code:'42501'});
    await assert.rejects(as('service_role',null,`select 1 from public.${tb}`),{code:'42501'});
    await assert.rejects(as('authenticated',normal(),`delete from public.${tb}`),{code:'42501'});
   }
   await assert.rejects(as('authenticated',normal(),"insert into public.app_tg_sends(workspace_id,text,text_hash,recipient_count) values ($1,'x',repeat('a',64),1)",[WS_A]),{code:'42501'});
   for(const sql of [`select public.app_tg_send_session_get('${OWNER}')`,`select public.app_tg_send_login_start('${OWNER}')`,`select public.app_tg_send_claim(gen_random_uuid())`,
     `select public.app_tg_send_candidates_put(gen_random_uuid(),'[]')`,`select public.app_tg_send_finish(gen_random_uuid(),'done',null)`,`select public.app_tg_send_session_lost('${WS_A}')`]){
    await assert.rejects(as('authenticated',delegated(),sql),{code:'42501'},sql);
    await assert.rejects(as('authenticated',normal(),sql),{code:'42501'},sql);
    await assert.rejects(as('anon',null,sql),{code:'42501'},sql);
   }
   await assert.rejects(as('anon',null,'select public.app_tg_send_login_check()'),{code:'42501'});
   await assert.rejects(as('anon',null,'select public.app_mcp_write_tools()'),{code:'42501'});
   await assert.rejects(as('service_role',null,`select private.app_tg_send_enqueue('${WS_A}','x',array[1]::bigint[])`),{code:'42501'});
  });
  await t.test('allow table: without tg_send the tools are hidden, every tool is NOT_ALLOWED and nothing is logged',async()=>{
   assert.deepEqual(await as('authenticated',delegated(),'select public.app_mcp_write_tools() r').then(r=>r[0].r),{allowed:true,tg_send:false});
   for(const [n,a] of [['web2_tg_recipients_find',{query:'가상'}],['web2_tg_send',{text:MSG,recipients:['101']}],['web2_tg_sends_list',{}]])await refuse(tool(delegated(),n,a),'NOT_ALLOWED');
   assert.equal(await logCount(),0);
   assert.deepEqual(await as('authenticated',normal(),'select public.app_tg_send_login_check() r').then(r=>r[0].r),{allowed:false});
   assert.deepEqual(await svc(`select public.app_tg_send_session_get('${OWNER}') r`),{allowed:false});
   await refuse(svc(`select public.app_tg_send_login_start('${OWNER}') r`),'NOT_ALLOWED');
   await allow(WS_A);
   assert.deepEqual(await as('authenticated',delegated(),'select public.app_mcp_write_tools() r').then(r=>r[0].r),{allowed:true,tg_send:true});
   assert.deepEqual(await as('authenticated',delegated(STRANGER),'select public.app_mcp_write_tools() r').then(r=>r[0].r),{allowed:true,tg_send:false});
   // 일반 로그인 열쇠는 쓰기 묶음 자체가 닫힘(기존 문지기), 화면 확인은 일반 로그인만.
   await refuse(tool(normal(),'web2_tg_recipients_find',{query:'가상'}),'NOT_ALLOWED');
   assert.deepEqual(await as('authenticated',normal(),'select public.app_tg_send_login_check() r').then(r=>r[0].r),{allowed:true});
   assert.deepEqual(await as('authenticated',delegated(),'select public.app_tg_send_login_check() r').then(r=>r[0].r),{allowed:false});
   assert.deepEqual(await as('authenticated',normal(STRANGER),'select public.app_tg_send_login_check() r').then(r=>r[0].r),{allowed:false});
   // 세션이 없으면 찾기·보내기는 TG_NOT_CONNECTED(기록 없음), 보낸 기록 읽기는 된다.
   await refuse(tool(delegated(),'web2_tg_recipients_find',{query:'가상'}),'TG_NOT_CONNECTED');
   await refuse(tool(delegated(),'web2_tg_send',{text:MSG,recipients:['101']}),'TG_NOT_CONNECTED');
   assert.equal(await logCount(),0);
   assert.deepEqual((await tool(delegated(),'web2_tg_sends_list',{})).records,[]);
   await age();
  });
  await t.test('login: start counts 5 a day, steps in order within 10 minutes, connected refuses a new start, disconnect clears secrets',async()=>{
   await refuse(svc(`select public.app_tg_send_login_pending('${OWNER}','pending_code','${SECRET_PENDING}') r`),'LOGIN_EXPIRED');
   assert.deepEqual(await svc(`select public.app_tg_send_login_start('${OWNER}') r`),{ok:true});
   await refuse(svc(`select public.app_tg_send_login_pending('${OWNER}','pending_password','${SECRET_PENDING}') r`),'LOGIN_EXPIRED');
   await svc(`select public.app_tg_send_login_pending('${OWNER}','pending_code','${SECRET_PENDING}') r`);
   await refuse(svc(`select public.app_tg_send_login_pending('${OWNER}','pending_code','short') r`),'new row for relation "app_tg_send_sessions" violates check constraint "app_tg_send_sessions_ct_check"');
   const st=await svc(`select public.app_tg_send_session_get('${OWNER}') r`);
   assert.equal(st.status,'pending_code');assert.equal(st.pending_ct,SECRET_PENDING);
   // 10분 지난 로그인 중 값은 버린다.
   await pool.query("update public.app_tg_send_sessions set pending_expires_at=now()-interval '1 second'");
   assert.equal((await svc(`select public.app_tg_send_session_get('${OWNER}') r`)).status,'off');
   await refuse(svc(`select public.app_tg_send_connect('${OWNER}','${SECRET_SESSION}',777,'가상 계정') r`),'LOGIN_EXPIRED');
   for(let i=2;i<=5;i++)await svc(`select public.app_tg_send_login_start('${OWNER}') r`);
   await refuse(svc(`select public.app_tg_send_login_start('${OWNER}') r`),'LOGIN_LIMIT');
   await pool.query("update public.app_tg_send_sessions set login_day=login_day-1");
   await svc(`select public.app_tg_send_login_start('${OWNER}') r`);
   await svc(`select public.app_tg_send_login_pending('${OWNER}','pending_code','${SECRET_PENDING}') r`);
   await svc(`select public.app_tg_send_login_pending('${OWNER}','pending_password','${SECRET_PENDING}') r`);
   assert.equal((await svc(`select public.app_tg_send_connect('${OWNER}','${SECRET_SESSION}',777,'가상 계정') r`)).ok,true);
   const on=await svc(`select public.app_tg_send_session_get('${OWNER}') r`);
   assert.deepEqual([on.status,on.display_name,on.tg_user_id,on.session_ct,on.pending_ct],['connected','가상 계정','777',SECRET_SESSION,null]);
   await refuse(svc(`select public.app_tg_send_login_start('${OWNER}') r`),'ALREADY_CONNECTED');
   // 남의 사용자 id로는 아무것도 못 고친다(허용 없음).
   await refuse(svc(`select public.app_tg_send_disconnect('${STRANGER}') r`),'NOT_ALLOWED');
   assert.equal((await svc(`select public.app_tg_send_disconnect('${OWNER}') r`)).was_on,true);
   const off=(await pool.query('select * from public.app_tg_send_sessions')).rows[0];
   assert.deepEqual([off.status,off.session_ct,off.pending_ct,off.tg_user_id,off.display_name],['off',null,null,null,null]);
   await pool.query("update public.app_tg_send_sessions set login_day=login_day-1");
   await svc(`select public.app_tg_send_login_start('${OWNER}') r`);
   await svc(`select public.app_tg_send_login_pending('${OWNER}','pending_code','${SECRET_PENDING}') r`);
   await svc(`select public.app_tg_send_connect('${OWNER}','${SECRET_SESSION}',777,'가상 계정') r`);
  });
  let find;
  await t.test('find: logs one content-free row; candidates only once per find within 2 minutes, 10 at most, people only shape',async()=>{
   await refuse(tool(delegated(),'web2_tg_recipients_find',{}),'BAD_INPUT');
   await refuse(tool(delegated(),'web2_tg_recipients_find',{query:'가'.repeat(65)}),'BAD_INPUT');
   await refuse(tool(delegated(),'web2_tg_recipients_find',{query:'가상',extra:1}),'BAD_INPUT');
   const r=(await tool(delegated(),'web2_tg_recipients_find',{query:'가상'})).result;
   find=r.find_id;assert.equal(r.action,'find');
   const open=await svc('select public.app_tg_send_find_open($1) r',[find]);
   assert.deepEqual(open,{workspace_id:WS_A,session_ct:SECRET_SESSION});
   for(const rows of [[{user_id:101,name:'x'}],[{user_id:'101'}],[{user_id:'101',name:'x',phone:'1'}],[{user_id:'0',name:'x'}],[{user_id:'101',name:'x',username:'a b'}],
     [{user_id:'101',name:'가\n나'}],[{user_id:'101',name:'x',access_hash:'99999999999999999999'}],[{user_id:'101',name:'x'},{user_id:'101',name:'y'}],
     Array.from({length:11},(_,i)=>({user_id:String(200+i),name:'x'}))])
    await refuse(svc('select public.app_tg_send_candidates_put($1,$2::jsonb) r',[find,JSON.stringify(rows)]),'BAD_INPUT');
   const put=await svc('select public.app_tg_send_candidates_put($1,$2::jsonb) r',[find,JSON.stringify([
    {user_id:'101',access_hash:'-9223372036854775808',name:'가상 일',username:'kasang_one',is_contact:true},
    {user_id:'102',access_hash:null,name:'가상 이'},{user_id:'103',name:'가상 삼',last_chat_on:'2026-12-01'},{user_id:'104',name:'가상 사'}])]);
   assert.deepEqual(put,{ok:true,count:4});
   await refuse(svc('select public.app_tg_send_candidates_put($1,$2::jsonb) r',[find,'[]']),'NOT_FOUND');
   await refuse(svc('select public.app_tg_send_find_open($1) r',['24000000-0000-4000-8000-0000000000ff']),'NOT_FOUND');
   // 2분 지난 찾기 기록으로는 후보를 넣지 못한다.
   const old=(await tool(delegated(),'web2_tg_recipients_find',{query:'오래된'})).result.find_id;
   await pool.query("update public.app_mcp_write_log set called_at=now()-interval '3 minutes' where id=$1",[old]);
   await refuse(svc('select public.app_tg_send_find_open($1) r',[old]),'NOT_FOUND');
   const log=(await pool.query("select * from public.app_mcp_write_log where tool='web2_tg_recipients_find' order by called_at")).rows;
   assert.equal(log.length,2);assert.deepEqual([log[1].kind,log[1].action,log[1].chars_after],['tg_send','find',2]);
   await age();
  });
  let job;
  await t.test('send: input shape, only found people, queue with names, busy while active, claim once within 2 minutes, results per person',async()=>{
   for(const a of [{text:MSG},{recipients:['101']},{text:'',recipients:['101']},{text:'가'.repeat(4097),recipients:['101']},{text:MSG,recipients:[]},
     {text:MSG,recipients:[101]},{text:MSG,recipients:['101','101']},{text:MSG,recipients:['0101']},{text:MSG,recipients:'101'},{text:MSG,recipients:['101'],name:'가상'},
     {text:MSG,recipients:Array.from({length:21},(_,i)=>String(101+i))}])
    await refuse(tool(delegated(),'web2_tg_send',a),'BAD_INPUT');
   await age();
   await assert.rejects(tool(delegated(),'web2_tg_send',{text:MSG,recipients:['101','999']}),e=>{assert.equal(e.message,'NOT_CONFIRMED');assert.equal(e.detail,'999');return true;});
   assert.equal((await pool.query('select count(*)::int n from public.app_tg_sends')).rows[0].n,0);
   // 남의 작업공간(허용 없음)은 내 후보로도 못 보낸다.
   await refuse(tool(delegated(STRANGER),'web2_tg_send',{text:MSG,recipients:['101']}),'NOT_ALLOWED');
   const r=(await tool(delegated(),'web2_tg_send',{text:MSG,recipients:['102','101']})).result;
   job=r.job_id;
   assert.deepEqual(r.recipients.map(x=>[x.user_id,x.name,x.status]),[['102','가상 이','sending'],['101','가상 일','sending']]);
   await refuse(tool(delegated(),'web2_tg_send',{text:'다른 글',recipients:['103']}),'BUSY');
   const c=await svc('select public.app_tg_send_claim($1) r',[job]);
   assert.equal(c.ok,true);assert.equal(c.text,MSG);assert.equal(c.session_ct,SECRET_SESSION);assert.equal(c.workspace_id,WS_A);
   assert.deepEqual(c.items.map(i=>[i.user_id,i.access_hash]),[['102',null],['101','-9223372036854775808']]);
   await refuse(svc('select public.app_tg_send_claim($1) r',[job]),'NOT_FOUND');
   const [i1,i2]=c.items.map(i=>i.item_id);
   for(const [st,rs,mid] of [['sent','PRIVACY',null],['sent',null,null],['failed','NOPE',null],['failed','STOPPED',null],['skipped','PRIVACY',null],['done',null,null]])
    await refuse(svc('select public.app_tg_send_item_done($1,$2,$3,null,$4) r',[i1,st,rs,mid]),'BAD_INPUT');
   await refuse(svc("select public.app_tg_send_item_done($1,'failed','ERROR','bad detail',null) r",[i1]),'BAD_INPUT');
   await svc("select public.app_tg_send_item_done($1,'failed','PRIVACY','USER_PRIVACY_RESTRICTED',null) r",[i1]);
   await refuse(svc("select public.app_tg_send_item_done($1,'sent',null,null,5) r",[i1]),'NOT_FOUND');
   await refuse(svc("select public.app_tg_send_finish($1,'done',null) r",[job]),'BAD_INPUT');
   await svc("select public.app_tg_send_item_done($1,'sent',null,null,5555) r",[i2]);
   assert.deepEqual(await svc("select public.app_tg_send_finish($1,'done',null) r",[job]),{ok:true,skipped:0});
   await refuse(svc("select public.app_tg_send_finish($1,'done',null) r",[job]),'NOT_FOUND');
   const log=(await pool.query("select * from public.app_mcp_write_log where tool='web2_tg_send'")).rows;
   assert.equal(log.length,1);assert.deepEqual([log[0].target_id,log[0].action,log[0].chars_before,log[0].chars_after],[job,'send',2,MSG.length]);
   await age();
  });
  await t.test('duplicates within 10 minutes, stale jobs expire or are interrupted, stop leaves the rest unsent, lost session stops a claim',async()=>{
   await refuse(tool(delegated(),'web2_tg_send',{text:MSG,recipients:['101']}),'DUPLICATE');
   const r=(await tool(delegated(),'web2_tg_send',{text:MSG,recipients:['101','103']})).result;
   assert.deepEqual(r.recipients.map(x=>[x.user_id,x.status,x.reason]),[['101','skipped','DUPLICATE'],['103','sending',null]]);
   // 2분 안에 잡히지 않은 일: 잡기 거절, 다음 보내기 때 EXPIRED.
   await pool.query("update public.app_tg_sends set created_at=created_at-interval '3 minutes' where id=$1",[r.job_id]);
   await refuse(svc('select public.app_tg_send_claim($1) r',[r.job_id]),'NOT_FOUND');
   await age();
   const r2=(await tool(delegated(),'web2_tg_send',{text:'두 번째 가상 글',recipients:['103','104']})).result;
   const ex=(await pool.query('select status,stop_reason from public.app_tg_sends where id=$1',[r.job_id])).rows[0];
   assert.deepEqual(ex,{status:'expired',stop_reason:'EXPIRED'});
   assert.equal((await pool.query("select reason from public.app_tg_send_items where job_id=$1 and tg_user_id=103",[r.job_id])).rows[0].reason,'EXPIRED');
   // 보내는 중 10분 넘으면 다음 보내기 때 INTERRUPTED(남은 사람 보내지 않음).
   const c2=await svc('select public.app_tg_send_claim($1) r',[r2.job_id]);
   await svc("select public.app_tg_send_item_done($1,'sent',null,null,6001) r",[c2.items[0].item_id]);
   await pool.query("update public.app_tg_sends set claimed_at=claimed_at-interval '11 minutes' where id=$1",[r2.job_id]);
   await age();
   const r3=(await tool(delegated(),'web2_tg_send',{text:'세 번째 가상 글',recipients:['102','104']})).result;
   assert.deepEqual((await pool.query('select status,stop_reason from public.app_tg_sends where id=$1',[r2.job_id])).rows[0],{status:'stopped',stop_reason:'INTERRUPTED'});
   assert.deepEqual((await pool.query('select tg_user_id::text u,status,reason from public.app_tg_send_items where job_id=$1 order by position',[r2.job_id])).rows,
    [{u:'103',status:'sent',reason:null},{u:'104',status:'skipped',reason:'INTERRUPTED'}]);
   // 텔레그램이 막으면 멈춤: 그 사람 실패, 남은 사람 STOPPED.
   const c3=await svc('select public.app_tg_send_claim($1) r',[r3.job_id]);
   await svc("select public.app_tg_send_item_done($1,'failed','TG_BLOCKED','FLOOD_WAIT_30',null) r",[c3.items[0].item_id]);
   await refuse(svc("select public.app_tg_send_finish($1,'stopped','PRIVACY') r",[r3.job_id]),'BAD_INPUT');
   assert.deepEqual(await svc("select public.app_tg_send_finish($1,'stopped','TG_BLOCKED') r",[r3.job_id]),{ok:true,skipped:1});
   assert.deepEqual((await pool.query('select status,reason from public.app_tg_send_items where job_id=$1 order by position',[r3.job_id])).rows,
    [{status:'failed',reason:'TG_BLOCKED'},{status:'skipped',reason:'STOPPED'}]);
   await age();
   // 세션이 끊기면 잡기는 멈춘 일로 끝내고 알린다.
   const r4=(await tool(delegated(),'web2_tg_send',{text:'네 번째 가상 글',recipients:['104']})).result;
   assert.deepEqual(await svc('select public.app_tg_send_session_lost($1) r',[WS_A]),{ok:true,was_on:true});
   assert.deepEqual(await svc('select public.app_tg_send_claim($1) r',[r4.job_id]),{ok:false,reason:'TG_NOT_CONNECTED'});
   assert.deepEqual((await pool.query('select status,stop_reason from public.app_tg_sends where id=$1',[r4.job_id])).rows[0],{status:'stopped',stop_reason:'TG_NOT_CONNECTED'});
   await refuse(tool(delegated(),'web2_tg_send',{text:'다섯 번째',recipients:['104']}),'TG_NOT_CONNECTED');
   await pool.query("update public.app_tg_send_sessions set login_day=login_day-1");
   await svc(`select public.app_tg_send_login_start('${OWNER}') r`);
   await svc(`select public.app_tg_send_login_pending('${OWNER}','pending_code','${SECRET_PENDING}') r`);
   await svc(`select public.app_tg_send_connect('${OWNER}','${SECRET_SESSION}',777,'가상 계정') r`);
   await age();
  });
  await t.test('limits: 50 a Seoul day, candidates older than 60 minutes are not confirmed',async()=>{
   await pool.query(`with j as (insert into public.app_tg_sends(workspace_id,text,text_hash,recipient_count,status,finished_at) values ('${WS_A}','지난 가상 글',repeat('c',64),20,'done',now()) returning id)
     insert into public.app_tg_send_items(job_id,workspace_id,position,tg_user_id,name,status,sent_at,tg_message_id)
     select j.id,'${WS_A}',g,9000+g,'가상',case when g<=17 then 'sent' else 'failed' end,case when g<=17 then now() end,case when g<=17 then g end from j, generate_series(1,20) g;
     update public.app_tg_send_items set reason='ERROR' where status='failed' and reason is null;`);
   await pool.query(`with j as (insert into public.app_tg_sends(workspace_id,text,text_hash,recipient_count,status,finished_at) values ('${WS_A}','지난 가상 글 둘',repeat('d',64),20,'done',now()) returning id)
     insert into public.app_tg_send_items(job_id,workspace_id,position,tg_user_id,name,status,sent_at,tg_message_id) select j.id,'${WS_A}',g,9100+g,'가상','sent',now(),g from j, generate_series(1,20) g`);
   const used=(await pool.query("select count(*)::int n from public.app_tg_send_items i join public.app_tg_sends s on s.id=i.job_id where i.status in ('sent','failed','queued')")).rows[0].n;
   assert.equal(used,40+4); // 앞 시험의 보냄·실패 4명 + 지어낸 40명
   const big=(await tool(delegated(),'web2_tg_recipients_find',{query:'많이'})).result.find_id;
   await svc('select public.app_tg_send_candidates_put($1,$2::jsonb) r',[big,JSON.stringify(Array.from({length:10},(_,i)=>({user_id:String(300+i),name:'가상 '+i})))]);
   await age();
   // 44 + 6 = 50까지는 되고 51부터 거절: 7명이면 DAILY_LIMIT, 아무것도 줄 서지 않음.
   await refuse(tool(delegated(),'web2_tg_send',{text:'많이 보내기',recipients:Array.from({length:7},(_,i)=>String(300+i))}),'DAILY_LIMIT');
   assert.equal((await pool.query("select count(*)::int n from public.app_tg_sends where text='많이 보내기'")).rows[0].n,0);
   await age();
   // 하루 경계는 서울 날짜: 어제 것은 세지 않는다.
   await pool.query("update public.app_tg_sends set created_at=created_at-interval '1 day' where text like '지난 가상 글%'");
   const ok=(await tool(delegated(),'web2_tg_send',{text:'많이 보내기',recipients:Array.from({length:6},(_,i)=>String(300+i))})).result;
   const c=await svc('select public.app_tg_send_claim($1) r',[ok.job_id]);
   for(const it of c.items)await svc("select public.app_tg_send_item_done($1,'sent',null,null,7) r",[it.item_id]);
   await svc("select public.app_tg_send_finish($1,'done',null) r",[ok.job_id]);
   await age();
   await pool.query("update public.app_tg_send_candidates set found_at=now()-interval '61 minutes'");
   await refuse(tool(delegated(),'web2_tg_send',{text:'한 시간 뒤',recipients:['301']}),'NOT_CONFIRMED');
   await age();
  });
  await t.test('records: owner only, 300 chars in lists and full text by id, search, no content in the call log, feature off hides everything',async()=>{
   const long='가'.repeat(350);
   const f=(await tool(delegated(),'web2_tg_recipients_find',{query:'긴 글'})).result.find_id;
   await svc('select public.app_tg_send_candidates_put($1,$2::jsonb) r',[f,JSON.stringify([{user_id:'401',name:'가상 긴글'}])]);
   const r=(await tool(delegated(),'web2_tg_send',{text:long,recipients:['401']})).result;
   assert.equal((await pool.query("select count(*)::int n from public.app_tg_send_candidates where found_at < now()-interval '60 minutes'")).rows[0].n,0); // 60분 지난 후보는 다음 저장 때 지워짐
   await age();
   const list=await tool(delegated(),'web2_tg_sends_list',{});
   assert.equal(list.untrusted_text,true);assert.equal(list.records[0].job_id,r.job_id);assert.equal(list.records[0].text.length,300);assert.equal(list.records[0].text_chars,350);
   const one=await tool(delegated(),'web2_tg_sends_list',{job_id:r.job_id});
   assert.equal(one.records.length,1);assert.equal(one.records[0].text,long);
   assert.deepEqual(one.records[0].recipients.map(x=>[x.user_id,x.name,x.status]),[['401','가상 긴글','queued']]);
   const hit=await tool(delegated(),'web2_tg_sends_list',{query:'회의는 3시'});
   assert.ok(hit.records.length>=1&&hit.records.every(x=>x.text.includes('회의는 3시')));
   assert.deepEqual(hit.records.find(x=>x.job_id===job).recipients.map(x=>[x.user_id,x.status,x.reason,x.detail]),[['102','failed','PRIVACY','USER_PRIVACY_RESTRICTED'],['101','sent',null,null]]);
   await age();
   for(const a of [{job_id:'x'},{job_id:r.job_id,page:1},{page:0},{page:'1'},{from:'2026-13-01'},{from:'2026-12-02',to:'2026-12-01'},{other:1}])
    await refuse(tool(delegated(),'web2_tg_sends_list',a),'BAD_INPUT');
   await refuse(tool(delegated(),'web2_tg_sends_list',{job_id:'24000000-0000-4000-8000-0000000000ff'}),'NOT_FOUND');
   await age();
   // 남의 작업공간: 허용을 켜도 내 기록은 0, 내 일 id로도 NOT_FOUND.
   await allow(WS_B);
   assert.deepEqual((await tool(delegated(STRANGER),'web2_tg_sends_list',{})).records,[]);
   await refuse(tool(delegated(STRANGER),'web2_tg_sends_list',{job_id:job}),'NOT_FOUND');
   assert.equal((await as('authenticated',normal(STRANGER),'select count(*)::int n from public.app_tg_sends'))[0].n,0);
   assert.equal((await as('authenticated',normal(STRANGER),'select count(*)::int n from public.app_tg_send_items'))[0].n,0);
   await refuse(tool(delegated(STRANGER),'web2_tg_send',{text:MSG,recipients:['401']}),'TG_NOT_CONNECTED');
   await disallow(WS_B);
   // 화면(일반 로그인) 주인 읽기, 허용 끄면 0(자료는 남음).
   const mine=(await as('authenticated',normal(),'select count(*)::int n from public.app_tg_sends'))[0].n;
   assert.ok(mine>=5);
   await disallow(WS_A);
   assert.equal((await as('authenticated',normal(),'select count(*)::int n from public.app_tg_sends'))[0].n,0);
   assert.equal((await as('authenticated',normal(),'select count(*)::int n from public.app_tg_send_items'))[0].n,0);
   await refuse(tool(delegated(),'web2_tg_sends_list',{}),'NOT_ALLOWED');
   await refuse(svc('select public.app_tg_send_claim($1) r',[r.job_id]).then(x=>{if(x.ok===false)throw new Error(x.reason);return x;}),'NOT_ALLOWED');
   assert.equal((await pool.query('select count(*)::int n from public.app_tg_sends')).rows[0].n,mine);
   await allow(WS_A);
   // 호출 기록 어디에도 글·이름·암호문이 없다.
   const dump=JSON.stringify((await pool.query('select * from public.app_mcp_write_log')).rows);
   for(const s of [MSG,'가상 일','회의',SECRET_SESSION,'긴 글','많이'])assert.ok(!dump.includes(s),s);
   assert.ok(!JSON.stringify((await pool.query('select * from public.app_mcp_write_before')).rows).includes(MSG));
  });
  await t.test('rollback stops while an allow row, a connected session or send records exist, then returns to the snapshot',async()=>{
   const blocked=async re=>{const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),re);await c.query('rollback');}finally{c.release();}};
   await blocked(/allow row exists/);
   await disallow(WS_A);
   await blocked(/session is connected/);
   await pool.query("update public.app_tg_send_sessions set status='off', session_ct=null, tg_user_id=null, display_name=null, connected_at=null");
   await blocked(/send records exist/);
   await pool.query('delete from public.app_tg_sends');
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.deepEqual(await readOnly(precheck),beforeCheck);
   assert.equal((await pool.query("select count(*)::int n from public.app_mcp_write_log where kind='tg_send'")).rows[0].n,0);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
