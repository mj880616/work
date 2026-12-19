// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// 옷 그림의 작은 사본 표(20261219120000_photo_thumbs): 승인형 workflow plan·dry-run·apply 통과, 주인만 읽고 넣고 지움,
// 남·anon·service_role은 0, 고치기 없음, WebP 모양·크기만, 작업공간을 지우면 같이 사라짐, 되돌리기 = snapshot 그대로.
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
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261219120000',name='photo_thumbs',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const WEBP='UklGR'+'A'.repeat(40);

test('photo thumbs db: plan, dry-run, apply, owner only, shape, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'photo-thumbs-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);
  await pool.query(`create function private.app_my_owner_workspaces() returns setof uuid language sql stable security definer set search_path='' as $$
    select wm.workspace_id from public.app_workspace_members wm where wm.user_id=(select auth.uid()) and wm.role='owner' $$;
   revoke all on function private.app_my_owner_workspaces() from public; grant execute on function private.app_my_owner_workspaces() to authenticated;`);
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const put=(role,sub,ws,file,image=WEBP)=>as(role,sub,c=>c.query('insert into public.app_photo_thumbs(workspace_id,file_id,image) values ($1,$2,$3) on conflict do nothing',[ws,file,image]));
  const seen=(role,sub)=>as(role,sub,c=>c.query('select file_id from public.app_photo_thumbs order by 1')).then(r=>r.rows.map(x=>x.file_id));
  const before=(await pool.query(snapshot)).rows;
  const plan=prepareMigration({mode:'apply',version,runId:'1',root});assert.ok(plan&&!plan.rejected,JSON.stringify(plan).slice(0,400));
  for(const r of (await pool.query(precheck)).rows)assert.equal(r.value,'예',r.item);
  const dry=await run('dry-run','9991');assert.equal(dry.ok,true,dry.summary);assert.deepEqual((await pool.query(snapshot)).rows,before);
  const apply=await run('apply','9992');assert.equal(apply.ok,true,apply.summary);
  for(const r of (await pool.query(postcheck)).rows)assert.equal(r.value,'예',r.item);

  await t.test('주인만 읽고 넣고 지운다',async()=>{
   await put('authenticated',OWNER,WS_A,'pictureFileA');await put('authenticated',OWNER,WS_A,'pictureFileA');
   assert.deepEqual(await seen('authenticated',OWNER),['pictureFileA']);assert.deepEqual(await seen('authenticated',STRANGER),[]);
   await assert.rejects(put('authenticated',STRANGER,WS_A,'pictureFileB'),{code:'42501'});await assert.rejects(put('authenticated',OWNER,WS_B,'pictureFileB'),{code:'42501'});
   assert.equal((await as('authenticated',STRANGER,c=>c.query('delete from public.app_photo_thumbs'))).rowCount,0);
   for(const role of ['anon','service_role']){await assert.rejects(seen(role,''),{code:'42501'});await assert.rejects(put(role,'',WS_A,'pictureFileB'),{code:'42501'});}
   await assert.rejects(as('authenticated',OWNER,c=>c.query('update public.app_photo_thumbs set image=$1',[WEBP])),{code:'42501'});
   assert.equal((await as('authenticated',OWNER,c=>c.query('delete from public.app_photo_thumbs where file_id=$1',['pictureFileA']))).rowCount,1);
  });
  await t.test('WebP 글자·크기·파일 이름 모양만 받는다',async()=>{
   for(const [file,image] of [['pictureFileC','<svg onload=1>xxxxxxxx'],['pictureFileC','iVBORw0KGgoAAAANSUhEUg'],['pictureFileC','UklGR'+'A'.repeat(120000)],['pictureFileC','UklGR'],['bad id here!',WEBP],['short',WEBP]])
    await assert.rejects(put('authenticated',OWNER,WS_A,file,image),{code:'23514'});
  });
  await t.test('되돌리면 처음 그대로이고 다시 적용된다',async()=>{
   await pool.query(rollbackSQL);assert.deepEqual((await pool.query(snapshot)).rows,before);
   const again=await run('apply','9994');assert.equal(again.ok,true,again.summary);
  });
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
