// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real organization or record text).
// TRASH-조직기록 ③(20261208210000_search_records_org_trash, 이슈 3636번 — #3753 범위 밖 발견):
// - 전체 검색 app_search_records가 휴지통에 든 담당조직의 조직 기록·타임라인을 찾지 않는다(전에는 left join이라 조직 이름 없이 나왔다 — 적용 전 시험이 그 버그를 보인다).
// - 휴지통에 든 기록·타임라인 항목도 찾지 않는다(숨김 정책 + 함수 안 조건). 살아 있는 조직의 살아 있는 기록은 그대로 찾는다.
// - 남의 작업공간 기록은 안 나오고 anon·service_role은 부를 수 없다(권한 모양 그대로). 같은 서명 하나, SECURITY INVOKER.
// - 승인형 DB workflow 확장 규칙·전체 흐름, 사전 조건 다르면 멈춤, dry-run은 아무것도 안 바꿈, 되돌리기(SQL Editor)는 이전 판을 그대로 되살린다.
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
import {askSchema,askChain} from './ask-web2-fixture.mjs';
import {prepareMigration} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const FN='20261208210000',FN_NAME='search_records_org_trash',stem=FN+'_'+FN_NAME;
const BEFORE=['20261029061500_ask_web2.sql','20261108070000_news_highlights.sql','20261115194000_news_highlights_note.sql','20261122100000_reading_items.sql','20261126180000_search_space_insensitive.sql'];
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const id=n=>`2e000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ORG_GONE='23000000-0000-4000-8000-0000000000e1';

// 운영의 앞 단계 모양: 담당조직 휴지통(deleted_at + restrictive 숨김 정책)과 ①(20261208100000)의 조직 기록·타임라인 deleted_at + 숨김 정책.
const trashShapes=`
  ${['app_suborganizations','app_suborganization_updates','app_suborganization_timeline'].map(t=>`
  alter table public.${t} add column deleted_at timestamptz;
  create policy ${t}_trash_hidden on public.${t} as restrictive for all to authenticated using (deleted_at is null) with check (deleted_at is null);`).join('')}
  insert into supabase_migrations.schema_migrations(version, name, statements) values ('20261208100000', 'org_record_trash_cols', array['synthetic']);
  insert into public.app_suborganizations(id, workspace_id, name) values ('${ORG_GONE}', '${WS_A}', '휴지통 가상지부');
  update public.app_suborganizations set name = '가상지부' where id = '${ORG_A}';
  update public.app_suborganizations set name = '남의 가상지부' where id = '${ORG_B}';
  insert into public.app_suborganization_updates(id, workspace_id, organization_id, raw_text, occurred_at) values
    ('${id(1)}', '${WS_A}', '${ORG_A}', '합성낱말 살아 있는 기록', '2026-11-03T03:00:00Z'),
    ('${id(2)}', '${WS_A}', '${ORG_GONE}', '합성낱말 휴지통 조직의 기록', '2026-11-03T03:00:00Z'),
    ('${id(3)}', '${WS_A}', '${ORG_A}', '합성낱말 휴지통에 든 기록', '2026-11-03T03:00:00Z'),
    ('${id(4)}', '${WS_B}', '${ORG_B}', '합성낱말 남의 기록', '2026-11-03T03:00:00Z');
  insert into public.app_suborganization_timeline(id, workspace_id, organization_id, event_year, title, summary) values
    ('${id(11)}', '${WS_A}', '${ORG_A}', 2026, '합성낱말 살아 있는 사건', null),
    ('${id(12)}', '${WS_A}', '${ORG_GONE}', 2026, '합성낱말 휴지통 조직의 사건', null),
    ('${id(13)}', '${WS_A}', '${ORG_A}', 2026, '합성낱말 휴지통에 든 사건', null),
    ('${id(14)}', '${WS_B}', '${ORG_B}', 2026, '합성낱말 남의 사건', null);
  update public.app_suborganizations set deleted_at = now() where id = '${ORG_GONE}';
  update public.app_suborganization_updates set deleted_at = now() where id = '${id(3)}';
  update public.app_suborganization_timeline set deleted_at = now() where id = '${id(13)}';`;

test('TRASH-조직기록 ③ DB: search skips trashed organizations and trashed records — plans, guard, dry-run, apply, owner only, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'search-org-trash-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);
  await pool.query(askSchema);
  for(const file of [...askChain,...BEFORE])await pool.query(await read('supabase/migrations/'+file));
  await pool.query(trashShapes);
  const F={migration:await read('supabase/migrations/'+stem+'.sql'),rollback:await read('docs/'+stem+'.rollback.sql'),precheck:await read('docs/'+stem+'.precheck.sql'),
    postcheck:await read('docs/'+stem+'.postcheck.sql'),snapshot:await read('docs/'+stem+'.snapshot.sql'),summary:await read('docs/'+stem+'.summary.md')};
  const prev=await read('supabase/migrations/'+BEFORE.at(-1));
  const prevSource=prev.slice(prev.indexOf('as $$\n',prev.indexOf('create or replace function public.app_search_records'))+5,prev.indexOf('$$;\nrevoke all on function public.app_search_records'));
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const plan=(mode,run)=>prepareMigration({mode,version:FN,runId:run,root});
  const run=p=>runMigrationPlan(p,query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const search=(q,sub=OWNER,role='authenticated')=>as(role,sub,async c=>(await c.query("select public.app_search_records($1,null,20,0,'organization') r",[q])).rows[0].r);
  const found=async(q='합성낱말',sub=OWNER)=>(await search(q,sub)).groups.find(g=>g.kind==='organization').items.map(i=>i.id).sort();
  const history=async v=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1',[v])).rows[0].n;
  const fnSource=async()=>(await pool.query("select prosrc from pg_proc where proname='app_search_records' and pronamespace='public'::regnamespace")).rows.map(r=>r.prosrc);
  const before=(await pool.query(F.snapshot)).rows;

  await t.test('files: 5 pair files, summary 3 lines, no definer/anon/rtw/table change; expanded workflow full flow; rollback restores the earlier body',()=>{
   const lines=F.summary.trim().split('\n');assert.equal(lines.length,3);
   ['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   for(const sql of [F.migration,F.rollback]){
    const code=sql.replace(/--.*$/gm,'');
    assert.doesNotMatch(code,/security definer|\bto (anon|public)\b|disable row level|rtw_|create extension|update public|create table|alter table|create policy|drop policy/i);
    assert.match(code,/^begin;/);assert.match(code,/commit;\s*$/);
    assert.match(code,/security invoker\s+set search_path = ''/);
    assert.match(code,/revoke all on function public\.app_search_records\(text, text\[\], integer, integer, text\) from public, anon, service_role;/);
    assert.match(code,/grant execute on function public\.app_search_records\(text, text\[\], integer, integer, text\) to authenticated;/);
   }
   const body=F.migration.slice(F.migration.indexOf('create or replace function public.app_search_records'),F.migration.indexOf('revoke all on function public.app_search_records'));
   assert.match(body,/join public\.app_suborganizations o on o\.id = u\.organization_id and o\.deleted_at is null\n    where 'organization' = any \(v_kinds\) and u\.deleted_at is null/);
   assert.match(body,/join public\.app_suborganizations o on o\.id = t\.organization_id and o\.deleted_at is null\n    where 'organization' = any \(v_kinds\) and t\.deleted_at is null/);
   assert.doesNotMatch(body,/left join public\.app_suborganizations o on o\.id = u\.organization_id/);
   // 나머지 본문은 앞 판 그대로: 앞 판에 바꾼 세 곳(설명 줄 포함)만 적용하면 새 본문과 글자까지 같다.
   const want=prevSource
     .replace("    left join public.app_suborganizations o on o.id = u.organization_id\n    where 'organization' = any (v_kinds)\n",
       "    -- TRASH-조직기록 ③: 휴지통에 든 담당조직의 기록·휴지통에 든 기록은 찾지 않는다(전에는 left join이라 조직 이름 없이 나왔다).\n    join public.app_suborganizations o on o.id = u.organization_id and o.deleted_at is null\n    where 'organization' = any (v_kinds) and u.deleted_at is null\n")
     .replace("    from public.app_suborganization_timeline t\n    where 'organization' = any (v_kinds)\n",
       "    from public.app_suborganization_timeline t\n    -- TRASH-조직기록 ③: 위와 같다(휴지통 담당조직·휴지통 타임라인 항목 제외).\n    join public.app_suborganizations o on o.id = t.organization_id and o.deleted_at is null\n    where 'organization' = any (v_kinds) and t.deleted_at is null\n")
     .replace("    from public.app_suborganizations o\n    where 'organization' = any (v_kinds)\n",
       "    from public.app_suborganizations o\n    where 'organization' = any (v_kinds) and o.deleted_at is null\n");
   assert.notEqual(want,prevSource);
   assert.equal(body.slice(body.indexOf('as $$\n')+5,body.lastIndexOf('$$;')),want);
   for(const mode of ['apply','dry-run']){const p=plan(mode,'1');assert.equal(p.rules,'expanded');assert.equal(p.flow,'full');assert.deepEqual(p.review.definer,[]);}
   assert.ok(F.rollback.includes(prevSource));
  });

  await t.test('before apply (the bug): precheck all 예; a trashed organization\'s record and timeline item are still found',async()=>{
   for(const row of (await pool.query(F.precheck)).rows)if(row.item!=='search function source hash')assert.equal(row.value,'예',row.item);
   assert.deepEqual(await found(),[id(1),id(2),id(11),id(12)].sort());
  });

  await t.test('prerequisite guard stops when the earlier function, its record or step one changed',async()=>{
   for(const change of [
    `create or replace function public.app_search_records(p_query text, p_kinds text[], p_per_kind integer, p_offset integer, p_kind text) returns jsonb language sql stable security invoker set search_path = '' as $$ select '{}'::jsonb $$`,
    `delete from supabase_migrations.schema_migrations where version='20261126180000'`,
    `delete from supabase_migrations.schema_migrations where version='20261208100000'`,
   ]){
    const c=await pool.connect();
    try{await c.query('begin');await c.query(change);
     await assert.rejects(c.query(F.migration.replace(/^begin;/,'').replace(/commit;\s*$/,'')),/SEARCH_ORG_TRASH_PREREQUISITE_CHANGED/,change);}
    finally{await c.query('rollback');c.release();}
   }
   assert.equal(await history(FN),0);
  });

  await t.test('dry-run leaves nothing; apply passes postcheck; second apply refused',async()=>{
   const dry=await run(plan('dry-run','9831'));assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   const apply=await run(plan('apply','9832'));assert.equal(apply.ok,true,apply.summary);
   for(const r of (await pool.query(F.postcheck)).rows)assert.equal(r.value,'예',r.item);
   assert.equal(await history(FN),1);
   assert.equal((await run(plan('apply','9833'))).ok,false);
  });

  await t.test('after apply: only live records of live organizations, own workspace only; trashed organization not found by name; anon and service_role refused',async()=>{
   assert.deepEqual(await found(),[id(1),id(11)].sort());
   const items=(await search('합성낱말')).groups.find(g=>g.kind==='organization').items;
   assert.ok(items.every(i=>i.title!==null),'조직 이름 없는 줄이 없다');
   assert.deepEqual(await found('휴지통 가상지부'),[]);
   assert.deepEqual(await found('가상지부'),[ORG_A]);
   // 남의 작업공간: 자기 것만, 남은 내 것을 못 본다.
   assert.deepEqual(await found('합성낱말',STRANGER),[id(4),id(14)].sort());
   // 기본 종류·돌려주는 모양 그대로.
   const all=await as('authenticated',OWNER,async c=>(await c.query("select public.app_search_records('합성낱말',null,null,null,null) r")).rows[0].r);
   assert.deepEqual(all.groups.map(g=>g.kind),['update','note','work','document','meeting','project','organization','milestone']);
   await assert.rejects(search('합성낱말','','anon'),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query("select public.app_search_records('합성낱말',null,null,null,null)")),{code:'42501'});
   // 되살리면 다시 찾는다(휴지통 조건만 거른다).
   await pool.query('update public.app_suborganizations set deleted_at=null where id=$1',[ORG_GONE]);
   assert.deepEqual(await found(),[id(1),id(2),id(11),id(12)].sort());
   await pool.query('update public.app_suborganizations set deleted_at=now() where id=$1',[ORG_GONE]);
  });

  await t.test('rollback (SQL Editor) restores the earlier function and record; postcheck still 예; apply again works',async()=>{
   await pool.query(F.rollback);
   assert.equal(await history(FN),0);
   assert.deepEqual(await fnSource(),[prevSource]);
   assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   for(const r of (await pool.query(F.postcheck)).rows)assert.equal(r.value,'예',r.item);
   assert.deepEqual(await found(),[id(1),id(2),id(11),id(12)].sort());
   await assert.rejects(pool.query(F.rollback),/SEARCH_ORG_TRASH_ROLLBACK_BLOCKED/);await pool.query('rollback').catch(()=>{});
   await pool.query(F.migration);
   assert.equal(await history(FN),1);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
