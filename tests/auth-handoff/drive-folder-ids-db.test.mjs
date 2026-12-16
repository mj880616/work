// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic (가짜 드라이브 id).
// DRVFIX(20261215120000_drive_folder_ids): 앱 폴더 id 칸 넷 + 작업공간 잠금 표·함수(서버 키 전용).
// - 승인형 DB workflow 규칙을 통과하고(dry-run은 아무것도 안 바꿈), apply 뒤 사후 확인이 모두 예. 두 번째 apply는 멈춤.
// - 기존 설정 표의 권한·정책·자료는 그대로. 새 칸은 드라이브 id 모양만 받는다.
// - 잠금: 처음 잡으면 잠금표, 시간이 남은 동안 두 번째는 null, 풀거나 시간이 지나면 다시 잡힌다. 남의 잠금표로는 못 푼다.
// - anon·authenticated는 잠금 표·함수에 닿지 못한다. service_role도 표는 직접 못 읽고 함수로만.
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
const version='20261215120000',name='drive_folder_ids',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
// 운영과 같은 앞 모양(설정 표는 저장소에 원 정의가 없어 운영 칸 모양을 본뜸: 주인 정책 + 서버 키).
const prerequisites=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  create table public.app_drive_settings(workspace_id uuid primary key references public.app_workspaces(id) on delete cascade,
    root_folder_id text, library_folder_id text, meetings_folder_id text, basket_folder_id text, updated_at timestamptz not null default now());
  alter table public.app_drive_settings enable row level security;
  revoke all on table public.app_drive_settings from public, anon, authenticated, service_role;
  grant select on table public.app_drive_settings to authenticated;
  grant select, insert, update, delete on table public.app_drive_settings to service_role;
  create policy synthetic_owner_read on public.app_drive_settings for select to authenticated using (private.app_is_workspace_owner(workspace_id));
  insert into supabase_migrations.schema_migrations(version,name,statements) values ('20261010180000','basket2_drive_folder',array['fixture']);
