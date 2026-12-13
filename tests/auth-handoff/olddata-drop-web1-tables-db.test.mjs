// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// OLDDATA(20261213130100, 요청 #3646): 옛 Web1 표 2개를 ops_backup에 백업한 뒤 지움. SQL Editor 전용(drop table).
// 합성 표(저장소 밖에서 만든 표를 본뜸: 자동 번호·정책(허용+좁히기)·읽기 권한)로 사전 확인 → 적용 → 사본 줄 수·정책·권한 JSON → rollback(표·값·정책·권한 복원)
// → 부르는 곳(뷰·다른 표 정책·함수 본문·외래 키·cron 명령·트리거)이 하나라도 있으면 아무것도 지우지 않고 멈춤을 확인한다.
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
const version='20261213130100',name='olddata_drop_web1_tables',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const setup=`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema supabase_migrations;
  create table supabase_migrations.schema_migrations(version text primary key, statements text[], name text);
  create schema cron;
  create table cron.job(jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean default true, username text default current_user);
  insert into cron.job(jobname,schedule,command) values('web2_feed_tick','* * * * *','select 1');
  create table public.main_project_archive_state(card_key text primary key, archived boolean not null default false, updated_at timestamptz default now());
  alter table public.main_project_archive_state enable row level security;
  create policy archive_state_read on public.main_project_archive_state for select to anon, authenticated using (true);
  grant select on public.main_project_archive_state to anon, authenticated;
  create table public.main_upcoming_events(id bigserial primary key, start_date date not null, end_date date, title text not null, detail text, updated_at timestamptz default now());
  alter table public.main_upcoming_events enable row level security;
  create policy "Public read upcoming events" on public.main_upcoming_events for select using (true);
  create policy narrow_read on public.main_upcoming_events as restrictive for select to anon using (title <> 'x');
  grant select on public.main_upcoming_events to anon;
  insert into public.main_project_archive_state(card_key,archived) values ('a',true),('b',false);
  insert into public.main_upcoming_events(start_date,title) values ('2026-01-01','가'),('2026-02-01','나'),('2026-03-01','다');`;

