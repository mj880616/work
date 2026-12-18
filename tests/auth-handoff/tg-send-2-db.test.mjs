// Fresh local PostgreSQL only. No Supabase, Telegram or production credentials. All data synthetic (가상 이름·지어낸 번호·지어낸 암호문).
// TGSEND2 PR2(20261217140000_tg_send_2_db, 요청 #4636, 설계 docs/design/tg-send-2.md 2·3·4·8.1절) — through the approved DB workflow runner.
// 지킬 것: Claude는 초안만(보내지 않음), 초안 10분·한 번만·해시 세 개, 등급은 서버가(단체방·주소록에 없음·Claude가 24시간 안에 만들거나 고친 줄·6명 넘게·'늘 WORK ON+에서 확인' → strict),
// strict는 대화 확인 거절(NEEDS_APP_CONFIRM)·화면 확인(일반 로그인)만, 화면 함수는 위임 열쇠 거절, 남의 작업공간 초안·주소록은 안 보이고 못 확인,
// 주소록은 RLS·열 권한(access_hash·아이디 못 읽고 못 고침, 새 줄 못 넣음), tg_send 허용이 없으면 도구·표 모두 닫힘, 서버 키 함수는 authenticated 실행 거절,
// 맞추기(one·many·org_only·past_title·none, 붙여 쓴 말·성 한 글자·조직 별칭·지난 직책은 하나여도 되묻기), 호출 기록에 글 없음,
// dry-run 무변화·apply·postcheck·두 번째 apply 거절, 되돌리기는 주소록 줄이 있으면 멈추고 비면 snapshot 그대로.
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
const version='20261217140000',name='tg_send_2_db',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const CLIENT='claude-test-client-0001';
const SECRET_SESSION='SYNTHETICSESSIONCIPHERTEXT0000000000aaaa';
const MSG='가상 공지: 내일 회의는 3시입니다';
const ORG_A2='23000000-0000-4000-8000-0000000000a2';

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
  insert into supabase_migrations.schema_migrations(version, name) values ('20261214100000', 'bargaining_cases'), ('20261214150000', 'mcp_note_folder_id');
  update public.app_suborganizations set name = 'A노조' where id = '${ORG_A}';
  update public.app_suborganizations set name = 'B노조' where id = '${ORG_B}';
  insert into public.app_suborganizations(id, workspace_id, name) values ('${ORG_A2}', '${WS_A}', 'B노조');`;

test('tg send 2 db: plan, dry-run, apply, contacts, resolve, server-enforced draft and confirm, screen-only strict, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'tg-send-2-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  // 1단계(20261215030000_tg_send_db)를 저장소 원문 그대로 먼저 적용한다(운영과 같은 앞 상태).
  await pool.query(await read('supabase/migrations/20261215030000_tg_send_db.sql'));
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
  // 쓰기 묶음 문지기의 1분 10번·하루 100번은 이 시험의 관심이 아니므로 부를 때마다 기록 시각을 하루 뒤로 민다.
  const age=()=>pool.query("update public.app_mcp_write_log set called_at=called_at-interval '25 hours' where called_at > now()-interval '25 hours'");
  const tool=async(claims,n,args={})=>{try{return (await as('authenticated',claims,'select public.app_mcp_write_tool_probe($1,$2::jsonb) as r',[n,JSON.stringify(args)]))[0].r;}finally{await age();}};
  const svc=(sql,params=[])=>as('service_role',null,sql,params).then(r=>r[0]?.r);
  const app=(claims,sql,params=[])=>as('authenticated',claims,sql,params).then(r=>r[0]?.r);
  const refuse=async(p,msg)=>{await assert.rejects(p,e=>{assert.equal(e.message,msg);return true;});};
  const allow=ws=>pool.query(`insert into public.app_operator_features values ('${ws}','tg_send') on conflict do nothing`);
  const connect=ws=>pool.query(`insert into public.app_tg_send_sessions(workspace_id,status,session_ct,tg_user_id,connected_at) values ($1,'connected','${SECRET_SESSION}',777,now())
    on conflict (workspace_id) do update set status='connected',session_ct=excluded.session_ct,tg_user_id=777,connected_at=now(),pending_ct=null,pending_expires_at=null`,[ws]);
  const candidates=(ws,rows)=>pool.query(`insert into public.app_tg_send_candidates(workspace_id,find_id,tg_user_id,access_hash,name,username)
    select $1, gen_random_uuid(), (e->>'u')::bigint, (e->>'h')::bigint, e->>'n', e->>'un' from jsonb_array_elements($2::jsonb) e`,[ws,JSON.stringify(rows)]);
  const finishAll=()=>pool.query("update public.app_tg_send_items set status='sent',sent_at=now(),tg_message_id=1 where status='queued'; update public.app_tg_sends set status='done',finished_at=now() where status in ('queued','sending')");
  await pool.query(`create function public.app_mcp_write_tool_probe(p_tool text, p_args jsonb) returns jsonb language plpgsql security invoker set search_path = '' as $$
    begin if p_tool = any (private.app_mcp_write_ext_tools()) then return private.app_mcp_write_ext(p_tool, p_args); end if;
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED'; end $$;
    revoke all on function public.app_mcp_write_tool_probe(text, jsonb) from public, anon, service_role; grant execute on function public.app_mcp_write_tool_probe(text, jsonb) to authenticated;`);
  // 1단계 보낸 일 하나(옛 줄이 그대로 읽히는지).
  await pool.query(`insert into public.app_tg_sends(id,workspace_id,text,text_hash,recipient_count,status,finished_at) values ('71000000-0000-4000-8000-000000000001','${WS_A}','옛 글',repeat('a',64),1,'done',now());
    insert into public.app_tg_send_items(job_id,workspace_id,position,tg_user_id,name,status,sent_at,tg_message_id) values ('71000000-0000-4000-8000-000000000001','${WS_A}',1,900,'옛 사람','sent',now(),5)`);

  // 앞 단계 기록이 없으면 바꾸지 않고 멈춘다.
  await pool.query("delete from supabase_migrations.schema_migrations where version='20261215030000'");
  {const c=await pool.connect();try{await assert.rejects(c.query(migration),/TG_SEND_2_DB_PREREQUISITE_CHANGED/);await c.query('rollback');}finally{c.release();}}
  await pool.query("insert into supabase_migrations.schema_migrations(version, name) values ('20261215030000', 'tg_send_db')");
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('files: expanded rules, full flow, 33 functions (9 definer), no widening, summary 3 lines',()=>{
   for(const mode of ['apply','dry-run']){const plan=prepareMigration({mode,version,runId:'1',root});assert.equal(plan.rules,'expanded',JSON.stringify(plan.reason||''));assert.equal(plan.flow,'full');assert.equal(plan.functions.length,33);assert.equal(plan.review.definer.length,9);}
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const code=migration.replace(/--[^\n]*/g,'');
   for(const g of [...code.matchAll(/^grant [^;]*;/gim)].map(m=>m[0].replace(/\s+/g,' ')))assert.match(g,/ to (authenticated|service_role);$/,g);
   assert.doesNotMatch(code,/\bto (anon|public)\b|disable row level|alter role|create extension|vault\.|cron\.|rtw_|app_collab_|app_tg_archive|app_feed_items|app_call_|insert into public\.app_operator_features|app_mcp_pre_request/i);
   assert.doesNotMatch(code,/create (temporary |temp )?table [^;]* as |execute\s+format|set_config/i);
   // 화면 확인 함수·화면 함수는 위임 열쇠를 거절하는 줄을 가진다.
   for(const f of ['app_tg_send_app_confirm','app_tg_send_app_cancel','app_tg_send_drafts_open','app_tg_send_always_set']){
    const body=code.slice(code.indexOf('function public.'+f+'('));assert.match(body.slice(0,body.indexOf('$$;')),/client_id', ''\) <> ''/,f);
   }
   assert.equal(summary.trim().split('\n').length,3);
   assert.match(summary,/^무엇이 바뀌나:/m);assert.match(summary,/^잘못되면:/m);assert.match(summary,/^되돌리는 법:/m);
  });
  await t.test('precheck yes; dry-run leaves the catalog; apply passes postcheck; second apply refused; old send rows still read',async()=>{
   assert.deepEqual(beforeCheck.filter(r=>r.value==='아니오').map(r=>r.item),[]);
   const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const ap=await run('apply','9992');assert.equal(ap.ok,true,ap.summary);
   const after=await readOnly(postcheck);
   assert.deepEqual(after.filter(r=>r.value==='아니오').map(r=>r.item),[]);
   for(const k of ['bundle router grants','claim grants'])assert.equal(after.find(r=>r.item===k).value,beforeCheck.find(r=>r.item===k).value,k);
   assert.equal((await run('apply','9993')).ok,false);
   const old=(await pool.query("select i.peer_kind,i.contact_id,s.files from public.app_tg_send_items i join public.app_tg_sends s on s.id=i.job_id")).rows;
   assert.deepEqual(old,[{peer_kind:'user',contact_id:null,files:[]}]);
  });
  await t.test('closed: contacts table, server-only columns, service functions, anon; delegated key cannot use screen functions',async()=>{
   for(const role of ['anon','service_role'])await assert.rejects(as(role,null,'select 1 from public.app_tg_contacts'),{code:'42501'},role);
   await assert.rejects(as('authenticated',normal(),'select access_hash from public.app_tg_contacts'),{code:'42501'});
   await assert.rejects(as('authenticated',normal(),'select * from public.app_tg_contacts'),{code:'42501'});
   await assert.rejects(as('authenticated',normal(),`insert into public.app_tg_contacts(workspace_id,kind,name,peer_kind,peer_id,created_via,trusted_at) values ('${WS_A}','person','가상','user',5,'app',now())`),{code:'42501'});
   await assert.rejects(as('authenticated',normal(),'update public.app_tg_contacts set peer_id=1'),{code:'42501'});
   await assert.rejects(as('authenticated',normal(),'update public.app_tg_contacts set trusted_at=now()'),{code:'42501'});
   await assert.rejects(as('authenticated',normal(),'delete from public.app_tg_contacts'),{code:'42501'});
   for(const sql of ['select public.app_tg_send_draft_open(gen_random_uuid())',`select public.app_tg_send_preview_put(gen_random_uuid(),'{}')`]){
    await assert.rejects(as('authenticated',delegated(),sql),{code:'42501'},sql);
    await assert.rejects(as('authenticated',normal(),sql),{code:'42501'},sql);
    await assert.rejects(as('anon',null,sql),{code:'42501'},sql);
   }
   for(const sql of ['select public.app_tg_send_app_confirm(gen_random_uuid(),repeat(\'a\',64))','select public.app_tg_send_app_cancel(gen_random_uuid())','select public.app_tg_send_drafts_open()','select public.app_tg_send_always_set(true)'])
    await assert.rejects(as('anon',null,sql),{code:'42501'},sql);
   await refuse(app(delegated(),"select public.app_tg_send_app_confirm(gen_random_uuid(),repeat('a',64)) r"),'NOT_ALLOWED');
   await refuse(app(delegated(),'select public.app_tg_send_app_cancel(gen_random_uuid()) r'),'NOT_ALLOWED');
   await refuse(app(delegated(),'select public.app_tg_send_always_set(false) r'),'NOT_ALLOWED');
   assert.deepEqual(await app(delegated(),'select public.app_tg_send_drafts_open() r'),{allowed:false});
   // 안쪽 확인 함수를 직접 불러도 자리와 열쇠가 맞아야 한다(위임 열쇠로 app 자리 거절, 일반 로그인으로 chat 자리 거절).
   await refuse(app(delegated(),`select private.app_tg_send_confirm_core('${WS_A}',gen_random_uuid(),repeat('a',64),'app') r`),'NOT_ALLOWED');
   await refuse(app(normal(),`select private.app_tg_send_confirm_core('${WS_A}',gen_random_uuid(),repeat('a',64),'chat') r`),'NOT_ALLOWED');
   await refuse(app(normal(),`select private.app_tg_send_prepare_core('${WS_A}','x','[]') r`),'NOT_ALLOWED');
  });
  await t.test('allow table: without tg_send every new tool is NOT_ALLOWED, contacts and drafts are invisible, nothing logged',async()=>{
   const n0=(await pool.query('select count(*)::int n from public.app_mcp_write_log')).rows[0].n;
   for(const [n,a] of [['web2_tg_contacts_resolve',{query:'가상'}],['web2_tg_contact_save',{candidate_user_id:'101'}],['web2_tg_contact_trash',{id:ORG_A,base_version:'2026-12-17T00:00:00Z'}],
     ['web2_tg_send_prepare',{text:MSG,to:[{candidate_user_id:'101'}]}],['web2_tg_send_confirm',{draft_id:ORG_A,content_hash:'a'.repeat(64)}],['web2_tg_send_cancel',{draft_id:ORG_A}]])await refuse(tool(delegated(),n,a),'NOT_ALLOWED');
   assert.equal((await pool.query('select count(*)::int n from public.app_mcp_write_log')).rows[0].n,n0);
   assert.deepEqual(await app(normal(),'select public.app_tg_send_drafts_open() r'),{allowed:false});
   await refuse(app(normal(),'select public.app_tg_send_always_set(true) r'),'NOT_ALLOWED');
   await allow(WS_A);
   // 일반 로그인 열쇠는 쓰기 묶음 자체가 닫힘(기존 문지기).
   await refuse(tool(normal(),'web2_tg_contacts_resolve',{query:'가상'}),'NOT_ALLOWED');
   // 연결이 없으면 초안은 TG_NOT_CONNECTED, 맞추기는 된다.
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:MSG,to:[{candidate_user_id:'101'}]}),'TG_NOT_CONNECTED');
   assert.equal((await tool(delegated(),'web2_tg_contacts_resolve',{query:'가상'})).result,'none');
   await connect(WS_A);
  });

  let HONG,HONG2,PARK,KIM;
  await t.test('contacts: only from a candidate found within 60 minutes; Claude-made rows are new for 24 hours; versions; org alias rows; trash',async()=>{
   await refuse(tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'101',name:'홍길동'}),'NOT_CONFIRMED');
   await candidates(WS_A,[{u:101,h:-5001,n:'Hong GD',un:'hong_gd1'},{u:102,h:5002,n:'홍길순'},{u:103,h:5003,n:'박가상'},{u:104,h:5004,n:'김가상'},{u:105,h:5005,n:'처음사람'}]);
   const r=await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'101',name:'홍길동',aliases:['길동 선배'],roles:[{org:'A노조',title:'위원장'}]});
   assert.equal(r.result.action,'create');HONG=r.result.contact.contact_id;
   assert.equal(r.result.contact.trusted,false);assert.equal(r.result.contact.id_tail,'101');assert.deepEqual(r.result.contact.roles,[{org:'A노조',title:'위원장',past:false,until:null}]);
   assert.equal('access_hash' in r.result.contact,false);
   assert.equal((await pool.query('select access_hash::text h from public.app_tg_contacts where id=$1',[HONG])).rows[0].h,'-5001');
   await refuse(tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'101'}),'EXISTS');
   await refuse(tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'102',roles:[{org:'없는노조',title:'위원장'}]}),'NOT_FOUND');
   await refuse(tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'102',aliases:['x']}),'BAD_INPUT');
   await refuse(tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'102',peer_id:'5'}),'BAD_INPUT');
   HONG2=(await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'102',name:'홍길순',roles:[{org:ORG_A2,title:'사무국장'}]})).result.contact.contact_id;
   PARK=(await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'103',name:'박가상',roles:[{org:'B노조',title:'위원장',until:'2025-12-31'},{org:'B노조',title:'고문'}]})).result.contact.contact_id;
   KIM=(await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'104',name:'김가상',roles:[{org:'A노조',title:'위원장',since:'2020-01-01',until:'2025-06-30'}]})).result.contact.contact_id;
   const org=await tool(delegated(),'web2_tg_contact_save',{kind:'org',organization:'A노조',aliases:['에이']});
   assert.equal(org.result.contact.org,'A노조');
   await refuse(tool(delegated(),'web2_tg_contact_save',{kind:'org',organization:'A노조',aliases:['또또']}),'EXISTS');
   // 판 확인: 옛 판이면 CHANGED, 맞으면 고침. 화면(일반 로그인)은 열 권한으로 바로 고친다.
   const v1=(await pool.query('select updated_at::text v from public.app_tg_contacts where id=$1',[HONG])).rows[0].v;
   await refuse(tool(delegated(),'web2_tg_contact_save',{id:HONG,base_version:'2020-01-01T00:00:00Z',aliases:['길동 선배','홍 선배']}),'CHANGED');
   const ed=await tool(delegated(),'web2_tg_contact_save',{id:HONG,base_version:v1,aliases:['길동 선배','홍 선배']});
   assert.deepEqual(ed.result.contact.aliases,['길동 선배','홍 선배']);
   assert.equal((await pool.query("select count(*)::int n from public.app_mcp_write_before b join public.app_mcp_write_log l on l.id=b.log_id where l.tool='web2_tg_contact_save'")).rows[0].n,1);
   await app(normal(),"update public.app_tg_contacts set aliases=array['길동 선배','홍 선배','길동이'] where id=$1",[HONG]);
   assert.deepEqual((await pool.query('select aliases from public.app_tg_contacts where id=$1',[HONG])).rows[0].aliases,['길동 선배','홍 선배','길동이']);
   await assert.rejects(app(normal(),"update public.app_tg_contacts set aliases=array['x'] where id=$1",[HONG]),{code:'23514'});
   // 남의 작업공간: 안 보이고 못 고침.
   assert.deepEqual(await as('authenticated',normal(STRANGER),'select id from public.app_tg_contacts'),[]);
   await allow(WS_B);
   assert.deepEqual(await as('authenticated',normal(STRANGER),'select id from public.app_tg_contacts'),[]);
   assert.deepEqual(await as('authenticated',normal(STRANGER),"update public.app_tg_contacts set name='바꿈' returning id"),[]);
   await refuse(tool(delegated(STRANGER),'web2_tg_contact_save',{id:HONG,base_version:v1,name:'바꿈'}),'NOT_FOUND');
   // 휴지통·되살리기(같은 후보로 다시 넣으면 되살림).
   const tmp=(await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'105',name:'처음사람'})).result.contact;
   await refuse(tool(delegated(),'web2_tg_contact_trash',{id:tmp.contact_id,base_version:'2020-01-01T00:00:00Z'}),'CHANGED');
   await tool(delegated(),'web2_tg_contact_trash',{id:tmp.contact_id,base_version:tmp.version});
   assert.notEqual((await pool.query('select deleted_at from public.app_tg_contacts where id=$1',[tmp.contact_id])).rows[0].deleted_at,null);
   const back=await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'105',name:'처음사람'});
   assert.equal(back.result.contact.contact_id,tmp.contact_id);
   await pool.query('update public.app_tg_contacts set deleted_at=now() where id=$1',[tmp.contact_id]);
  });
  await t.test('resolve: one, many, org_only, past_title (never auto-picked), glued words, surname, org alias, none',async()=>{
   const R=async q=>{const r=await tool(delegated(),'web2_tg_contacts_resolve',{query:q});assert.equal(r.untrusted_text,true);return [r.result,r.candidates.map(c=>c.name),r];};
   assert.deepEqual((await R('A노조 위원장')).slice(0,2),['one',['홍길동']]);
   assert.deepEqual((await R('A노조위원장에게')).slice(0,2),['one',['홍길동']]);
   assert.deepEqual((await R('A 위원장')).slice(0,2),['one',['홍길동']]);
   assert.deepEqual((await R('에이 위원장님')).slice(0,2),['one',['홍길동']]);
   assert.deepEqual((await R('홍 위원장')).slice(0,2),['one',['홍길동']]);
   assert.deepEqual((await R('길동 선배한테')).slice(0,2),['one',['홍길동']]);
   const [m,names]=await R('홍');assert.equal(m,'many');assert.deepEqual(names.sort(),['홍길동','홍길순']);
   const [o,onames,or]=await R('A노조');assert.equal(o,'org_only');assert.deepEqual(onames,['홍길동']);assert.deepEqual(or.orgs,['A노조']);
   // B노조 위원장은 지난 직책(박가상)뿐 → 하나여도 past_title. 박가상의 지금 직책(B노조 고문)으로 부르면 one.
   const [p,pnames,pr]=await R('B노조 위원장');assert.equal(p,'past_title');assert.deepEqual(pnames,['박가상']);assert.deepEqual(pr.current_holders,[]);
   assert.equal(pr.candidates[0].roles.find(x=>x.title==='위원장').past,true);
   assert.deepEqual((await R('B노조 고문')).slice(0,2),['one',['박가상']]);
   // A노조 위원장으로 불렀을 때 김가상(지난 위원장)은 지금 위원장 홍길동이 있으니 끼지 않는다. 김가상만 부르면 이름으로 one.
   assert.deepEqual((await R('김가상')).slice(0,2),['one',['김가상']]);
   // 조직+직책은 같은 직책 항목에서: 홍길순은 B노조(작업공간 A) 사무국장 → 'A노조 사무국장'에 안 걸림.
   assert.deepEqual((await R('A노조 사무국장')).slice(0,2),['none',[]]);
   assert.deepEqual((await R('없는사람')).slice(0,2),['none',[]]);
   await refuse(tool(delegated(),'web2_tg_contacts_resolve',{query:'줄\n바꿈'}),'BAD_INPUT');
   // 남의 작업공간에서는 내 주소록이 안 걸린다.
   assert.equal((await tool(delegated(STRANGER),'web2_tg_contacts_resolve',{query:'홍길동'})).result,'none');
   // 호출 기록에 부른 말·이름이 없다(글자 수·후보 수만).
   const logs=(await pool.query("select row_to_json(l)::text j from public.app_mcp_write_log l where tool='web2_tg_contacts_resolve'")).rows.map(r=>r.j).join('');
   assert.doesNotMatch(logs,/홍|위원장|노조/);
  });

  await t.test('draft: Claude-made contacts are strict; chat confirm refused; only the screen (normal login) confirms; claim uses the contact access_hash',async()=>{
   const d=(await tool(delegated(),'web2_tg_send_prepare',{text:MSG,to:[{contact_id:HONG}]})).result;
   assert.equal(d.action,'prepare');assert.equal(d.confirm_level,'strict');assert.match(d.content_hash,/^[0-9a-f]{64}$/);
   assert.match(d.preview_text,/텔레그램에서는 이렇게 보입니다/);assert.match(d.preview_text,/홍길동 · A노조 위원장/);assert.match(d.preview_text,/…101\)/);
   assert.match(d.preview_text,/주소록 새 줄/);assert.match(d.preview_text,new RegExp(MSG));assert.match(d.preview_text,/WORK ON\+/);
   assert.equal((await pool.query("select count(*)::int n from public.app_tg_sends where status='queued'")).rows[0].n,0);
   await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d.draft_id,content_hash:d.content_hash}),'NEEDS_APP_CONFIRM');
   // 확인 칸: 내 것만, 남의 일반 로그인은 못 보고 못 누름.
   const open=await app(normal(),'select public.app_tg_send_drafts_open() r');
   assert.equal(open.allowed,true);assert.equal(open.drafts.length,1);assert.equal(open.drafts[0].draft_id,d.draft_id);assert.equal(open.always_app,false);
   assert.deepEqual((await app(normal(STRANGER),'select public.app_tg_send_drafts_open() r')).drafts,[]);
   await refuse(app(normal(STRANGER),'select public.app_tg_send_app_confirm($1,$2) r',[d.draft_id,d.content_hash]),'TG_NOT_CONNECTED');
   await connect(WS_B);
   await refuse(app(normal(STRANGER),'select public.app_tg_send_app_confirm($1,$2) r',[d.draft_id,d.content_hash]),'NOT_FOUND');
   await refuse(app(normal(),'select public.app_tg_send_app_confirm($1,$2) r',[d.draft_id,'b'.repeat(64)]),'CHANGED');
   // Edge 몫: 초안 받는 곳 확인 자료·미리 보기 채움(서버 키만).
   const dopen=await svc('select public.app_tg_send_draft_open($1) r',[d.draft_id]);
   assert.equal(dopen.workspace_id,WS_A);assert.equal(dopen.items[0].access_hash,'-5001');assert.equal(dopen.items[0].peer_kind,'user');
   const pv=await svc('select public.app_tg_send_preview_put($1,$2::jsonb) r',[d.draft_id,JSON.stringify({recipients:[{item_id:dopen.items[0].item_id,tg_name:'Hong\u200b GD'}],notified:true})]);
   assert.match(pv.preview_text,/텔레그램: Hong GD/);
   await refuse(svc('select public.app_tg_send_preview_put($1,$2::jsonb) r',[d.draft_id,JSON.stringify({text:'바꿈'})]),'BAD_INPUT');
   const ok=await app(normal(),'select public.app_tg_send_app_confirm($1,$2) r',[d.draft_id,d.content_hash]);
   assert.equal(ok.ok,true);assert.equal(ok.confirm_via,'app');
   await refuse(app(normal(),'select public.app_tg_send_app_confirm($1,$2) r',[d.draft_id,d.content_hash]),'DRAFT_USED');
   const row=(await pool.query('select status,confirm_via,confirmed_at is not null c,drafted_at is not null dr from public.app_tg_sends where id=$1',[d.draft_id])).rows[0];
   assert.deepEqual(row,{status:'queued',confirm_via:'app',c:true,dr:true});
   const cl=await svc('select public.app_tg_send_claim($1) r',[d.draft_id]);
   assert.equal(cl.ok,true);assert.equal(cl.items[0].access_hash,'-5001');assert.equal(cl.items[0].peer_kind,'user');
   assert.equal((await pool.query('select send_count from public.app_tg_contacts where id=$1',[HONG])).rows[0].send_count,1);
   await finishAll();
  });
  await t.test('draft: trusted contacts up to 5 are normal; hash checked; one use; 10 minutes; one open draft; cancel; duplicates; Claude edits make a row new again',async()=>{
   await pool.query("update public.app_tg_contacts set trusted_at=now()-interval '1 minute'");
   const T=(await pool.query('select peer_id::text p from public.app_tg_contacts where id=$1',[HONG])).rows[0].p;
   const d=(await tool(delegated(),'web2_tg_send_prepare',{text:'가상 알림 둘',to:[{contact_id:HONG},{contact_id:HONG2}]})).result;
   assert.equal(d.confirm_level,'normal');assert.match(d.preview_text,/대화에서|"예"/);
   await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d.draft_id,content_hash:'c'.repeat(64)}),'CHANGED');
   // 저장된 줄이 몰래 바뀌면(다시 계산한 해시가 다름) 거절.
   await pool.query("update public.app_tg_sends set text='몰래 바꿈' where id=$1",[d.draft_id]);
   await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d.draft_id,content_hash:d.content_hash}),'CHANGED');
   await pool.query("update public.app_tg_sends set text='가상 알림 둘' where id=$1",[d.draft_id]);
   const c=(await tool(delegated(),'web2_tg_send_confirm',{draft_id:d.draft_id,content_hash:d.content_hash})).result;
   assert.equal(c.action,'confirm');assert.equal(c.recipients.length,2);
   await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d.draft_id,content_hash:d.content_hash}),'DRAFT_USED');
   assert.equal((await pool.query('select confirm_via from public.app_tg_sends where id=$1',[d.draft_id])).rows[0].confirm_via,'chat');
   // 보내는 중이면 다음 확인은 BUSY(초안은 그대로 남음).
   const d2=(await tool(delegated(),'web2_tg_send_prepare',{text:'가상 알림 셋',to:[{contact_id:HONG}]})).result;
   await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d2.draft_id,content_hash:d2.content_hash}),'BUSY');
   await finishAll();
   // 같은 글을 10분 안에 같은 사람에게: 모두 겹치면 초안을 만들지 않는다.
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'가상 알림 둘',to:[{contact_id:HONG}]}),'DUPLICATE');
   // 새 초안이 옛 초안을 안 보냄으로.
   const d3=(await tool(delegated(),'web2_tg_send_prepare',{text:'가상 알림 넷',to:[{contact_id:HONG}]})).result;
   assert.equal((await pool.query('select status from public.app_tg_sends where id=$1',[d2.draft_id])).rows[0].status,'cancelled');
   await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d2.draft_id,content_hash:d2.content_hash}),'DRAFT_CANCELLED');
   // 10분 지남.
   await pool.query("update public.app_tg_sends set draft_expires_at=now()-interval '1 second' where id=$1",[d3.draft_id]);
   await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d3.draft_id,content_hash:d3.content_hash}),'DRAFT_EXPIRED');
   await refuse(svc('select public.app_tg_send_draft_open($1) r',[d3.draft_id]),'NOT_FOUND');
   // 안 보냄.
   const d4=(await tool(delegated(),'web2_tg_send_prepare',{text:'가상 알림 다섯',to:[{candidate_user_id:T}]})).result;
   assert.equal(d4.recipients[0].contact_id,HONG,'후보로 불러도 주소록 줄이면 그 줄로');
   await tool(delegated(),'web2_tg_send_cancel',{draft_id:d4.draft_id});
   assert.deepEqual((await pool.query("select distinct status,reason from public.app_tg_send_items where job_id=$1",[d4.draft_id])).rows,[{status:'skipped',reason:'CANCELLED'}]);
   await refuse(tool(delegated(STRANGER),'web2_tg_send_cancel',{draft_id:d4.draft_id}),'NOT_FOUND');
   // Claude가 별칭을 바꾸면 그 줄은 다시 24시간 '새 줄' → 엄격.
   const v=(await tool(delegated(),'web2_tg_contacts_resolve',{query:'홍길순'})).candidates[0].version;
   await tool(delegated(),'web2_tg_contact_save',{id:HONG2,base_version:v,aliases:['길순 언니']});
   assert.equal((await tool(delegated(),'web2_tg_send_prepare',{text:'가상 알림 여섯',to:[{contact_id:HONG2}]})).result.confirm_level,'strict');
   // 화면에서 사람이 고친 것은 등급을 바꾸지 않는다.
   await app(normal(),"update public.app_tg_contacts set aliases=array['길동 선배'] where id=$1",[HONG]);
   assert.equal((await tool(delegated(),'web2_tg_send_prepare',{text:'가상 알림 일곱',to:[{contact_id:HONG}]})).result.confirm_level,'normal');
  });
  await t.test('levels: first-time candidates, more than 5, always-app setting (screen only) are strict; unknown recipients NOT_CONFIRMED; groups alone',async()=>{
   await candidates(WS_A,Array.from({length:7},(_,i)=>({u:201+i,h:6000+i,n:'가상 '+i})));
   assert.equal((await tool(delegated(),'web2_tg_send_prepare',{text:'처음 보내는 사람',to:[{candidate_user_id:'201'}]})).result.confirm_level,'strict');
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'모르는 사람',to:[{candidate_user_id:'999'}]}),'NOT_CONFIRMED');
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'남의 줄',to:[{contact_id:'23000000-0000-4000-8000-0000000000ff'}]}),'NOT_CONFIRMED');
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'겹침',to:[{contact_id:HONG},{contact_id:HONG}]}),'BAD_INPUT');
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'모양',to:[{contact_id:HONG,candidate_user_id:'201'}]}),'BAD_INPUT');
   // 여섯 명(모두 주소록·믿는 줄이어도) → 엄격.
   for(let i=0;i<4;i++){const s=await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:String(201+i),name:'가상'+i});void s;}
   await pool.query("update public.app_tg_contacts set trusted_at=now()-interval '1 minute'");
   const ids=(await pool.query("select id from public.app_tg_contacts where deleted_at is null and kind='person' order by created_at limit 6")).rows.map(r=>({contact_id:r.id}));
   assert.equal(ids.length,6);
   assert.equal((await tool(delegated(),'web2_tg_send_prepare',{text:'여섯 명',to:ids})).result.confirm_level,'strict');
   assert.equal((await tool(delegated(),'web2_tg_send_prepare',{text:'다섯 명',to:ids.slice(0,5)})).result.confirm_level,'normal');
   // '늘 WORK ON+에서 확인': 사람만 켠다. 켜면 보통 초안도 대화 확인 거절.
   const d=(await tool(delegated(),'web2_tg_send_prepare',{text:'한 명',to:[{contact_id:HONG}]})).result;
   assert.deepEqual(await app(normal(),'select public.app_tg_send_always_set(true) r'),{ok:true,always_app:true});
   await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d.draft_id,content_hash:d.content_hash}),'NEEDS_APP_CONFIRM');
   assert.equal((await tool(delegated(),'web2_tg_send_prepare',{text:'한 명 다시',to:[{contact_id:HONG}]})).result.confirm_level,'strict');
   assert.equal((await app(normal(),'select public.app_tg_send_drafts_open() r')).always_app,true);
   await app(normal(),'select public.app_tg_send_always_set(false) r');
   assert.equal((await pool.query("select status from public.app_tg_send_sessions where workspace_id=$1",[WS_A])).rows[0].status,'connected');
   // 단체방 줄(서버 키로만 생김 — 여기서는 시험용으로 직접): 늘 엄격, 사람과 섞으면 BAD_INPUT.
   const g=(await pool.query(`insert into public.app_tg_contacts(workspace_id,kind,name,peer_kind,peer_id,access_hash,created_via,trusted_at,member_count) values ('${WS_A}','group','가상지부 간부방','channel',880,77,'app',now()-interval '2 days',31) returning id`)).rows[0].id;
   const gd=(await tool(delegated(),'web2_tg_send_prepare',{text:'단체방 공지',to:[{contact_id:g}]})).result;
   assert.equal(gd.confirm_level,'strict');assert.match(gd.preview_text,/\[단체방\] 가상지부 간부방/);
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'섞음',to:[{contact_id:g},{contact_id:HONG}]}),'BAD_INPUT');
  });
  await t.test('daily limits still hold for drafts and confirms (50 a Seoul day); log rows carry no text',async()=>{
   await finishAll();
   const today="s.created_at >= ((now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul'";
   const n=(await pool.query(`select count(*)::int n from public.app_tg_send_items i join public.app_tg_sends s on s.id=i.job_id where s.workspace_id=$1 and i.status in ('queued','sent','failed') and ${today}`,[WS_A])).rows[0].n;
   // 남은 칸이 2가 되게 오늘 보낸 줄을 채운다(가짜).
   const fill=48-n;assert.ok(fill>0&&fill<=60,String(n));
   for(const [k,size] of [[2,Math.min(20,fill)],[3,Math.min(20,Math.max(0,fill-20))],[4,Math.max(0,fill-40)]]){if(!size)continue;
    await pool.query(`insert into public.app_tg_sends(id,workspace_id,text,text_hash,recipient_count,status,finished_at) values ('71000000-0000-4000-8000-00000000000${k}','${WS_A}','채움',repeat('b',64),${size},'done',now())`);
    await pool.query(`insert into public.app_tg_send_items(job_id,workspace_id,position,tg_user_id,name,status,sent_at,tg_message_id)
      select '71000000-0000-4000-8000-00000000000${k}','${WS_A}',g,${k}000+g,'가상','sent',now(),g from generate_series(1,${size}) g`);
   }
   await pool.query("update public.app_tg_send_sessions set always_app=false");
   const ids=(await pool.query("select id from public.app_tg_contacts where deleted_at is null and kind='person' order by created_at limit 3")).rows.map(r=>({contact_id:r.id}));
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'넘침',to:ids}),'DAILY_LIMIT');
   const d=(await tool(delegated(),'web2_tg_send_prepare',{text:'딱 맞음',to:ids.slice(0,2)})).result;
   // 초안 뒤에 다른 일이 하루 칸을 채우면 확인 때 다시 막힌다.
   await pool.query(`insert into public.app_tg_sends(id,workspace_id,text,text_hash,recipient_count,status,finished_at) values ('71000000-0000-4000-8000-000000000009','${WS_A}','채움2',repeat('d',64),1,'done',now());
     insert into public.app_tg_send_items(job_id,workspace_id,position,tg_user_id,name,status,sent_at,tg_message_id) values ('71000000-0000-4000-8000-000000000009','${WS_A}',1,9999,'가상','sent',now(),1)`);
   if(d.confirm_level==='normal')await refuse(tool(delegated(),'web2_tg_send_confirm',{draft_id:d.draft_id,content_hash:d.content_hash}),'DAILY_LIMIT');
   else await refuse(app(normal(),'select public.app_tg_send_app_confirm($1,$2) r',[d.draft_id,d.content_hash]),'DAILY_LIMIT');
   const logs=(await pool.query("select row_to_json(l)::text j from public.app_mcp_write_log l where tool like 'web2_tg_%'")).rows.map(r=>r.j).join('');
   assert.doesNotMatch(logs,/가상 알림|가상 공지|단체방 공지|홍길동|딱 맞음/);
  });
  await t.test('rollback stops while contacts exist, then returns to the snapshot (drafts expire, old send rows stay)',async()=>{
   const blocked=async re=>{const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),re);await c.query('rollback');}finally{c.release();}};
   await blocked(/TG_SEND_2_DB_ROLLBACK_BLOCKED: contacts exist/);
   await pool.query('update public.app_tg_send_items set contact_id=null');
   await pool.query('delete from public.app_tg_contacts');
   await blocked(/TG_SEND_2_DB_ROLLBACK_BLOCKED: group send records exist/);
   await pool.query("delete from public.app_tg_sends s where exists (select 1 from public.app_tg_send_items i where i.job_id=s.id and i.peer_kind<>'user')");
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal((await pool.query("select count(*)::int n from public.app_tg_sends where status not in ('queued','sending','done','stopped','expired')")).rows[0].n,0);
   assert.equal((await pool.query("select count(*)::int n from public.app_tg_sends where id='71000000-0000-4000-8000-000000000001'")).rows[0].n,1);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
