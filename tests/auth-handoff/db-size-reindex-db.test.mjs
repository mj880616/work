// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// DBSIZE125 PR-A(20261219040000_db_size_reindex, 요청 #3646, SQL Editor 전용, 조각 6개):
// 조각 1 사전 확인 + 이름 규칙 밖 옛 백업 지우기 → 조각 2~5 REINDEX INDEX CONCURRENTLY(한 줄씩) → 조각 6 사후 확인 + 기록.
// 정의가 다르면·크기가 너무 크면·빈 색인이 남았으면 멈춤, 부푼 색인이 실제로 줄어듦, 통째 붙이기는 조각 2에서 멈추고 기록 없음, rollback 두 번.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import pg from 'pg';
import {trackPool,closePool} from './pg-close.mjs';
import {prepareMigration} from '../../scripts/ops/db-migration-plan.mjs';
const version='20261219040000',name='db_size_reindex',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const IDX=['app_cloud_items_big_src_idx','app_cloud_items_pkey','app_cloud_items_recent_src_idx','app_photo_words_unique'];
// 운영 migration(20261102160000·20261104120000·20261130150000)의 표·색인 정의를 줄여 그대로 만든다(색인 정의는 같게).
const setup=`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema supabase_migrations;
  create table supabase_migrations.schema_migrations(version text primary key, statements text[], name text);
  create schema private; create schema ops_backup;
  create table private.app_ops_backup_seen(name text primary key, first_seen_at timestamptz not null default now(),
    constraint app_ops_backup_seen_name_check check (name ~ '^[0-9]{14}_[a-z0-9_]+_[0-9]+$' and char_length(name) <= 63));
  create table public.app_cloud_items(workspace_id uuid not null, source text not null, item_id text not null, parent_id text,
    name text not null default 'x', is_folder boolean not null default false, size_bytes bigint, modified_at timestamptz,
    trashed boolean not null default false, seen_at timestamptz not null default now(),
    primary key (workspace_id, source, item_id));
  create index app_cloud_items_parent_idx on public.app_cloud_items(workspace_id, source, parent_id);
  create index app_cloud_items_size_idx on public.app_cloud_items(workspace_id, size_bytes desc) where not is_folder and not trashed;
  create index app_cloud_items_seen_idx on public.app_cloud_items(workspace_id, source, seen_at);
  create index app_cloud_items_recent_src_idx on public.app_cloud_items(workspace_id, source, modified_at desc nulls last, item_id) where not is_folder and not trashed;
  create index app_cloud_items_big_src_idx on public.app_cloud_items(workspace_id, source, size_bytes desc nulls last, modified_at desc nulls last, item_id) where not is_folder and not trashed;
  create table public.app_photo_words(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, source text not null,
    item_key text not null, word text not null, hidden_at timestamptz,
    constraint app_photo_words_unique unique (workspace_id, source, item_key, word));
  create index app_photo_words_item_idx on public.app_photo_words(workspace_id, source, item_key);
  create table ops_backup.onedrive_photos_taken_fix_20261029(a int); insert into ops_backup.onedrive_photos_taken_fix_20261029 values (1);
  create table ops_backup."20261214000000_app_v_1"(a int);
  insert into private.app_ops_backup_seen(name) values ('20261214000000_app_v_1');
  -- 부풀림: 많이 넣고 대부분 지워 색인에 빈 자리를 남긴다(운영의 '줄 수보다 큰 색인'과 같은 모양).
  insert into public.app_cloud_items(workspace_id,source,item_id,parent_id,size_bytes,modified_at)
    select ('00000000-0000-0000-0000-00000000000'||(g%2+1))::uuid,case when g%3=0 then 'od' else 'gd' end,'file_'||md5(g::text),'p'||(g%50),g*10,now()-g*interval '1 minute'
      from generate_series(1,40000) g;
  insert into public.app_photo_words(workspace_id,source,item_key,word)
    select '00000000-0000-0000-0000-000000000001','phone','photo_'||md5((g/8)::text),'word'||(g%8) from generate_series(1,40000) g;
  delete from public.app_cloud_items where right(item_id,1) not in ('0','1','2');
  delete from public.app_photo_words where right(item_key,1) not in ('0','1','2');`;
// 파일을 '-- ===== 조각 N' 줄로 나눈다(SQL Editor에서 사용자가 하는 그대로).
const pieces=sql=>sql.split(/^-- ===== /m).slice(1).map(p=>'-- ===== '+p.trim());

