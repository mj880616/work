// Fresh local PostgreSQL only. No Supabase, pg_cron or production credentials. All data synthetic.
// DBSIZE124(20261217130000_db_size_trim, 요청 #3646, SQL Editor 전용): 쓰임 0 색인 2개 drop, 매일 정리의 백업 사본 보관 14일 → 7일,
// 7일 지난 백업 사본 지금 한 번 drop. 매일 정리 함수는 저장소 판(docs/ops/news-body-trim-daily.apply.sql) 그대로 만들어 운영 본문 해시와 맞춘다.
// 사전 확인 → 쓰인 색인이면 멈춤 → 적용 → 사후 확인 → 7일 규칙(기록 없는·이름 규칙 밖·최근 사본은 남김) → 두 번째 적용 멈춤 → rollback(두 번, 14일 판).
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
const version='20261217130000',name='db_size_trim',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const setup=`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema supabase_migrations;
  create table supabase_migrations.schema_migrations(version text primary key, statements text[], name text);
  create schema cron;
  create table cron.job(jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean default true);
  create table cron.job_run_details(runid bigserial primary key, jobid bigint, command text, status text, start_time timestamptz, end_time timestamptz);
  insert into cron.job(jobname,schedule,command) values('web2_retention_daily','43 17 * * *','select private.app_retention_daily()');
  create schema private; create schema ops_backup;
  create table private.app_ops_backup_seen(name text primary key, first_seen_at timestamptz not null default now(),
    constraint app_ops_backup_seen_name_check check (name ~ '^[0-9]{14}_[a-z0-9_]+_[0-9]+$' and char_length(name) <= 63));
  create function public.app_news_prune(timestamptz, integer) returns integer language sql as 'select 0';
  create function public.app_news_trim_bodies(timestamptz, integer) returns integer language sql as 'select 0';
  create function public.app_outside_prune(timestamptz, integer) returns integer language sql as 'select 0';
  create table public.app_cloud_items(workspace_id uuid not null, source text not null, item_id text not null, parent_id text,
    is_folder boolean not null default false, trashed boolean not null default false, size_bytes bigint, modified_at timestamptz,
    primary key (workspace_id, source, item_id));
  create index app_cloud_items_modified_idx on public.app_cloud_items(workspace_id, modified_at desc) where not is_folder and not trashed;
  create index app_cloud_items_recent_src_idx on public.app_cloud_items(workspace_id, source, modified_at desc nulls last, item_id) where not is_folder and not trashed;
  create index app_cloud_items_big_src_idx on public.app_cloud_items(workspace_id, source, size_bytes desc nulls last, modified_at desc nulls last, item_id) where not is_folder and not trashed;
  create table public.app_news_articles(id uuid primary key default gen_random_uuid(), published_at timestamptz, scrapped_at timestamptz, created_at timestamptz default now());
  create index app_news_articles_list_idx on public.app_news_articles(coalesce(published_at, scrapped_at, created_at) desc);
  insert into public.app_cloud_items(workspace_id,source,item_id,modified_at)
    select '00000000-0000-0000-0000-000000000001','gd','f'||g, now()-g*interval '1 hour' from generate_series(1,50) g;`;
const backups=[
 // [표 이름, 처음 본 날(일 전) 또는 null(기록 안 함), migration 기록 여부]
 ['20261201000000_app_x_1',10,true],   // 7일 지남 + 기록 → 지움
 ['20261203000000_app_y_2',8,true],    // 7일 지남 + 기록 → 지움
 ['20261209000000_app_w_1',12,false],  // 7일 지남, 기록 없음 → 남김(사람이 봄)
 ['20261214000000_app_v_1',3,true],    // 최근 → 남김(되돌리기 경로)
 ['onedrive_photos_taken_fix_20261029',null,false], // 이름 규칙 밖 → 남김
];

