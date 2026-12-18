// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic (가상 자료).
// TRASH-자료실자료 ②(20261218100000_document_trash_db, 요청 #3636, 설계 docs/design/library-document-trash.md 5절 ②): 자료를 공용 휴지통(목록·되살리기·영구 삭제)에 올린다.
// - 엄격하지 않은 확장 규칙을 지나고, 시험 적용은 아무것도 안 바꾸며, 두 번째 적용은 거절. 앞 판 함수가 다르면 멈춘다.
// - 주인이 바로 지우면 휴지통 표시만(연결·폴더 칸 그대로). 서버 키 지우기(회의 합치기 되돌리기)·딸린 지우기(계정 삭제)는 지금처럼 지워진다.
// - 목록·되살리기·영구 삭제는 주인만. 남의 작업공간·anon은 못 보고 못 건드린다. 파일이 달린 자료의 영구 삭제는 서버 함수로만(TRASH_DOCUMENT_FILES).
// - rollback: 휴지통 자료가 있으면 멈추고, 없으면 snapshot이 같아지며 다시 적용된다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import {trackPool,closePool} from './pg-close.mjs';
import {OWNER,STRANGER,WS_A,WS_B} from './basket4-fixture.mjs';
import {trashAutoPurgeBase} from './trash-auto-purge-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
import {blogPrerequisites} from './blog-tables-fixture.mjs';
// 기능 허용 표·확인 함수만 쓴다(바탕에 이미 있는 합성 노트 표·기록은 뺀다).
const featureTables=blogPrerequisites.slice(0,blogPrerequisites.indexOf('create table public.app_notes'))+"insert into supabase_migrations.schema_migrations (version, name) values ('20261121090000', 'nojo_words_feature') on conflict do nothing;";
const version='20261218100000',name='document_trash_db',stem=version+'_'+name;
const root=new URL('../../',import.meta.url).pathname;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const readSync=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

function repeatTrackTrashState(){
 const cut=(q)=>{const sql=readSync('supabase/migrations/20261213030000_repeat_track_trash.sql');const s=sql.indexOf(`create or replace function ${q}(`);const r=sql.indexOf(`revoke all on function ${q}(`,s);return sql.slice(s,sql.indexOf('\n',r)+1);};
 return `
  create table public.app_repeat_tracks(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, name text not null, shape text not null default 'check', deleted_at timestamptz);
  create table public.app_repeat_checks(id uuid primary key default gen_random_uuid(), track_id uuid not null references public.app_repeat_tracks(id) on delete cascade);
  alter table public.app_repeat_tracks enable row level security;
  alter table public.app_repeat_checks enable row level security;
  ${cut('public.app_trash_list')}${cut('public.app_trash_restore')}${cut('public.app_trash_purge')}${cut('private.app_trash_auto_purge')}
  insert into supabase_migrations.schema_migrations(version,name) values ('20261213030000','repeat_track_trash');`;
}
async function readingTable(){
 const src=await read('supabase/migrations/20261122100000_reading_items.sql');
 const from=src.indexOf('create table public.app_reading_items (');
 const end=src.indexOf(';',src.indexOf('create policy reading_items_owner_all'))+1;
 return src.slice(from,end)+`
  alter table public.app_reading_items add column origin text not null default 'direct', add column news_article_id uuid, add column outside_article_id uuid;
  insert into supabase_migrations.schema_migrations(version,name) values ('20261122100000','reading_items');`;
}
const photoPeopleState=readSync('tests/auth-handoff/bargaining-cases-db.test.mjs').match(/const photoPeopleState=`([\s\S]*?)`;/)[1];
// ①(20261217150000_document_trash_cols)의 결과 모양: 칸·숨김 정책·기록. (① 자체의 시험은 document-trash-cols-db.test.mjs)
const documentsState=`
  grant authenticated to postgres; alter role service_role bypassrls;
  alter table public.app_documents add column if not exists file_name text, add column if not exists file_id text, add column if not exists extracted_text text, add column deleted_at timestamptz;
  alter table public.app_documents enable row level security;
  do $d$ declare r record; begin for r in select polname from pg_policy where polrelid='public.app_documents'::regclass loop execute format('drop policy %I on public.app_documents',r.polname); end loop; end $d$;
  create policy task12a_owner_all on public.app_documents for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy app_documents_trash_hidden on public.app_documents as restrictive for all to public using (deleted_at is null) with check (deleted_at is null);
  revoke all on public.app_documents from anon;
  grant select, insert, update, delete on public.app_documents to authenticated, service_role;
  create table public.synthetic_doc_links(id int primary key, document_id uuid not null references public.app_documents(id) on delete cascade);
  create table public.synthetic_account_runs(id int primary key, ws uuid);
  create function private.synthetic_account_run() returns trigger language plpgsql security definer set search_path='' as $f$ begin delete from public.app_documents where workspace_id=new.ws; return new; end $f$;
  create trigger synthetic_account_run before insert on public.synthetic_account_runs for each row execute function private.synthetic_account_run();
  insert into supabase_migrations.schema_migrations(version,name) values ('20261217150000','document_trash_cols');`;
