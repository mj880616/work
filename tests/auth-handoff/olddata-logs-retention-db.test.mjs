// Fresh local PostgreSQL only. No Supabase, pg_cron or production credentials. All data synthetic.
// OLDDATA(20261213130000, 요청 #3646): 쌓이기만 하던 기록 표 5개를 180일(AI 사용량 13개월) 넘은 줄만 매일 지우는 예약 1개 + 함수 1개.
// 시험 PostgreSQL에는 pg_cron이 없다 → 같은 이름·같은 모양의 가짜 cron 스키마를 만든다.
// 사전 확인 → 적용(승인형 workflow가 받음) → 사후 확인 → 예약 명령 실행(기간 지난 줄만 지움, keep=true 사진 줄·최근 줄은 남김) → 기간 지난 줄이 있으면 적용이 멈춤 → rollback(두 번).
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
const version='20261213130000',name='olddata_logs_retention',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const setup=`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema supabase_migrations;
  create table supabase_migrations.schema_migrations(version text primary key, statements text[], name text);
  create schema private;
  create schema cron;
  create table cron.job(jobid bigserial primary key, schedule text not null, command text not null, nodename text default 'localhost', nodeport int default 5432,
    database text default current_database(), username text default current_user, active boolean default true, jobname text unique);
  create table cron.job_run_details(jobid bigint, runid bigserial primary key, status text, start_time timestamptz, end_time timestamptz);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as
    $f$ insert into cron.job(jobname,schedule,command) values(job_name,schedule,command)
        on conflict (jobname) do update set schedule=excluded.schedule, command=excluded.command returning jobid $f$;
  create function cron.unschedule(job_name text) returns boolean language plpgsql as
    $f$ begin delete from cron.job where jobname=job_name; if not found then raise exception 'could not find valid entry for job %', job_name; end if; return true; end $f$;
  select cron.schedule('web2_feed_tick','* * * * *','select 1');
  create table public.app_push_log(workspace_id uuid, sent_at timestamptz not null default now());
  create table public.app_ai_usage_events(id uuid default gen_random_uuid(), created_at timestamptz not null default now());
  create table public.app_library_move_log(id uuid default gen_random_uuid(), created_at timestamptz not null default now());
  create table public.app_phone_trash_log(id uuid default gen_random_uuid(), trashed_at timestamptz not null default now(), keep boolean not null default false);
  create table public.app_mcp_read_log(id uuid default gen_random_uuid(), called_at timestamptz not null default now());
  insert into public.app_push_log(sent_at) values (now()-interval '10 days');`;

