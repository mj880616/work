// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// CC130(20261219210000_db_size_slim_indexes, 요청 #3646, SQL Editor 전용): 파일 묶음 색인을 item_id 없는 작은 색인으로, 겹친 색인 2개 drop.
// 지키는 것: 묶음 결과·순서가 적용 앞뒤로 같음(같은 크기·시각·빈 값 포함), 새 색인을 탐, 사진 낱말 읽기는 유일 색인이 대신함, 정의가 다르면 멈춤, 되돌리기.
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
const version='20261219210000',stem=version+'_db_size_slim_indexes';
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const WS='00000000-0000-0000-0000-000000000001';
const setup=`
  create schema supabase_migrations;
  create table supabase_migrations.schema_migrations(version text primary key, statements text[], name text);
  create table public.app_cloud_items(workspace_id uuid not null, source text not null, item_id text not null,
    is_folder boolean not null default false, trashed boolean not null default false, size_bytes bigint, modified_at timestamptz,
    primary key (workspace_id, source, item_id));
  create index app_cloud_items_size_idx on public.app_cloud_items(workspace_id, size_bytes desc) where not is_folder and not trashed;
  create index app_cloud_items_recent_src_idx on public.app_cloud_items(workspace_id, source, modified_at desc nulls last, item_id) where not is_folder and not trashed;
  create index app_cloud_items_big_src_idx on public.app_cloud_items(workspace_id, source, size_bytes desc nulls last, modified_at desc nulls last, item_id) where not is_folder and not trashed;
  create table public.app_photo_words(id uuid primary key default gen_random_uuid(), workspace_id uuid not null, source text not null, item_key text not null, word text not null,
    constraint app_photo_words_unique unique (workspace_id, source, item_key, word));
  create index app_photo_words_item_idx on public.app_photo_words(workspace_id, source, item_key);
  insert into public.app_cloud_items(workspace_id,source,item_id,is_folder,trashed,size_bytes,modified_at)
    select '${WS}', case when g%5=0 then 'od' else 'gd' end, md5(g::text), g%97=0, g%89=0,
      case when g%41=0 then null else (g*7919)%3000 end, case when g%53=0 then null else '2026-01-01'::timestamptz+((g*31)%9000)*interval '1 minute' end
    from generate_series(1,20000) g;
  insert into public.app_photo_words(workspace_id,source,item_key,word) select '${WS}','phone','k'||(g/10),'w'||g from generate_series(1,20000) g;
  analyze;`;
const ORDER={big:'i.size_bytes desc nulls last, i.modified_at desc nulls last, i.item_id',recent:'i.modified_at desc nulls last, i.item_id'};
const shelf=(s,src,limit)=>`select i.item_id from public.app_cloud_items i where i.workspace_id='${WS}' and i.source='${src}' and not i.is_folder and not i.trashed order by ${ORDER[s]} limit ${limit}`;

test('slim shelf indexes: same rows and order, covered lookups, stops when changed, rollback',{timeout:120000},async t=>{
 let cluster,pool;
 const {default:EmbeddedPostgres}=await import('embedded-postgres');
 const directory=await mkdtemp(join(tmpdir(),'db-size-slim-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none'],onLog(){},onError(){}});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(setup);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const run=async sql=>{const c=await pool.connect();try{return await c.query(sql);}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const kv=async sql=>Object.fromEntries((await pool.query(sql)).rows.map(r=>[r.item,r.value]));
  const yes=(sql,got)=>{const keys=[...sql.matchAll(/^-- expect: (.+) = 예$/gm)].map(m=>m[1]);assert.equal(keys.length,5);for(const k of keys)assert.equal(got[k],'예',k);};
  const shelves=async()=>{const out={};for(const s of ['big','recent'])for(const src of ['od','gd'])for(const n of [1,100,300,20000])out[`${s} ${src} ${n}`]=(await pool.query(shelf(s,src,n))).rows.map(r=>r.item_id);return out;};
  const defs=async()=>(await pool.query("select indexname,indexdef from pg_indexes where schemaname='public' order by 1")).rows;
  const plan=async sql=>(await pool.query('explain '+sql)).rows.map(r=>r['QUERY PLAN']).join('\n');

  await t.test('files: SQL Editor only, one transaction, read-only checks, three summary lines',()=>{
   for(const mode of ['apply','dry-run'])assert.throws(()=>prepareMigration({mode,version,runId:'1',root}),undefined,mode);
   assert.match(migration.trim(),/^begin;[\s\S]*commit;$/);
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code.replace(/insert into supabase_migrations[\s\S]*?\]\);/,''),/\bgrant\b|\bpolicy\b|row level security|security definer|rtw_|\bcascade\b|\btable\s+public/i);
   for(const sql of [precheck,postcheck,snapshot])assert.doesNotMatch(sql.replace(/--.*$/gm,'').replace(/'[^']*'/g,"''"),/\b(insert|update|delete|create|drop|alter|begin|commit)\b/i);
   assert.equal(summary.trim().split('\n').length,3);
  });

  const before=await shelves(),defsBefore=await defs(),pre=await kv(precheck);
  await t.test('precheck yes; a changed index definition stops and changes nothing',async()=>{
   yes(precheck,pre);
   await pool.query('drop index public.app_cloud_items_size_idx; create index app_cloud_items_size_idx on public.app_cloud_items(workspace_id, size_bytes) where not is_folder and not trashed');
   await assert.rejects(run(migration),/DB_SIZE_SLIM_PREREQUISITE_CHANGED/);
   await pool.query('drop index public.app_cloud_items_size_idx; create index app_cloud_items_size_idx on public.app_cloud_items(workspace_id, size_bytes desc) where not is_folder and not trashed');
   assert.deepEqual(await defs(),defsBefore);
  });

  await t.test('apply: postcheck yes, same rows in the same order, slim indexes and the unique index are used, second apply stops',async()=>{
   await run(migration);
   const post=await kv(postcheck);yes(postcheck,post);
   assert.equal(post['other public indexes hash'],pre['other public indexes hash']);
   assert.deepEqual(await shelves(),before);
   for(const [s,idx] of [['big','app_cloud_items_big_idx'],['recent','app_cloud_items_recent_idx']])for(const src of ['od','gd'])assert.match(await plan(shelf(s,src,100)),new RegExp(idx+'\\b'));
   assert.match(await plan(`select word from public.app_photo_words where workspace_id='${WS}' and source='phone' and item_key='k77'`),/app_photo_words_unique/);
   await assert.rejects(run(migration),/DB_SIZE_SLIM_PREREQUISITE_CHANGED/);
  });

  await t.test('rollback twice: old definitions back, history removed, can apply again',async()=>{
   await run(rollbackSQL);await run(rollbackSQL);
   assert.deepEqual(await defs(),defsBefore);
   yes(precheck,await kv(precheck));
   await run(migration);yes(postcheck,await kv(postcheck));
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