test('db size reindex: SQL Editor only in 6 pieces, old backup dropped, 4 indexes rebuilt smaller with same definitions, stops on change, rollback',{timeout:180000},async t=>{
 let cluster,pool,port,password;
 const {default:EmbeddedPostgres}=await import('embedded-postgres');
 const directory=await mkdtemp(join(tmpdir(),'db-size-reindex-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));port=sock.address().port;await new Promise(r=>sock.close(r));
 password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(setup);
  await pool.query('vacuum public.app_cloud_items');await pool.query('vacuum public.app_photo_words');
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const parts=pieces(migration);
  const run=async sql=>{const c=await pool.connect();try{return await c.query(sql);}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const kv=async sql=>Object.fromEntries((await pool.query(sql)).rows.map(r=>[r.item,r.value]));
  const sizes=async()=>Object.fromEntries((await pool.query(`select c.relname n, pg_relation_size(c.oid)::bigint s from pg_class c where c.relname = any($1) order by 1`,[IDX])).rows.map(r=>[r.n,Number(r.s)]));
  const defs=async()=>(await pool.query(`select indexname, indexdef from pg_indexes where schemaname='public' order by 1`)).rows;
  const recorded=async()=>(await pool.query(`select count(*)::int n from supabase_migrations.schema_migrations where version=$1`,[version])).rows[0].n;
  const oldBackup=async()=>(await pool.query(`select to_regclass('ops_backup.onedrive_photos_taken_fix_20261029') r`)).rows[0].r;

  await t.test('files: SQL Editor only (workflow rejects), 6 pieces (1 and 6 transactions, 2-5 one reindex each), one history row, no grants/policies/rtw, checks read-only, summary 3 lines',()=>{
   for(const mode of ['apply','dry-run'])assert.throws(()=>prepareMigration({mode,version,runId:'1',root}),undefined,mode);
   assert.equal(parts.length,6);
   for(const i of [0,5]){const b=parts[i].replace(/^--.*\n/gm,'').trim();assert.match(b,/^begin;/);assert.match(b,/commit;$/);}
   assert.deepEqual(parts.slice(1,5).map(p=>p.replace(/^--.*\n?/gm,'').trim()),[
    'reindex index concurrently public.app_cloud_items_recent_src_idx;','reindex index concurrently public.app_cloud_items_big_src_idx;',
    'reindex index concurrently public.app_cloud_items_pkey;','reindex index concurrently public.app_photo_words_unique;']);
   assert.equal((migration.match(/insert into supabase_migrations\.schema_migrations/g)||[]).length,1);
   assert.match(parts[5],/insert into supabase_migrations\.schema_migrations/);
   const code=migration.replace(/--.*$/gm,'').replace(/insert into supabase_migrations\.schema_migrations[\s\S]*?\]\);/,'').replace(/'[^']*'/g,"''");
   assert.doesNotMatch(code,/\bgrant\b|\brevoke\b|\bpolicy\b|row level security|security definer|rtw_|\bcascade\b|cron\.|create index|drop index|alter table|create or replace function/i);
   assert.deepEqual(code.match(/drop table [^;]+;/gi),['drop table if exists ops_backup.onedrive_photos_taken_fix_20261029;']);
   assert.match(rollbackSQL.trim(),/^begin;[\s\S]*commit;$/);
   for(const sql of [precheck,postcheck,snapshot])assert.doesNotMatch(sql.replace(/--.*$/gm,'').replace(/'[^']*'/g,"''"),/\b(insert|update|delete from|create|drop|alter|begin|commit|perform|reindex)\b/i);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
  });

  let pre,before,beforeDefs;
  await t.test('precheck: all yes before apply on the same definitions as production migrations',async()=>{
   pre=await kv(precheck);
   for(const k of ['new migration absent','four index definitions as expected','indexes and tables within size limit','no invalid index on the two tables','old backup absent or as expected'])assert.equal(pre[k],'예',k);
   assert.equal(pre['read only transaction'],'off');
   assert.equal((await pool.query(snapshot)).rows.filter(r=>r.kind==='index').length,4);
   before=await sizes();beforeDefs=await defs();
  });

  await t.test('whole file pasted at once stops at piece 2 (reindex cannot run in one batch) and records nothing',async()=>{
   await assert.rejects(run(migration),/cannot run inside a transaction block|cannot be executed/i);
   assert.equal(await recorded(),0);
   assert.equal(await oldBackup(),null,'piece 1 committed before the failure; safe to continue from piece 2');
   // 다음 시험을 위해 옛 백업을 되살린다(실제로는 되살릴 수 없음 — 시험 자료일 뿐).
   await pool.query('create table ops_backup.onedrive_photos_taken_fix_20261029(a int)');
  });

  await t.test('changed index definition stops piece 1 and changes nothing',async()=>{
   await pool.query('drop index public.app_cloud_items_big_src_idx; create index app_cloud_items_big_src_idx on public.app_cloud_items(workspace_id, source, size_bytes desc) where not is_folder and not trashed');
   await assert.rejects(run(parts[0]),/DB_SIZE_REINDEX_PREREQUISITE_CHANGED/);
   assert.ok(await oldBackup());
   await pool.query('drop index public.app_cloud_items_big_src_idx; create index app_cloud_items_big_src_idx on public.app_cloud_items(workspace_id, source, size_bytes desc nulls last, modified_at desc nulls last, item_id) where not is_folder and not trashed');
   // 다시 만든 색인을 다시 부풀린다(넣고 지우기).
   await pool.query(`insert into public.app_cloud_items(workspace_id,source,item_id,size_bytes,modified_at)
     select '00000000-0000-0000-0000-000000000001','gd','tmp_'||md5(g::text),g,now()-g*interval '1 second' from generate_series(1,40000) g`);
   await pool.query(`delete from public.app_cloud_items where item_id like 'tmp\\_%'`);await pool.query('vacuum public.app_cloud_items');
   before=await sizes();
  });

  await t.test('old backup that is not a plain small table stops piece 1',async()=>{
   await pool.query('insert into ops_backup.onedrive_photos_taken_fix_20261029 select g from generate_series(1,400000) g');
   const big=(await pool.query(`select pg_total_relation_size('ops_backup.onedrive_photos_taken_fix_20261029') s`)).rows[0].s;
   if(Number(big)>10*1048576){
    await assert.rejects(run(parts[0]),/DB_SIZE_REINDEX_PREREQUISITE_CHANGED/);
    assert.ok(await oldBackup());
   }
   await pool.query('truncate ops_backup.onedrive_photos_taken_fix_20261029');
  });

  await t.test('leftover invalid index stops piece 1; rollback clears it (twice ok)',async()=>{
   await pool.query(`create index app_cloud_items_pkey_ccnew on public.app_cloud_items(workspace_id, source, item_id); update pg_index set indisvalid = false where indexrelid = 'public.app_cloud_items_pkey_ccnew'::regclass`);
   await assert.rejects(run(parts[0]),/DB_SIZE_REINDEX_PREREQUISITE_CHANGED/);
   await run(rollbackSQL);await run(rollbackSQL);
   assert.equal((await pool.query(`select to_regclass('public.app_cloud_items_pkey_ccnew') r`)).rows[0].r,null);
   assert.equal((await kv(precheck))['no invalid index on the two tables'],'예');
  });

  await t.test('piece 6 before pieces 1-5 stops (old backup still there)',async()=>{
   await assert.rejects(run(parts[5]),/DB_SIZE_REINDEX_POSTCHECK_FAILED/);
   assert.equal(await recorded(),0);
  });

  await t.test('apply piece by piece: old backup gone, other backups kept, 4 indexes smaller, all definitions unchanged, recorded once; postcheck yes',async()=>{
   for(const p of parts)await run(p);
   assert.equal(await oldBackup(),null);
   assert.ok((await pool.query(`select to_regclass('ops_backup."20261214000000_app_v_1"') r`)).rows[0].r,'named backup kept');
   const after=await sizes();
   for(const n of IDX)assert.ok(after[n]<before[n],`${n} ${before[n]} -> ${after[n]}`);
   assert.deepEqual(await defs(),beforeDefs);
   assert.equal(await recorded(),1);
   const post=await kv(postcheck);
   for(const k of ['migration recorded','old backup gone','four index definitions as expected','key and unique constraints kept','no invalid index on the two tables'])assert.equal(post[k],'예',k);
   assert.equal(post['other public indexes hash'],pre['other public indexes hash']);
   // 키·유일 제약은 그대로 동작한다.
   await assert.rejects(pool.query(`insert into public.app_photo_words(workspace_id,source,item_key,word) select workspace_id,source,item_key,word from public.app_photo_words limit 1`),/app_photo_words_unique/);
   await assert.rejects(pool.query(`insert into public.app_cloud_items(workspace_id,source,item_id) select workspace_id,source,item_id from public.app_cloud_items limit 1`),/app_cloud_items_pkey/);
  });

  await t.test('second apply stops (already recorded)',async()=>{
   await assert.rejects(run(parts[0]),/DB_SIZE_REINDEX_PREREQUISITE_CHANGED/);
   await assert.rejects(run(parts[5]),/DB_SIZE_REINDEX_POSTCHECK_FAILED/);
  });

  await t.test('rollback removes the history row only; indexes stay (twice ok)',async()=>{
   await run(rollbackSQL);await run(rollbackSQL);
   assert.equal(await recorded(),0);
   assert.deepEqual(await defs(),beforeDefs);
   assert.equal((await kv(precheck))['new migration absent'],'예');
  });
 }finally{
  await closePool(pool);
  if(cluster)await cluster.stop().catch(()=>{});
 }
});