test('olddata logs retention: one function, one job, deletes only rows past cutoff, stops when rows already past, rollback',{timeout:120000},async t=>{
 let cluster,pool,port,password;
 const {default:EmbeddedPostgres}=await import('embedded-postgres');
 const directory=await mkdtemp(join(tmpdir(),'olddata-logs-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));port=sock.address().port;await new Promise(r=>sock.close(r));
 password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false,options:'-c cron.timezone=GMT'}));
  await pool.query(setup);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const items=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const run=async sql=>{const c=await pool.connect();try{return await c.query(sql);}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const snap=async()=>(await pool.query(snapshot)).rows.map(r=>[r.kind,r.name,r.definition].join(' | ')).join('\n');

  await t.test('files: workflow accepts apply/dry-run, one begin/commit, one history row, no widened access, summary 3 lines',()=>{
   for(const mode of ['apply','dry-run'])assert.equal(prepareMigration({mode,version,runId:'1',root}).flow,'full',mode);
   assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}),undefined,'rollback is SQL Editor only');
   const body=migration.replace(/^--.*\n/gm,'').trim();
   assert.match(body,/^begin;/);assert.match(body,/commit;$/);
   assert.equal((migration.match(/^begin;$/gm)||[]).length,1);assert.equal((migration.match(/^commit;$/gm)||[]).length,1);
   assert.equal((migration.match(/insert into supabase_migrations\.schema_migrations/g)||[]).length,1);
   assert.match(rollbackSQL.trim(),/^begin;[\s\S]*commit;$/);
   const code=[migration,precheck,postcheck,snapshot,rollbackSQL].join('\n').replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/security definer|\bgrant\b|\bto (anon|public|authenticated)\b|disable row level security|create policy|rtw_|extension|vault|https?:\/\//i);
   assert.equal((code.match(/select cron\.schedule\(/g)||[]).length,1,'only one schedule call');
   assert.doesNotMatch(migration.replace(/--.*$/gm,''),/\b(app_news_|app_feed_|app_csp_|app_mcp_write_log|_runs\b)/,'no excluded tables');
   for(const sql of [precheck,postcheck,snapshot])assert.doesNotMatch(sql.replace(/--.*$/gm,'').replace(/\$cmd\$[\s\S]*?\$cmd\$/g,''),/\b(insert|update|delete from|create|drop|alter|begin|commit|perform)\b/i);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
  });

  let pre,before;
  await t.test('precheck all yes, nothing past cutoff; snapshot before',async()=>{
   pre=items((await pool.query(precheck)).rows);
   for(const k of ['pg_cron ready','cron timezone UTC','private schema present','prune function absent','prune job absent','new migration absent','target tables present','phone trash keep column'])assert.equal(pre[k],'예',k);
   assert.equal(pre['rows past cutoff'],'0');
   before=await snap();
  });

  await t.test('apply: one job at 19:13 UTC, function not callable by API roles, other jobs unchanged; postcheck yes',async()=>{
   await run(migration);
   const post=items((await pool.query(postcheck)).rows);
   for(const k of ['prune job 1','prune job schedule 19:13 UTC active','prune job command','prune function present','prune function not callable by API roles','migration recorded'])assert.equal(post[k],'예',k);
   assert.equal(post['other cron jobs hash'],pre['other cron jobs hash']);
   assert.equal((await pool.query('select count(*)::int n from cron.job')).rows[0].n,2);
  });

  await t.test('job command deletes only rows past cutoff (AI usage 13 months, keep=true photo rows kept)',async()=>{
   await pool.query(`
     insert into public.app_push_log(sent_at) values (now()-interval '200 days'),(now()-interval '170 days');
     insert into public.app_ai_usage_events(created_at) values (now()-interval '400 days'),(now()-interval '300 days');
     insert into public.app_library_move_log(created_at) values (now()-interval '181 days'),(now()-interval '5 days');
     insert into public.app_phone_trash_log(trashed_at,keep) values (now()-interval '300 days',true),(now()-interval '300 days',false),(now()-interval '10 days',false);
     insert into public.app_mcp_read_log(called_at) values (now()-interval '190 days'),(now()-interval '1 day');`);
   const cmd=(await pool.query(`select command from cron.job where jobname='web2_old_logs_prune'`)).rows[0].command;
   const out=(await pool.query(cmd)).rows[0].app_old_logs_prune;
   assert.deepEqual(out,{push_log:1,ai_usage:1,library_move:1,phone_trash:1,mcp_read:1});
   const n=async tbl=>(await pool.query(`select count(*)::int n from public.${tbl}`)).rows[0].n;
   assert.equal(await n('app_push_log'),2);assert.equal(await n('app_ai_usage_events'),1);assert.equal(await n('app_library_move_log'),1);
   assert.equal(await n('app_phone_trash_log'),2);assert.equal(await n('app_mcp_read_log'),1);
   assert.equal((await pool.query(`select count(*)::int n from public.app_phone_trash_log where keep`)).rows[0].n,1,'keep=true row kept');
  });

  await t.test('second apply stops; rows already past the cutoff stop a fresh apply',async()=>{
   await assert.rejects(run(migration),/OLDDATA_RETENTION_PREREQUISITE_CHANGED/);
   await run(rollbackSQL);
   await pool.query(`insert into public.app_mcp_read_log(called_at) values (now()-interval '200 days')`);
   await assert.rejects(run(migration),/OLDDATA_RETENTION_OLD_ROWS_PRESENT/);
   assert.equal((await pool.query(`select count(*)::int n from cron.job where jobname='web2_old_logs_prune'`)).rows[0].n,0);
   await pool.query(`delete from public.app_mcp_read_log where called_at < now()-interval '180 days'`);
   await run(migration);
  });

  await t.test('rollback removes only this job, function and history row, twice ok',async()=>{
   await run(rollbackSQL);await run(rollbackSQL);
   assert.equal((await pool.query(`select to_regprocedure('private.app_old_logs_prune()') is null as gone`)).rows[0].gone,true);
   assert.equal(await snap(),before);
   const again=items((await pool.query(precheck)).rows);
   assert.equal(again['other cron jobs hash'],pre['other cron jobs hash']);
   assert.equal(again['prune job absent'],'예');assert.equal(again['new migration absent'],'예');
  });
 }finally{
  await closePool(pool);
  if(cluster)await cluster.stop().catch(()=>{});
 }
});