`;
const FOLDER='SyntheticFolderId_0001';

test('drive folder ids: nullable id columns, server-only expiring lock, existing grants kept',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'drive-folder-ids-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query("insert into public.app_drive_settings(workspace_id,root_folder_id) values ($1,'SyntheticRootId_0001')",[WS_A]);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),server=fn=>as('service_role','',fn),anon=fn=>as('anon','',fn);
  const allYes=async sql=>{const rows=await readOnly(sql);for(const r of rows)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);return rows;};
  const refused=async(sql,re)=>{const c=await pool.connect();try{await assert.rejects(c.query(sql),re);await c.query('rollback');}finally{c.release();}};
  const before=(await pool.query(snapshot)).rows;
  const settingsRows=async()=>(await pool.query('select workspace_id,root_folder_id,library_folder_id,meetings_folder_id,basket_folder_id from public.app_drive_settings order by workspace_id')).rows;
  const rowsBefore=await settingsRows();

  await t.test('files: rules pass, summary 3 lines, snapshot reads catalogs only',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const mode of ['apply','dry-run'])assert.equal(prepareMigration({mode,version,runId:'1',root}).flow,'full');
   assert.match(toDryRun(migration),/rollback;\s*$/);
   const lines=summary.trim().split('\n');
   assert.equal(lines.length,3);['무엇이 바뀌나:','잘못되면:','되돌리는 법:'].forEach((p,i)=>assert.ok(lines[i].startsWith(p)));
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public|authenticated)\b(?!\.)|disable row level security|create policy|rtw_|grant [a-z, ]+ on table/i);
   assert.doesNotMatch(snapshot+precheck+postcheck,/from public\./i,'checks read no app table');
  });

  let preRows;
  await t.test('precheck; dry-run changes nothing; apply passes postcheck; second apply refused',async()=>{
   preRows=await allYes(precheck);
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   const post=await allYes(postcheck);
   const rec=rows=>Object.fromEntries(rows.filter(r=>!/^(예|아니오)$/.test(r.value)).map(r=>[r.item,r.value]));
   assert.deepEqual(rec(post),rec(preRows),'settings grants and policies unchanged');
   assert.deepEqual(await settingsRows(),rowsBefore,'existing rows unchanged');
   await refused(migration,/DRIVE_FOLDER_IDS_PREREQUISITE_CHANGED/);
  });

  await t.test('id columns: drive id shape only; server key saves one column without touching others',async()=>{
   await server(c=>c.query("insert into public.app_drive_settings(workspace_id,backup_folder_id) values ($1,$2) on conflict (workspace_id) do update set backup_folder_id=excluded.backup_folder_id",[WS_A,FOLDER]));
   const [row]=(await pool.query('select root_folder_id,backup_folder_id,read_copy_folder_id from public.app_drive_settings where workspace_id=$1',[WS_A])).rows;
   assert.deepEqual(row,{root_folder_id:'SyntheticRootId_0001',backup_folder_id:FOLDER,read_copy_folder_id:null});
   for(const bad of ['short','has space in it 123',"q'uote_000000",'x'.repeat(201)])
    await assert.rejects(pool.query('update public.app_drive_settings set edit_backup_folder_id=$1 where workspace_id=$2',[bad,WS_A]),/app_drive_settings_app_folder_ids_check/);
   // 주인은 지금처럼 자기 줄만 읽고 쓰지 못한다(새 칸도 같은 표 권한).
   assert.equal((await owner(c=>c.query('select backup_folder_id from public.app_drive_settings'))).rows.length,1);
   await assert.rejects(owner(c=>c.query("update public.app_drive_settings set backup_folder_id='OwnerPickedId_0001'")),/permission denied/);
   await assert.rejects(anon(c=>c.query('select backup_folder_id from public.app_drive_settings')),/permission denied/);
  });

  await t.test('lock: one holder at a time, expires, ticket-bound release, server key only',async()=>{
   const take=(ws,key,sec)=>server(c=>c.query('select public.app_drive_folder_lock_take($1,$2,$3) t',[ws,key,sec])).then(r=>r.rows[0].t);
   const free=(ws,key,ticket)=>server(c=>c.query('select public.app_drive_folder_lock_free($1,$2,$3) f',[ws,key,ticket])).then(r=>r.rows[0].f);
   const first=await take(WS_A,'record_backup',300);
   assert.match(first,/^[0-9a-f-]{36}$/);
   assert.equal(await take(WS_A,'record_backup',300),null,'second run while held');
   const [a,b]=await Promise.all([take(WS_A,'folder:copy',60),take(WS_A,'folder:copy',60)]);
   assert.equal([a,b].filter(Boolean).length,1,'two at once: only one gets it');
   assert.ok(await take(WS_B,'record_backup',300),'other workspace is separate');
   assert.equal(await free(WS_A,'record_backup','00000000-0000-4000-8000-000000000000'),false,'wrong ticket cannot release');
   assert.equal(await take(WS_A,'record_backup',300),null);
   assert.equal(await free(WS_A,'record_backup',first),true);
   const again=await take(WS_A,'record_backup',300);assert.ok(again&&again!==first);
   await pool.query("update public.app_drive_folder_locks set locked_until=now()-interval '1 second' where workspace_id=$1 and lock_key='record_backup'",[WS_A]);
   assert.ok(await take(WS_A,'record_backup',300),'expired lock is taken again');
   for(const [key,sec] of [['Bad Key',60],['record_backup',5],['record_backup',901],['a:b:c',60]])
    await assert.rejects(take(WS_A,key,sec),/BAD_INPUT/);
   for(const who of [owner,anon]){
    await assert.rejects(who(c=>c.query("select public.app_drive_folder_lock_take($1,'record_backup',60)",[WS_A])),/permission denied/);
    await assert.rejects(who(c=>c.query("select public.app_drive_folder_lock_free($1,'record_backup',$2)",[WS_A,again])),/permission denied/);
    await assert.rejects(who(c=>c.query('select * from public.app_drive_folder_locks')),/permission denied/);
   }
   await assert.rejects(server(c=>c.query('select * from public.app_drive_folder_locks')),/permission denied/);
   // 작업공간이 지워지면 잠금 줄도 함께(계정 삭제): 작업공간 외래 열쇠가 cascade.
   assert.equal((await pool.query("select count(*)::int n from pg_constraint where conrelid='public.app_drive_folder_locks'::regclass and contype='f' and confrelid='public.app_workspaces'::regclass and confdeltype='c'")).rows[0].n,1);
  });

  await t.test('rollback removes only the record; columns, values and lock table stay',async()=>{
   await pool.query(rollbackSQL);
   assert.equal((await pool.query("select count(*)::int n from supabase_migrations.schema_migrations where version=$1",[version])).rows[0].n,0);
   assert.equal((await pool.query('select backup_folder_id from public.app_drive_settings where workspace_id=$1',[WS_A])).rows[0].backup_folder_id,FOLDER);
   assert.ok((await pool.query("select to_regclass('public.app_drive_folder_locks') r")).rows[0].r);
   await refused(rollbackSQL,/DRIVE_FOLDER_IDS_ROLLBACK_BLOCKED/);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