test('db size trim: SQL Editor only, unused indexes dropped, ops_backup 7-day rule, stops when used or changed, rollback to 14 days',{timeout:120000},async t=>{
 let cluster,pool,port,password;
 const {default:EmbeddedPostgres}=await import('embedded-postgres');
 const directory=await mkdtemp(join(tmpdir(),'db-size-trim-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));port=sock.address().port;await new Promise(r=>sock.close(r));
 password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(setup);
  // 매일 정리 함수: 운영과 같은 저장소 판(14일)을 그대로 만든다.
  const trimApply=await read('docs/ops/news-body-trim-daily.apply.sql');
  const fn=trimApply.match(/create or replace function private\.app_retention_daily\(\)[\s\S]*?\$retention\$;/i)[0];
  await pool.query(fn);
  await pool.query('revoke all on function private.app_retention_daily() from public, anon, authenticated, service_role');
  for(const [tbl,days,rec] of backups){
   await pool.query(`create table ops_backup."${tbl}"(a int); insert into ops_backup."${tbl}" values (1)`);
   if(days!==null)await pool.query(`insert into private.app_ops_backup_seen(name,first_seen_at) values ($1, now() - $2 * interval '1 day')`,[tbl,days]);
   if(rec)await pool.query(`insert into supabase_migrations.schema_migrations(version,name) values ($1,'x') on conflict do nothing`,[tbl.slice(0,14)]);
  }
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const run=async sql=>{const c=await pool.connect();try{return await c.query(sql);}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const kv=async sql=>Object.fromEntries((await pool.query(sql)).rows.map(r=>[r.item,r.value]));
  const backupNames=async()=>(await pool.query(`select relname from pg_class where relnamespace='ops_backup'::regnamespace and relkind='r' order by 1`)).rows.map(r=>r.relname);
  const srcMd5=async()=>(await pool.query(`select md5(prosrc) m from pg_proc where oid='private.app_retention_daily()'::regprocedure`)).rows[0].m;

  await t.test('files: SQL Editor only (workflow rejects), one begin/commit, one history row, no grants/policies/rtw, checks are read-only, summary 3 lines',()=>{
   for(const mode of ['apply','dry-run'])assert.throws(()=>prepareMigration({mode,version,runId:'1',root}),undefined,mode);
   const body=migration.replace(/^--.*\n/gm,'').trim();
   assert.match(body,/^begin;/);assert.match(body,/commit;$/);
   assert.equal((migration.match(/^begin;$/gm)||[]).length,1);assert.equal((migration.match(/^commit;$/gm)||[]).length,1);
   assert.equal((migration.match(/insert into supabase_migrations\.schema_migrations/g)||[]).length,1);
   const code=migration.replace(/--.*$/gm,'').replace(/insert into supabase_migrations\.schema_migrations[\s\S]*?\]\);/,'');
   assert.doesNotMatch(code,/\bgrant\b|\bpolicy\b|row level security|security definer|rtw_|\bcascade\b|cron\.(un)?schedule/i);
   assert.deepEqual(code.match(/drop index [^;]+;/gi),['drop index public.app_cloud_items_modified_idx;','drop index public.app_news_articles_list_idx;']);
   assert.match(rollbackSQL.trim(),/^begin;[\s\S]*commit;$/);
   for(const sql of [precheck,postcheck,snapshot])assert.doesNotMatch(sql.replace(/--.*$/gm,''),/\b(insert|update|delete from|create|drop|alter|begin|commit|perform)\b/i);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
  });

  await t.test('function source in the test equals production hash (repo version), and only 14 → 7 differs',async()=>{
   assert.equal(await srcMd5(),'4fb863fc9fabc60cd7899fe59308ac0e');
   const newBody=migration.match(/as \$retention\$([\s\S]*?)\$retention\$/)[1];
   const oldBody=fn.match(/as \$retention\$([\s\S]*?)\$retention\$/)[1];
   assert.equal(newBody,oldBody.replace("interval '14 days'","interval '7 days'"));
   assert.notEqual(newBody,oldBody);
  });

  let pre;
  await t.test('precheck: all yes before apply, past-7-day backups counted (recorded and named only)',async()=>{
   pre=await kv(precheck);
   for(const k of ['new migration absent','cloud modified index present unused','news list index present unused','indexes not unique or constraint',
    'retention function 14-day version','retention function owner-only','backup seen table present'])assert.equal(pre[k],'예',k);
   assert.equal(pre['ops_backup tables'],'5');assert.equal(pre['ops_backup past 7-day rule'],'2');
   assert.equal((await pool.query(snapshot)).rows.filter(r=>r.kind==='index').length,2);
  });

  await t.test('changed retention function stops and changes nothing',async()=>{
   await pool.query(fn.replace("interval '14 days'","interval '15 days'"));
   await assert.rejects(run(migration),/DB_SIZE_TRIM_PREREQUISITE_CHANGED/);
   await pool.query(fn);
   assert.equal(await srcMd5(),'4fb863fc9fabc60cd7899fe59308ac0e');
   assert.equal((await backupNames()).length,5);
   assert.ok((await pool.query(`select to_regclass('public.app_cloud_items_modified_idx') i`)).rows[0].i);
  });

  await t.test('apply: indexes gone, function 7-day and still owner-only, only recorded+named backups past 7 days dropped; postcheck yes',async()=>{
   await run(migration);
   const post=await kv(postcheck);
   for(const k of ['migration recorded','cloud modified index gone','news list index gone','cloud recent and big indexes kept','retention function 7-day version',
    'retention function owner-only','retention schedule unchanged','no backup past 7-day rule'])assert.equal(post[k],'예',k);
   assert.equal(post['other public indexes hash'],pre['other public indexes hash']);
   assert.deepEqual(await backupNames(),['20261209000000_app_w_1','20261214000000_app_v_1','onedrive_photos_taken_fix_20261029']);
   assert.equal(await srcMd5(),'942ed305dc70a22e1ede8851e0b93952');
   assert.equal((await pool.query(`select count(*)::int n from private.app_ops_backup_seen`)).rows[0].n,2,'seen rows for dropped tables removed');
  });

  await t.test('daily job keeps the 7-day rule from now on',async()=>{
   await pool.query(`update private.app_ops_backup_seen set first_seen_at = now() - interval '8 days' where name = '20261214000000_app_v_1'`);
   const out=(await pool.query('select private.app_retention_daily() r')).rows[0].r;
   assert.equal(out.backups,1);
   assert.deepEqual(await backupNames(),['20261209000000_app_w_1','onedrive_photos_taken_fix_20261029']);
  });

  await t.test('second apply stops (already recorded)',async()=>{
   await assert.rejects(run(migration),/DB_SIZE_TRIM_PREREQUISITE_CHANGED/);
  });

  await t.test('rollback: indexes back with the same definitions, function back to 14 days, history removed; twice ok',async()=>{
   await run(rollbackSQL);await run(rollbackSQL);
   const defs=(await pool.query(`select indexname, indexdef from pg_indexes where indexname in ('app_cloud_items_modified_idx','app_news_articles_list_idx') order by 1`)).rows;
   assert.deepEqual(defs.map(r=>r.indexdef),[
    'CREATE INDEX app_cloud_items_modified_idx ON public.app_cloud_items USING btree (workspace_id, modified_at DESC) WHERE ((NOT is_folder) AND (NOT trashed))',
    'CREATE INDEX app_news_articles_list_idx ON public.app_news_articles USING btree (COALESCE(published_at, scrapped_at, created_at) DESC)']);
   assert.equal(await srcMd5(),'4fb863fc9fabc60cd7899fe59308ac0e');
   assert.equal((await pool.query(`select has_function_privilege('authenticated','private.app_retention_daily()','execute') a`)).rows[0].a,false);
   assert.equal((await pool.query(`select count(*)::int n from supabase_migrations.schema_migrations where version='${version}'`)).rows[0].n,0);
   const again=await kv(precheck);
   for(const k of ['new migration absent','cloud modified index present unused','news list index present unused','retention function 14-day version'])assert.equal(again[k],'예',k);
  });

  await t.test('an index that has been used stops the apply',async()=>{
   const c=await pool.connect();
   try{
    await c.query('set enable_seqscan = off; set enable_bitmapscan = off');
    await c.query(`select item_id from public.app_cloud_items where workspace_id='00000000-0000-0000-0000-000000000001' and not is_folder and not trashed order by modified_at desc limit 3`);
    await c.query(`select id from public.app_news_articles order by coalesce(published_at, scrapped_at, created_at) desc limit 1`);
    await c.query('select pg_stat_force_next_flush()');
   }finally{c.release();}
   let used=0;
   for(let i=0;i<50&&!used;i++){
    used=(await pool.query(`select coalesce(sum(idx_scan),0)::int n from pg_stat_user_indexes where indexrelname in ('app_cloud_items_modified_idx','app_news_articles_list_idx')`)).rows[0].n;
    if(!used)await new Promise(r=>setTimeout(r,100));
   }
   assert.ok(used>0,'statistics show the index was used');
   await assert.rejects(run(migration),/DB_SIZE_TRIM_PREREQUISITE_CHANGED/);
   assert.ok((await pool.query(`select to_regclass('public.app_cloud_items_modified_idx') i`)).rows[0].i);
  });
 }finally{
  await closePool(pool);
  if(cluster)await cluster.stop().catch(()=>{});
 }
});
