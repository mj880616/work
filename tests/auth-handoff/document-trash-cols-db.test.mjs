// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (no real file, folder or account names).
// TRASH-자료실자료 ①(20261217150000_document_trash_cols, 이슈 #3636 마지막, 설계 docs/design/library-document-trash.md 5절 ①): 자료 표에 deleted_at 칸 + restrictive 숨김 정책(Expand).
// - 확장 규칙(칸 추가·정책 추가·함수 재정의·새 함수)을 통과하고, dry-run은 아무것도 안 바꾸며, apply 뒤 사후 확인이 모두 예. 알려지지 않은 DEFINER 읽기 함수·보기가 있으면 사전 확인에서 멈춘다.
// - 적용 직후 화면 변화 없음: 주인은 전과 같은 자료를 보고 찾기 결과도 같다.
// - 휴지통 행(시험에서만 postgres가 표시)은 주인 읽기·통합 찾기의 자료 연결에서 빠지고, 주인이 직접 표시할 수 없다. 공용 참조 확인은 휴지통 자료가 쓰는 파일도 알려 주되 남의 작업공간·anon은 못 쓴다.
// - rollback(SQL Editor): 휴지통 행이 있으면 멈추고, 없으면 적용 전 모양(snapshot 같음)으로, 다시 적용 가능.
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
const version='20261217150000',name='document_trash_cols',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const prerequisites=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;`;
const BEFORE=['20261024140000_call_tg_feed','20261024210000_feed_item_guard_public','20261025200000_call_personal_box',
 '20261025210000_feed_item_archive','20261026120000_call_user_edit','20261026190000_tg_sender_names','20261027010000_tg_room_day_group',
 '20261027030000_tg_sender_names_read','20261027200000_tg_summary_edit','20261028030000_tg_room_day_context','20261029090000_operator_features'];

test('document trash cols: hidden policy, find filter, file refs function, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'cloud-files-all-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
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
  await pool.query(`create table public.app_documents(id uuid primary key, workspace_id uuid not null, file_id text, extraction_status text, extracted_text text);
   alter table public.app_documents enable row level security;
   create policy task12a_owner_all on public.app_documents for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
   revoke all on public.app_documents from anon;
   grant select, insert, update, delete on public.app_documents to authenticated;`);
  await pool.query("update public.app_workspaces set slug='kptu-work' where id=$1",[WS_A]);
  await pool.query("update public.app_workspaces set slug='other-work' where id=$1",[WS_B]);
  for(const f of BEFORE.slice(0,-1))await pool.query(await read('supabase/migrations/'+f+'.sql'));
  await pool.query("insert into public.app_feed_items(workspace_id,source,day,occurred_at,title,summary,source_ref) values($1,'call','2026-10-24','2026-10-24T03:00:00Z','가상 통화','가상 요약','call:cfa1')",[WS_A]);
  await pool.query(await read('supabase/migrations/'+BEFORE.at(-1)+'.sql'));
  for(const f of ['20261031120000_gdrive_photo_index','20261102160000_cloud_files_index','20261104120000_cloud_find_sources','20261104162800_cloud_jobs'])
   await pool.query(await read('supabase/migrations/'+f+'.sql'));

  await pool.query(await read('supabase/migrations/20261115120000_cloud_files_all_owners.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn),anon=fn=>as('anon','',fn);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const allYes=async sql=>{for(const r of await readOnly(sql))if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);};
  const D1='3c000000-0000-4000-8000-000000000001',D2='3c000000-0000-4000-8000-000000000002',D3='3c000000-0000-4000-8000-000000000003';

  // 가짜 자료 3줄(작업공간 A 둘, B 하나)과 같은 파일을 가리키는 색인 줄.
  await pool.query(`insert into public.app_documents(id,workspace_id,file_id,extraction_status,extracted_text) values
    ('${D1}','${WS_A}','a-x1','ready','가상 본문 하나'),('${D2}','${WS_A}','a-y2',null,null),('${D3}','${WS_B}','b-x1','ready','가상 본문 셋')`);
  for(const [ws,tag] of [[WS_A,'a'],[WS_B,'b']])
   await pool.query(`insert into public.app_cloud_items(workspace_id,source,item_id,parent_id,name,is_folder,mime,size_bytes,modified_at,created_at,hash,trashed)
     values ($1,'gd','${tag}-x1',null,'가상 문서 ${tag}.pdf',false,'application/pdf',100,'2026-11-02T00:00:00Z','2026-11-02T00:00:00Z',null,false)`,[ws]);
  const docs=async who=>(await who(c=>c.query('select id from public.app_documents order by id'))).rows.map(r=>r.id);
  const docOf=async who=>(await who(c=>c.query("select item_id,library_doc_id from public.app_cloud_find_in(array['gd'],'가상',null,50) order by item_id"))).rows;
  const before=(await pool.query(snapshot)).rows;
  const ownerBefore={docs:await docs(owner),find:await docOf(owner)};

  await t.test('rules pass (column + restrictive policy + function replacement + new function), summary 3 lines, no fixed id',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const sql of [precheck,postcheck,snapshot,rollbackSQL,migration])assert.doesNotMatch(sql.replace(/--.*$/gm,''),/information_schema/i);
   for(const mode of ['apply','dry-run']){
    const plan=prepareMigration({mode,version,runId:'1',root});
    assert.equal(plan.expanded,true);
    assert.deepEqual([...plan.functions].sort(),['public.app_cloud_find_in','public.app_document_file_refs']);
   }
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/disable row level security|grant\s+(select|insert|update|delete|all)\b|to\s+anon\b|rtw_|app_operator_features/i);
   assert.doesNotMatch(code,/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,'no fixed id');
   // 찾기 함수 본문은 자료 하위 질의 둘의 deleted_at 거르기만 원문과 다르다(되돌리기 파일 = 원문).
   const strip=s=>s.replace(/--.*$/gm,'').replace(/\s+/g,' ');
   const fnOf=s=>strip(s).match(/create (?:or replace )?function public\.app_cloud_find_in[\s\S]*?\$\$ ?;/)[0];
   const orig=fnOf(await read('supabase/migrations/20261115120000_cloud_files_all_owners.sql'));
   assert.equal(fnOf(rollbackSQL),orig);
   assert.equal(fnOf(migration),orig.split('d.file_id = i.item_id').join('d.file_id = i.item_id and d.deleted_at is null'));
  });

  await t.test('precheck as the read-only role; dry-run changes nothing; apply passes postcheck; second apply refused',async()=>{
   const v=values(await readOnly(precheck));
   for(const [item,value] of Object.entries(v))if(/^(예|아니오)$/.test(value))assert.equal(value,'예',item);
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   await allYes(postcheck);
   assert.equal((await run('apply','9983')).ok,false);
  });

  await t.test('right after apply nothing changes for the owner; stranger sees only own workspace',async()=>{
   assert.deepEqual({docs:await docs(owner),find:await docOf(owner)},ownerBefore);
   assert.deepEqual(await docs(stranger),[D3]);
   await assert.rejects(anon(c=>c.query('select 1 from public.app_documents')),{code:'42501'});
  });

  await t.test('trashed rows: hidden from reads and the library link, cannot be marked by the owner, file refs still see the file, other workspace and anon cannot',async()=>{
   await pool.query('update public.app_documents set deleted_at=now() where id=$1',[D1]); // 시험에서만 서버(postgres)가 표시
   assert.deepEqual(await docs(owner),[D2]);
   assert.equal((await owner(c=>c.query('select count(*)::int n from public.app_documents where id=$1',[D1]))).rows[0].n,0);
   const find=await docOf(owner);
   assert.deepEqual(find,[{item_id:'a-x1',library_doc_id:null}],'trashed library doc is not linked');
   // 주인은 직접 표시도, 휴지통 행 고치기도 못 한다(숨김 정책 with check).
   await assert.rejects(owner(c=>c.query('update public.app_documents set deleted_at=now() where id=$1',[D2])),{code:'42501'});
   assert.equal((await owner(c=>c.query('update public.app_documents set extracted_text=$2 where id=$1',[D1,'x']))).rowCount,0);
   // 공용 참조 확인: 휴지통 자료가 쓰는 파일도 '쓰는 중'.
   const refs=async(who,ws,ids)=>(await who(c=>c.query('select file_id from public.app_document_file_refs($1,$2)',[ws,ids]))).rows.map(r=>r.file_id).sort();
   assert.deepEqual(await refs(owner,WS_A,['a-x1','a-y2','zzz']),['a-x1','a-y2']);
   assert.deepEqual(await refs(stranger,WS_A,['a-x1']),[],'other workspace owner gets nothing');
   assert.deepEqual(await refs(owner,WS_B,['b-x1']),[],'owner cannot ask about another workspace');
   assert.deepEqual(await refs(owner,WS_A,[]),[]);
   await assert.rejects(anon(c=>c.query('select * from public.app_document_file_refs($1,$2)',[WS_A,['a-x1']])),{code:'42501'});
  });

  await t.test('rollback refuses while a trashed row exists, then restores the snapshot; re-apply works',async()=>{
   await assert.rejects(pool.query(rollbackSQL),/DOCUMENT_TRASH_COLS_ROLLBACK_BLOCKED/);
   await pool.query('update public.app_documents set deleted_at=null where id=$1',[D1]);
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.equal(values(await readOnly(precheck))['new migration absent'],'예');
   assert.deepEqual({docs:await docs(owner),find:await docOf(owner)},ownerBefore);
   const again=await run('apply','9984');assert.equal(again.ok,true,again.summary);
   await allYes(postcheck);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
