// Fresh local PostgreSQL only. No Supabase, Google, OpenAI or production credentials. All data synthetic.
// CALLNAME(요청 #4503): 20261215160000_call_counterpart_basis — 통화 두 표에 근거 칸(검사만, 표 권한 추가 없음),
// 서버 키 전용 DEFINER 함수 둘(최근 7일 텔레그램 보낸 이 이름 읽기, 근거가 빈 통화 한 건의 상대 글·근거 채우기).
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
import {fixture,OWNER,WS_A,WS_B} from './basket4-fixture.mjs';
import {prepareMigration,toDryRun,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261215160000',name='call_counterpart_basis',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const prerequisites=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;`;
const CALL={source:'call',day:'2026-12-15',occurred_at:'2026-12-15T01:10:00Z',title:'가상 통화',raw_count:0,points:'["가상 가"]'};

test('call counterpart basis: nullable basis column with a check (no grant change), two service_role-only definer functions, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'call-counterpart-basis-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query('revoke usage on schema private from service_role');
  await pool.query('grant select on public.app_spaces to authenticated');
  await pool.query('alter table public.app_spaces enable row level security');
  await pool.query('create policy fake_owner_read on public.app_spaces for select to authenticated using (private.app_is_workspace_owner(workspace_id))');
  for(const f of ['20261024140000_call_tg_feed','20261024210000_feed_item_guard_public','20261025200000_call_personal_box','20261026190000_tg_sender_names'])await pool.query(await read('supabase/migrations/'+f+'.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),server=fn=>as('service_role','',fn);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const before=(await pool.query(snapshot)).rows;
  const beforeCheck=await readOnly(precheck);

  await t.test('files: expanded rules pass; two definer functions granted to service_role only; no table or column grant; summary 3 lines',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const mode of ['apply','dry-run']){
    const plan=prepareMigration({mode,version,runId:'1',root});
    assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
    assert.deepEqual(plan.functions,['public.app_call_counterpart_set','public.app_call_tg_names_near']);
    assert.deepEqual(plan.createdTables,[]);
    assert.equal(plan.review.policies,0);assert.equal(plan.review.triggers,0);
   }
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   const code=migration.replace(/--.*$/gm,'');
   const grants=[...code.matchAll(/^grant [^;]*;/gim)].map(m=>m[0].replace(/\s+/g,' '));
   assert.deepEqual(grants,['grant execute on function public.app_call_tg_names_near(uuid, date) to service_role;','grant execute on function public.app_call_counterpart_set(uuid, text, text, text) to service_role;']);
   assert.doesNotMatch(code,/create table|create policy|create trigger|alter policy|drop policy|create or replace|rtw_|disable row level security|\bto (anon|public|authenticated)\b/i);
   // 텔레그램 함수는 보낸 이 이름만 읽는다(대화 글·방 이름·열쇠는 읽지 않음).
   const tgBody=code.slice(code.indexOf('create function public.app_call_tg_names_near'),code.indexOf('revoke all on function public.app_call_tg_names_near'));
   assert.ok(tgBody.length>100);
   assert.doesNotMatch(tgBody,/raw_text|room_label|sender_key|app_feed_items|summary|points/i);
   assert.match(rollbackSQL,/SQL Editor 새 쿼리 창 전용/);assert.doesNotMatch(rollbackSQL.replace(/--.*$/gm,''),/truncate|drop table|delete from public/i);
  });

  await t.test('precheck as the read-only role; dry-run changes nothing; apply passes postcheck; second apply refused',async()=>{
   const v=values(beforeCheck);
   for(const [item,value] of Object.entries(v))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   const post=values(await readOnly(postcheck));
   for(const [item,value] of Object.entries(post)){
    if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
    else if(v[item]!==undefined)assert.equal(value,v[item],item);
   }
   assert.equal((await run('apply','9983')).ok,false);
  });

  await t.test('app_call_counterpart_set fills one call whose basis is empty, once; checks the arguments; other workspace untouched',async()=>{
   const put=async(table,ref,ws,over={})=>{
    const r=table==='app_feed_items'?{...CALL,workspace_id:ws,source_ref:ref,...over}:{workspace_id:ws,kind:'personal',day:'2026-12-15',occurred_at:'2026-12-15T01:10:00Z',title:'가상 개인',source_ref:ref,...over};
    const cols=Object.keys(r);await pool.query(`insert into public.${table}(${cols.join(',')}) values(${cols.map((k,i)=>k==='points'?`$${i+1}::jsonb`:`$${i+1}`).join(',')})`,cols.map(k=>r[k]));
   };
   await put('app_feed_items','REFFAKE00001',WS_A,{counterpart:'분석이 쓴 이름'});
   await put('app_call_personal','REFFAKE00002',WS_A);
   await put('app_feed_items','REFFAKE00003',WS_B);
   const set=(ws,ref,text,basis)=>server(c=>c.query('select public.app_call_counterpart_set($1,$2,$3,$4) r',[ws,ref,text,basis])).then(r=>r.rows[0].r);
   assert.equal(await set(WS_A,'REFFAKE00001','가상노동조합 김가상','contact'),'updated');
   assert.equal(await set(WS_A,'REFFAKE00001','다른 이름','calendar'),'kept','근거가 있으면 다시 바꾸지 않는다');
   assert.equal(await set(WS_A,'REFFAKE00002','김가상','telegram'),'updated','개인 통화함 줄도');
   assert.equal(await set(WS_A,'REFFAKE00003','김가상','contact'),'absent','다른 작업공간 줄은 찾지 않는다');
   const row=(await pool.query("select counterpart,counterpart_basis from public.app_feed_items where source_ref='REFFAKE00001'")).rows[0];
   assert.deepEqual(row,{counterpart:'가상노동조합 김가상',counterpart_basis:'contact'});
   assert.equal((await pool.query("select counterpart_basis b from public.app_feed_items where source_ref='REFFAKE00003'")).rows[0].b,null);
   for(const [text,basis,ref] of [['x','guess','REFFAKE00009'],['', 'contact','REFFAKE00009'],['가'.repeat(101),'contact','REFFAKE00009'],['a\u0001b','contact','REFFAKE00009'],['x','contact','bad ref!']])
    await assert.rejects(set(WS_A,ref,text,basis),{code:'22023'});
   // 검사: 근거 칸에는 정해진 낱말만
   await assert.rejects(pool.query("update public.app_feed_items set counterpart_basis='guess' where source_ref='REFFAKE00001'"),{code:'23514'});
   // 로그인 사용자는 근거 칸을 읽을 수 있지만(기존 표 읽기 권한) 쓸 수 없다. 서버 키도 표에 직접 쓰지 못한다.
   const mine=await owner(c=>c.query("select counterpart_basis from public.app_feed_items where source_ref='REFFAKE00001'"));
   assert.equal(mine.rows[0].counterpart_basis,'contact');
   await assert.rejects(owner(c=>c.query("update public.app_feed_items set counterpart_basis='analysis' where source_ref='REFFAKE00001'")),{code:'42501'});
   await assert.rejects(server(c=>c.query("update public.app_feed_items set counterpart_basis=null where source_ref='REFFAKE00001'")),{code:'42501'});
  });

  await t.test('app_call_tg_names_near returns display names of the last 7 days, without self, other rooms data or other workspaces',async()=>{
   const sender=async(ws,name,auto,self=false)=>(await pool.query('insert into public.app_tg_senders(workspace_id,name,auto_name,is_self) values($1,$2,$3,$4) returning id',[ws,name,auto,self])).rows[0].id;
   const a=await sender(WS_A,'한가상 지부장',null),b=await sender(WS_A,null,'오가상'),me=await sender(WS_A,'나의이름',null,true),old=await sender(WS_A,'오래된가상',null),other=await sender(WS_B,'남의가상',null);
   const seen=(ws,s,day,label)=>pool.query('insert into public.app_tg_day_senders(workspace_id,room_key,day,label,sender_id) values($1,$2,$3,$4,$5)',[ws,'room_fake_1',day,label,s]);
   await seen(WS_A,a,'2026-12-14','A');await seen(WS_A,b,'2026-12-09','B');await seen(WS_A,me,'2026-12-14','C');await seen(WS_A,old,'2026-12-01','D');await seen(WS_B,other,'2026-12-14','A');
   const names=(ws,day)=>server(c=>c.query('select public.app_call_tg_names_near($1,$2) r',[ws,day])).then(r=>r.rows[0].r);
   assert.deepEqual(await names(WS_A,'2026-12-15'),['오가상','한가상 지부장']);
   assert.deepEqual(await names(WS_B,'2026-12-15'),['남의가상']);
   assert.deepEqual(await names(WS_A,'2026-11-01'),[]);
   await assert.rejects(server(c=>c.query('select public.app_call_tg_names_near(null,$1)',['2026-12-15'])),{code:'22023'});
  });

  await t.test('only service_role can run the functions: anon, authenticated and PUBLIC are refused',async()=>{
   for(const sql of ["select public.app_call_tg_names_near('"+WS_A+"','2026-12-15')","select public.app_call_counterpart_set('"+WS_A+"','REFFAKE00002','x','contact')"]){
    await assert.rejects(as('anon','',c=>c.query(sql)),{code:'42501'});
    await assert.rejects(owner(c=>c.query(sql)),{code:'42501'});
   }
   for(const f of ['public.app_call_tg_names_near(uuid,date)','public.app_call_counterpart_set(uuid,text,text,text)']){
    const acl=(await pool.query('select proacl::text a from pg_proc where oid=$1::regprocedure',[f])).rows[0].a;
    assert.doesNotMatch(acl,/(^|[{,])=/);
   }
  });

  await t.test('rollback removes the functions, the column, the check and the history row; running it twice is refused; re-apply works',async()=>{
   const n=(await pool.query('select count(*)::int n from public.app_feed_items')).rows[0].n;
   await pool.query(rollbackSQL);
   assert.equal((await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1',[version])).rows[0].n,0);
   for(const f of ['public.app_call_tg_names_near(uuid,date)','public.app_call_counterpart_set(uuid,text,text,text)'])
    assert.equal((await pool.query('select to_regprocedure($1) f',[f])).rows[0].f,null);
   assert.equal((await pool.query("select count(*)::int n from pg_attribute where attname='counterpart_basis' and not attisdropped and attrelid in ('public.app_feed_items'::regclass,'public.app_call_personal'::regclass)")).rows[0].n,0);
   assert.equal((await pool.query('select count(*)::int n from public.app_feed_items')).rows[0].n,n);
   assert.equal((await pool.query("select counterpart c from public.app_feed_items where source_ref='REFFAKE00001'")).rows[0].c,'가상노동조합 김가상','다시 확정한 상대 글은 남는다');
   const after=(await pool.query(snapshot)).rows.filter(r=>r.kind!=='history');
   assert.deepEqual(after,before.filter(r=>r.kind!=='history'));
   await assert.rejects(query(rollbackSQL));
   await pool.query(migration);
   for(const r of (await pool.query(postcheck)).rows)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
 }finally{
  await closePool(pool);
  await cluster?.stop();
 }
});