test('olddata drop web1 tables: backup first, drop only when nothing calls them, rollback restores',{timeout:120000},async t=>{
 let cluster,pool,port,password;
 const {default:EmbeddedPostgres}=await import('embedded-postgres');
 const directory=await mkdtemp(join(tmpdir(),'olddata-web1-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));port=sock.address().port;await new Promise(r=>sock.close(r));
 password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(setup);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const run=async sql=>{const c=await pool.connect();try{return await c.query(sql);}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const tableCount=async()=>(await pool.query(`select count(*)::int n from pg_class where relnamespace='public'::regnamespace and relname in ('main_project_archive_state','main_upcoming_events')`)).rows[0].n;
  const clean=async()=>{await pool.query('delete from supabase_migrations.schema_migrations');await pool.query('drop schema if exists ops_backup cascade');};

  await t.test('files: SQL Editor only (workflow rejects), one begin/commit, one history row, no rtw/grants to API roles, summary 3 lines',()=>{
   for(const mode of ['apply','dry-run'])assert.throws(()=>prepareMigration({mode,version,runId:'1',root}),undefined,mode);
   const body=migration.replace(/^--.*\n/gm,'').trim();
   assert.match(body,/^begin;/);assert.match(body,/commit;$/);
   assert.equal((migration.match(/^begin;$/gm)||[]).length,1);assert.equal((migration.match(/^commit;$/gm)||[]).length,1);
   assert.equal((migration.match(/insert into supabase_migrations\.schema_migrations/g)||[]).length,1);
   assert.doesNotMatch(migration.replace(/--.*$/gm,''),/\bcascade\b.*drop|drop table[^;]*cascade|rtw_/i,'drop has no CASCADE');
   assert.match(rollbackSQL.trim(),/^begin;[\s\S]*commit;$/);
   for(const sql of [precheck,postcheck,snapshot])assert.doesNotMatch(sql.replace(/--.*$/gm,''),/\b(insert|update|delete from|create|drop|alter|begin|commit|perform)\b/i);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
  });

  let before;
  await t.test('precheck: new migration absent, no blockers on either table, own policies not counted',async()=>{
   const rows=(await pool.query(precheck)).rows;
   assert.equal(rows.find(r=>r.item==='new migration absent').value,'예');
   for(const r of rows.filter(r=>r.item.startsWith('blockers')))assert.equal(r.value,'0',r.item+' '+r.target);
   assert.equal(rows.find(r=>r.item==='own policies (not counted)'&&r.target==='main_upcoming_events').value,'2');
   assert.equal(rows.find(r=>r.item==='rows'&&r.target==='main_upcoming_events').value,'3');
   before=(await pool.query(snapshot)).rows.map(r=>[r.kind,r.name,r.definition].join(' | ')).join('\n');
  });

  await t.test('any caller stops the drop and leaves both tables untouched (view, other-table policy, function body, FK, cron command, trigger)',async()=>{
   const cases=[
    ['view','create view public.v_x as select * from public.main_upcoming_events','drop view public.v_x'],
    ['other-table policy','create table public.o(a int); alter table public.o enable row level security; create policy p on public.o using (exists(select 1 from public.main_upcoming_events))','drop table public.o'],
    ['function body',"create function public.f_x() returns int language sql as 'select count(*)::int from main_project_archive_state'",'drop function public.f_x()'],
    ['fk','create table public.child(x text references public.main_project_archive_state(card_key))','drop table public.child'],
    ['cron command',"update cron.job set command='delete from main_upcoming_events'","update cron.job set command='select 1'"],
    ['trigger',"create function public.tf() returns trigger language plpgsql as 'begin return new; end'; create trigger tg before insert on public.main_upcoming_events for each row execute function public.tf()",'drop trigger tg on public.main_upcoming_events; drop function public.tf()'],
   ];
   for(const [label,up,down] of cases){
    await pool.query(up);
    await assert.rejects(run(migration),/OLDDATA_WEB1_DEPENDENTS_FOUND/,label);
    assert.equal(await tableCount(),2,label+': tables kept');
    assert.equal((await pool.query('select count(*)::int n from supabase_migrations.schema_migrations')).rows[0].n,0,label+': no history');
    assert.equal((await pool.query(`select to_regnamespace('ops_backup') is null or not exists(select 1 from pg_class where relnamespace='ops_backup'::regnamespace) as none`)).rows[0].none,true,label+': no backup left (transaction rolled back)');
    await pool.query(down);
   }
  });

  await t.test('apply: tables gone, backups with matching rows, API roles cannot read backups, history recorded; postcheck yes',async()=>{
   await run(migration);
   assert.equal(await tableCount(),0);
   const post=Object.fromEntries((await pool.query(postcheck)).rows.map(r=>[r.item,r.value]));
   assert.equal(post['tables gone'],'예');assert.equal(post['backups present'],'2');assert.equal(post['backup rows match'],'예');
   assert.equal(post['backup not readable by API roles'],'예');assert.equal(post['migration recorded'],'예');
   assert.equal(post['backup rows 20261213130100_main_upcoming_events_1'],'3');
   const meta=JSON.parse((await pool.query(`select obj_description('ops_backup."20261213130100_main_upcoming_events_1"'::regclass,'pg_class') d`)).rows[0].d);
   assert.equal(meta.rls,true);assert.equal(meta.policies.length,2);assert.ok(meta.grants.some(g=>/to anon$/.test(g)));
  });

  await t.test('second apply stops (already recorded)',async()=>{
   await assert.rejects(run(migration),/OLDDATA_WEB1_PREREQUISITE_CHANGED/);
  });

  await t.test('rollback restores rows, policies, RLS and grants (serial becomes identity), twice ok',async()=>{
   await run(rollbackSQL);await run(rollbackSQL);
   assert.equal(await tableCount(),2);
   assert.equal((await pool.query('select count(*)::int n from public.main_upcoming_events')).rows[0].n,3);
   assert.equal((await pool.query('select count(*)::int n from public.main_project_archive_state')).rows[0].n,2);
   await pool.query(`insert into public.main_upcoming_events(start_date,title) values ('2026-04-01','라')`);
   assert.deepEqual((await pool.query('select id::int from public.main_upcoming_events order by id')).rows.map(r=>r.id),[1,2,3,4]);
   assert.deepEqual((await pool.query(`select polname from pg_policy where polrelid='public.main_upcoming_events'::regclass order by 1`)).rows.map(r=>r.polname),['Public read upcoming events','narrow_read']);
   assert.equal((await pool.query(`select relrowsecurity r from pg_class where oid='public.main_upcoming_events'::regclass`)).rows[0].r,true);
   assert.equal((await pool.query(`select has_table_privilege('anon','public.main_upcoming_events','select') a, has_table_privilege('anon','public.main_upcoming_events','insert') i`)).rows[0].a,true);
   assert.equal((await pool.query(`select has_table_privilege('anon','public.main_upcoming_events','insert') i`)).rows[0].i,false);
   assert.equal((await pool.query(`select count(*)::int n from supabase_migrations.schema_migrations where version='${version}'`)).rows[0].n,0);
   await pool.query('delete from public.main_upcoming_events where id=4');
  });

  await t.test('without a backup the rollback stops instead of guessing',async()=>{
   await clean();
   await pool.query('drop table public.main_upcoming_events; drop table public.main_project_archive_state');
   await assert.rejects(run(rollbackSQL),/OLDDATA_WEB1_ROLLBACK_NO_BACKUP/);
  });
 }finally{
  await closePool(pool);
  if(cluster)await cluster.stop().catch(()=>{});
 }
});
