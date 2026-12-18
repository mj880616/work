// Fresh local PostgreSQL only. No Supabase, Telegram or production credentials. All data synthetic (가상 이름·지어낸 번호·지어낸 암호문).
// TGSEND2-FILE(20261218190000_tg_send_files_db, 요청 #4636, 설계 docs/design/tg-send-2.md 5절) — through the approved DB workflow runner.
// 지킬 것: Claude 입력은 첨부 개수만(이름·크기·md5는 서버 키로만 한 번), 안 채워진 초안은 확인 거절, 채우면 해시가 바뀌고 몰래 바뀌면 CHANGED,
// 글 없이 파일만 됨(파일도 글도 없으면 안 됨), 같은 파일·같은 사람 10분 중복은 파일까지 보고, 하루 50통은 실제 통 수로, 남의 작업공간 사본 id는 안 나옴,
// 글만 보내기는 그대로, dry-run 무변화·apply·postcheck, 되돌리기는 첨부 기록이 있으면 멈추고 없으면 snapshot 그대로.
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
const version='20261218190000',name='tg_send_files_db',stem=version+'_'+name;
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

test('tg send files db: plan, dry-run, apply, files filled once by the server key, hash, duplicates, units, rollback',{timeout:300000},async t=>{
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
  await pool.query(await read('supabase/migrations/20261217140000_tg_send_2_db.sql'));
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
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  const F=(n,o={})=>({src:'drive',id:'file-'+n,name:'가상 자료 '+n+'.pdf',size:1258291,mime:'application/pdf',md5:String(n).repeat(32).slice(0,32),modified:'2026-12-18T01:02:03.456Z',as:'file',...o});
  const put=(id,files)=>svc('select public.app_tg_send_files_put($1,$2::jsonb) r',[id,JSON.stringify(files)]);
  const prep=async args=>(await tool(delegated(),'web2_tg_send_prepare',args)).result;
  const confirm=d=>tool(delegated(),'web2_tg_send_confirm',{draft_id:d.draft_id,content_hash:d.content_hash});
  let A,B;

  await t.test('files: expanded rules, full flow, no widening, summary 3 lines; before apply files stay locked',async()=>{
   for(const mode of ['apply','dry-run']){const plan=prepareMigration({mode,version,runId:'1',root});assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');assert.equal(plan.functions.length,12);}
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const code=migration.replace(/--[^\n]*/g,'');
   for(const g of [...code.matchAll(/^grant [^;]*;/gim)].map(m=>m[0].replace(/\s+/g,' ')))assert.match(g,/ to (authenticated|service_role);$/,g);
   assert.doesNotMatch(code,/\bto (anon|public)\b|disable row level|(create|alter|drop) policy|alter role|create extension|vault\.|cron\.|rtw_|app_collab_|app_tg_archive|app_feed_items/i);
   assert.equal(summary.trim().split('\n').length,3);
   await allow(WS_A);await connect(WS_A);await allow(WS_B);await connect(WS_B);
   await candidates(WS_A,[{u:101,h:-5001,n:'홍길동'},{u:102,h:5002,n:'김가상'}]);await candidates(WS_B,[{u:301,h:1,n:'남의 사람'}]);
   A=(await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'101',name:'홍길동'})).result.contact.contact_id;
   B=(await tool(delegated(),'web2_tg_contact_save',{candidate_user_id:'102',name:'김가상'})).result.contact.contact_id;
   await pool.query("update public.app_tg_contacts set trusted_at=now()-interval '1 minute'");
   // 고치기 전: 첨부 개수를 받지 않는다.
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'가상',to:[{contact_id:A}],file_count:1}),'BAD_INPUT');
  });
  await t.test('precheck yes; dry-run leaves the catalog; apply passes postcheck; grants unchanged; second apply refused',async()=>{
   assert.deepEqual(beforeCheck.filter(r=>r.value==='아니오').map(r=>r.item),[]);
   const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const ap=await run('apply','9992');assert.equal(ap.ok,true,ap.summary);
   const after=await readOnly(postcheck);
   assert.deepEqual(after.filter(r=>r.value==='아니오').map(r=>r.item),[]);
   for(const r of beforeCheck.filter(r=>/grants$/.test(r.item)))assert.equal(after.find(x=>x.item===r.item).value,r.value,r.item);
   assert.equal((await run('apply','9993')).ok,false);
  });
  await t.test('text only is unchanged: draft, confirm, claim without files',async()=>{
   const d=await prep({text:'글만',to:[{contact_id:A}]});
   assert.equal(d.confirm_level,'normal');assert.doesNotMatch(d.preview_text,/📎|🖼/);
   assert.equal((await confirm(d)).result.action,'confirm');
   const c=await svc('select public.app_tg_send_claim($1) r',[d.draft_id]);assert.deepEqual(c.files,[]);assert.equal(c.text,'글만');
   await finishAll();
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'글만',to:[{contact_id:A}]}),'DUPLICATE');
   await refuse(tool(delegated(),'web2_tg_send_prepare',{to:[{contact_id:A}]}),'BAD_INPUT');
   for(const n of [0,11,1.5,'1'])await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'개수',to:[{contact_id:A}],file_count:n}),'BAD_INPUT');
   await refuse(tool(delegated(),'web2_tg_send_prepare',{text:'목록',to:[{contact_id:A}],files:[F(1)]}),'BAD_INPUT');
  });
  await t.test('files only: pending draft cannot be confirmed; only the server key fills once; hash covers files; claim gives them',async()=>{
   // 같은 글을 방금 보냈어도 첨부가 붙으면 다른 보내기다(초안 때 막지 않음).
   const same=await prep({text:'글만',to:[{contact_id:A}],file_count:1});assert.match(same.preview_text,/파일 확인 전/);
   const d=await prep({to:[{contact_id:A}],file_count:2});
   assert.match(d.preview_text,/글 없이 파일만/);
   await refuse(confirm(d),'BAD_INPUT');
   // 표도 막는다: 안 채워진 첨부로는 줄 설 수 없다.
   await assert.rejects(pool.query("update public.app_tg_sends set status='queued' where id=$1",[d.draft_id]),{code:'23514'});
   for(const who of [delegated(),normal()])await assert.rejects(as('authenticated',who,'select public.app_tg_send_files_put($1,$2::jsonb)',[d.draft_id,'[]']),{code:'42501'});
   await assert.rejects(as('anon',null,'select public.app_tg_send_files_put($1,$2::jsonb)',[d.draft_id,'[]']),{code:'42501'});
   for(const bad of [[F(1)],[F(1),F(2),F(3)],[F(1),{pending:true}],[F(1),F(2,{md5:'x'})],[F(1),F(2,{size:0})],[F(1),F(2,{name:'줄\n바꿈'})],[F(1),F(2,{src:'other'})],[F(1),F(2,{link:'x'})],[F(1),F(2,{gone:true})],[F(1),F(2,{id:'../x'})],[F(1),'x'],{}])
    await refuse(put(d.draft_id,bad),'BAD_INPUT');
   const p=await put(d.draft_id,[F(1),F(2,{name:'사진\u202egpj.png',as:'photo',mime:'image/png',size:2048})]);
   assert.notEqual(p.content_hash,d.content_hash);assert.match(p.content_hash,/^[0-9a-f]{64}$/);
   assert.match(p.preview_text,/📎 가상 자료 1\.pdf · 1\.2 MB \(파일\)/);assert.match(p.preview_text,/🖼 사진gpj\.png · 2 KB \(사진\)/);
   await refuse(put(d.draft_id,[F(3),F(4)]),'BAD_INPUT');
   await refuse(confirm(d),'CHANGED');
   const ok={draft_id:d.draft_id,content_hash:p.content_hash};
   await pool.query("update public.app_tg_sends set files=jsonb_set(files,'{0,md5}',to_jsonb(repeat('f',32))) where id=$1",[d.draft_id]);
   await refuse(confirm(ok),'CHANGED');
   await pool.query("update public.app_tg_sends set files=jsonb_set(files,'{0,md5}',to_jsonb(repeat('1',32))) where id=$1",[d.draft_id]);
   assert.equal((await confirm(ok)).result.action,'confirm');
   await refuse(confirm(ok),'DRAFT_USED');
   const c=await svc('select public.app_tg_send_claim($1) r',[d.draft_id]);
   assert.equal(c.files.length,2);assert.equal(c.files[0].id,'file-1');assert.equal(c.text,'');
   await finishAll();
   const l=(await tool(delegated(),'web2_tg_sends_list',{job_id:d.draft_id})).records[0];
   assert.deepEqual(l.files[0],{as:'file',name:'가상 자료 1.pdf',size:1258291});assert.equal(JSON.stringify(l).includes('file-1'),false);
  });
  await t.test('duplicates look at files (same file again is refused, another file is not); units count toward 50 a day; stale copies only from my workspace, once',async()=>{
   const again=await prep({to:[{contact_id:A}],file_count:2});
   await refuse(put(again.draft_id,[F(1,{id:'other-copy'}),F(2,{name:'사진\u202egpj.png',as:'photo',mime:'image/png',size:2048})]),'DUPLICATE');
   const two=await prep({to:[{contact_id:A},{contact_id:B}],file_count:1});
   const p=await put(two.draft_id,[F(5,{src:'temp',id:'temp-5'})]);
   assert.deepEqual(p.recipients.map(r=>r.status),['draft','draft']);
   await tool(delegated(),'web2_tg_send_cancel',{draft_id:two.draft_id});
   // 남의 작업공간 사본은 안 나온다.
   const other=(await tool(delegated(STRANGER),'web2_tg_send_prepare',{to:[{candidate_user_id:'301'}],file_count:1})).result;
   assert.deepEqual((await put(other.draft_id,[F(6,{src:'temp',id:'temp-6'})])).stale,[]);
   const next=await prep({to:[{contact_id:B}],file_count:1});
   assert.deepEqual((await put(next.draft_id,[F(7)])).stale,['temp-5']);
   const next2=await prep({to:[{contact_id:B}],file_count:1});
   assert.deepEqual((await put(next2.draft_id,[F(8)])).stale,[]);
   // 통 수: 사진 묶음 1 + 파일 묶음 1 + 긴 글 1 = 3.
   assert.equal((await pool.query("select private.app_tg_send_units(repeat('가',1025),$1::jsonb) n",[JSON.stringify([F(1),F(2,{as:'photo'}),F(3)])])).rows[0].n,3);
   assert.equal((await pool.query("select private.app_tg_send_units(repeat('가',4096),'[]') n")).rows[0].n,1);
   const used=(await pool.query("select coalesce(sum(private.app_tg_send_units(s.text,s.files)),0)::int n from public.app_tg_send_items i join public.app_tg_sends s on s.id=i.job_id where s.workspace_id=$1 and i.status='sent'",[WS_A])).rows[0].n;
   assert.equal(used,3,'글 1 + (사진·파일) 2');
   for(const [k,size] of [[2,20],[3,48-used-20]]){
    await pool.query(`insert into public.app_tg_sends(id,workspace_id,text,text_hash,recipient_count,status,finished_at) values ('71000000-0000-4000-8000-00000000000${k}','${WS_A}','채움',repeat('b',64),${Math.min(20,size)},'done',now())`);
    for(let g=1;g<=size;g++)await pool.query(`insert into public.app_tg_send_items(job_id,workspace_id,position,tg_user_id,name,status,sent_at,tg_message_id) values ('71000000-0000-4000-8000-00000000000${k}','${WS_A}',${(g-1)%20+1},${k}000+${g},'가상','sent',now(),1) on conflict do nothing`);
   }
   const n=(await pool.query("select coalesce(sum(private.app_tg_send_units(s.text,s.files)),0)::int n from public.app_tg_send_items i join public.app_tg_sends s on s.id=i.job_id where s.workspace_id=$1 and i.status='sent'",[WS_A])).rows[0].n;
   for(let g=n;g<48;g++)await pool.query(`with s as (insert into public.app_tg_sends(workspace_id,text,text_hash,recipient_count,status,finished_at) values ('${WS_A}','채움',repeat('c',64),1,'done',now()) returning id)
     insert into public.app_tg_send_items(job_id,workspace_id,position,tg_user_id,name,status,sent_at,tg_message_id) select id,'${WS_A}',1,90000+${g},'가상','sent',now(),1 from s`);
   const over=await prep({text:'가'.repeat(1025),to:[{contact_id:A}],file_count:2});
   const po=await put(over.draft_id,[F(1),F(2,{as:'photo',mime:'image/png'})]);
   await refuse(confirm({draft_id:over.draft_id,content_hash:po.content_hash}),'DAILY_LIMIT');
   const fits=await prep({text:'가상 설명',to:[{contact_id:A}],file_count:2});
   const pf=await put(fits.draft_id,[F(1),F(2,{as:'photo',mime:'image/png'})]);
   assert.equal((await confirm({draft_id:fits.draft_id,content_hash:pf.content_hash})).result.action,'confirm');
   await finishAll();
   const logs=(await pool.query("select row_to_json(l)::text j from public.app_mcp_write_log l where tool like 'web2_tg_%'")).rows.map(r=>r.j).join('');
   assert.doesNotMatch(logs,/가상 자료|file-1|temp-5/);
  });
  await t.test('rollback stops while sends with files exist, then returns to the snapshot',async()=>{
   const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),/TG_SEND_FILES_DB_ROLLBACK_BLOCKED: sends with files exist/);await c.query('rollback');}finally{c.release();}
   await pool.query("delete from public.app_tg_sends where files<>'[]'::jsonb");
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