const id=n=>'3d000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('document trash db: guards, intercept, list/restore/purge, owner boundary, server key and cascade deletes, rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'document-trash-db-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false,options:'-c cron.timezone=GMT'}));
  for(const sql of trashAutoPurgeBase())await pool.query(sql);
  await pool.query(await read('supabase/migrations/20261212100000_trash_auto_purge.sql'));
  await pool.query(repeatTrackTrashState());
  await pool.query(await readingTable());
  await pool.query(await read('supabase/migrations/20261213100000_reading_trash.sql'));
  await pool.query(featureTables);
  await pool.query(photoPeopleState);
  await pool.query(await read('supabase/migrations/20261214100000_bargaining_cases.sql'));
  await pool.query(await read('supabase/migrations/20261217160000_bargaining_trash.sql'));
  await pool.query(documentsState);
  const q=(sql,p)=>pool.query(sql,p);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,runId)=>runMigrationPlan(prepareMigration({mode,version,runId,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn),anon=fn=>as('anon',null,fn),server=fn=>as('service_role',null,fn);
  const values=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const allYes=(rows)=>{for(const r of rows)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);};
  const rpc=(who,fn,...args)=>who(async c=>(await c.query(`select public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) j`,args)).rows[0].j);
  const add=async(n,ws,file,title='가상 자료 '+n)=>{await q('insert into public.app_documents(id,workspace_id,title,file_name,file_id,extracted_text) values ($1,$2,$3,$4,$5,$6)',[id(n),ws,title,file?title+'.pdf':null,file,'비밀 본문']);return id(n);};
  const row=async i=>(await q('select deleted_at from public.app_documents where id=$1',[i])).rows[0]||null;
  const A1=await add(1,WS_A,'file-a1'),A2=await add(2,WS_A,null),A3=await add(3,WS_A,'file-a3'),B1=await add(4,WS_B,'file-b1');
  await q('insert into public.synthetic_doc_links values (1,$1),(2,$2)',[A1,A2]);
  const before=(await q(snapshot)).rows,beforeCheck=values(await readOnly(precheck));

  await t.test('rules: precheck all yes, three-line summary, no grants or policies, dry-run changes nothing',async()=>{
   allYes(await readOnly(precheck));
   assert.match(summary,/^무엇이 바뀌나:/m);assert.match(summary,/^잘못되면:/m);assert.match(summary,/^되돌리는 법:/m);assert.equal(summary.trim().split('\n').length,3);
   const code=migration.replace(/--[^\n]*/g,'');
   assert.doesNotMatch(code,/\bgrant\s+(?!execute on function public\.app_trash_(list|restore|purge)\()|create\s+table|alter\s+table|create\s+policy|drop\s+policy|disable row level security|rtw_/i);
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const dry=await run('dry-run','8801');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await q(snapshot)).rows,before);
  });
  await t.test('guard stops when a replaced function drifted or another delete trigger exists',async()=>{
   const prev=await read('supabase/migrations/20261217160000_bargaining_trash.sql');
   await q(`create or replace function public.app_trash_purge(p_kind text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $f$ begin return '{}'::jsonb; end $f$`);
   await assert.rejects(query(migration),/DOCUMENT_TRASH_PREREQUISITE_CHANGED/);
   const s=prev.indexOf('create or replace function public.app_trash_purge('),r=prev.indexOf('revoke all on function public.app_trash_purge(',s);
   await q(prev.slice(s,prev.indexOf('\n',r)+1));
   await q("create function public.synthetic_del() returns trigger language plpgsql as $f$ begin return old; end $f$;create trigger synthetic_del before delete on public.app_documents for each row execute function public.synthetic_del()");
   await assert.rejects(query(migration),/DOCUMENT_TRASH_PREREQUISITE_CHANGED/);
   await q('drop trigger synthetic_del on public.app_documents;drop function public.synthetic_del()');
   assert.deepEqual((await q(snapshot)).rows,before);
  });
  await t.test('before apply: kind is unknown and an owner delete is permanent (the problem)',async()=>{
   await assert.rejects(rpc(owner,'app_trash_list','document'),/TRASH_KIND_UNKNOWN/);
   const gone=await add(9,WS_A,'file-gone');
   await owner(c=>c.query('delete from public.app_documents where id=$1',[gone]));
   assert.equal(await row(gone),null);
  });
  await t.test('apply once; postcheck all yes; table grants unchanged; second apply refused; live rows untouched',async()=>{
   const apply=await run('apply','8802');assert.equal(apply.ok,true,apply.summary);
   const post=await readOnly(postcheck);allYes(post);
   assert.equal(values(post)['table grants hash'],beforeCheck['table grants hash']);
   assert.equal((await run('apply','8803')).ok,false);
   assert.equal((await q('select count(*)::int n from public.app_documents where deleted_at is not null')).rows[0].n,0);
  });
  await t.test('owner delete goes to the trash: row, links and text stay; hidden from reads',async()=>{
   await owner(c=>c.query('delete from public.app_documents where id=any($1)',[[A1,A2]]));
   for(const i of [A1,A2])assert.ok((await row(i)).deleted_at);
   assert.equal((await q('select count(*)::int n from public.synthetic_doc_links')).rows[0].n,2);
   assert.deepEqual((await owner(c=>c.query("select id from public.app_documents where id::text like '3d%'"))).rows.map(r=>r.id),[A3]);
  });
  await t.test('others cannot delete, see, restore or purge; anon has no execute',async()=>{
   await stranger(c=>c.query('delete from public.app_documents where id=$1',[A3]));
   assert.equal((await row(A3)).deleted_at,null);
   assert.deepEqual(await rpc(stranger,'app_trash_list','document'),[]);
   for(const fn of ['app_trash_restore','app_trash_purge'])for(const i of [A1,A2])await assert.rejects(rpc(stranger,fn,'document',i),/TRASH_NOT_FOUND/);
   for(const call of [['app_trash_list','document'],['app_trash_restore','document',A1],['app_trash_purge','document',A1]])await assert.rejects(rpc(anon,...call),/permission denied/);
   for(const who of [owner,stranger,anon,server])await assert.rejects(who(c=>c.query('select private.app_trash_document_before_delete()')),/permission denied/);
   assert.ok((await row(A1)).deleted_at);
  });
  await t.test('list: own rows only, title/file name/has_file, no body text or Drive id',async()=>{
   const rows=await rpc(owner,'app_trash_list','document');
   assert.deepEqual(rows.map(r=>r.id).sort(),[A1,A2]);
   const one=rows.find(r=>r.id===A1);
   assert.deepEqual(Object.keys(one).sort(),['deleted_at','file_name','has_file','id','kind','title','workspace_id']);
   assert.equal(one.has_file,true);assert.equal(rows.find(r=>r.id===A2).has_file,false);
   assert.doesNotMatch(JSON.stringify(rows),/비밀 본문|file-a1/);
   assert.deepEqual(await rpc(owner,'app_trash_list','reading'),[]);assert.deepEqual(await rpc(owner,'app_trash_list','bargaining_case'),[]);
   await assert.rejects(rpc(owner,'app_trash_list','nope'),/TRASH_KIND_UNKNOWN/);
  });
  await t.test('restore clears the mark only; live rows refused; links still there',async()=>{
   assert.equal((await rpc(owner,'app_trash_restore','document',A1)).restored,1);
   assert.equal((await row(A1)).deleted_at,null);
   assert.equal((await q('select count(*)::int n from public.synthetic_doc_links where document_id=$1',[A1])).rows[0].n,1);
   await assert.rejects(rpc(owner,'app_trash_restore','document',A1),/TRASH_NOT_FOUND/);
   await assert.rejects(rpc(owner,'app_trash_restore','document',B1),/TRASH_NOT_FOUND/);
  });
  await t.test('purge: live refused, a row with a Drive file refused, a row without a file removed',async()=>{
   await assert.rejects(rpc(owner,'app_trash_purge','document',A1),/TRASH_NOT_FOUND/);
   await owner(c=>c.query('delete from public.app_documents where id=$1',[A1]));
   await assert.rejects(rpc(owner,'app_trash_purge','document',A1),/TRASH_DOCUMENT_FILES/);
   assert.ok((await row(A1)).deleted_at);
   assert.equal((await rpc(owner,'app_trash_purge','document',A2)).ok,true);
   assert.equal(await row(A2),null);
  });
  await t.test('server key: marks a live row, deletes a trashed row, and a plain server delete stays permanent (meeting join undo)',async()=>{
   const s1=await add(10,WS_A,'file-s1'),s2=await add(11,WS_A,'file-s2');
   await server(c=>c.query('update public.app_documents set deleted_at=now() where id=$1',[s1]));assert.ok((await row(s1)).deleted_at);
   await server(c=>c.query('delete from public.app_documents where id=$1 and deleted_at is not null',[s1]));assert.equal(await row(s1),null);
   await server(c=>c.query('delete from public.app_documents where id=$1',[s2]));assert.equal(await row(s2),null);
  });
  await t.test('account delete (inside a trigger) removes live and trashed rows even with a signed-in user',async()=>{
   await add(12,WS_B,'file-b2');
   await stranger(c=>c.query('delete from public.app_documents where id=$1',[id(12)]));
   assert.ok((await row(id(12))).deleted_at);
   const c=await pool.connect();
   try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[STRANGER]);await c.query('insert into public.synthetic_account_runs values (1,$1)',[WS_B]);await c.query('commit');}finally{c.release();}
   assert.equal((await q('select count(*)::int n from public.app_documents where workspace_id=$1',[WS_B])).rows[0].n,0);
  });
  await t.test('rollback refuses while trashed rows exist, then the snapshot is equal; apply again works',async()=>{
   await assert.rejects(query(rollbackSQL),/DOCUMENT_TRASH_ROLLBACK_BLOCKED/);
   await rpc(owner,'app_trash_restore','document',A1);
   await q(rollbackSQL);
   assert.deepEqual((await q(snapshot)).rows,before);
   await assert.rejects(rpc(owner,'app_trash_list','document'),/TRASH_KIND_UNKNOWN/);
   const again=await run('apply','8804');assert.equal(again.ok,true,again.summary);
   allYes(await readOnly(postcheck));
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
