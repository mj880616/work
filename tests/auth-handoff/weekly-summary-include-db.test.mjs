// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic (made-up names).
// V93-BR5(요청 #3870): 사업영역마다 '주간 보고 사업요약표에 넣기' 켜기/끄기 = 그 줄 app_spaces.metadata.weekly_summary(false = 뺌, 없음 = 넣음).
// DB 변경은 없다 — 화면은 사업영역 접기(metadata.folded)와 같은 길로 소유자 PATCH(`app_spaces?id=eq.<id>&owner_id=eq.<나>`, body {metadata})를 보낸다.
// 이 시험은 그 길이 서버(RLS)에서 소유자만 되는지 본다: 소유자는 켜고 끄고 다시 켤 수 있고, 다른 사람(자기 id·남의 id를 owner_id에 넣어도)·로그인 없음은
// 한 줄도 못 바꾸며 읽지도 못한다. 읽기 정책은 저장소 migration(20260923074619_web2_project_owner_only.sql) 원문 그대로 쓰고,
// 쓰기 정책이 넓게 열려 있는 최악의 경우에도(using true) 소유자 전용 읽기 정책 때문에 남의 줄은 0줄인지 함께 본다.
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
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const externalPort=process.env.WEEKLY_SUMMARY_PG_PORT;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const AREA='27000000-0000-4000-8000-000000000001',TASK='27000000-0000-4000-8000-000000000002',OTHER='27000000-0000-4000-8000-000000000003';

test('V93-BR5 사업요약표 넣기·빼기: 소유자만 서버에 저장, 남·로그인 없음은 못 바꾸고 못 읽음',{timeout:90000},async t=>{
 let cluster,pool,adminPool,database='postgres',port;
 if(externalPort){
  port=Number(externalPort);database='weekly_summary_'+randomBytes(4).toString('hex');
  adminPool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',database:'postgres',ssl:false}));
  await adminPool.query('create database '+database);
  for(const role of ['anon','authenticated','public_probe','service_role'])await adminPool.query(`drop role if exists ${role}`).catch(()=>{});
 }else{
  const directory=await mkdtemp(join(tmpdir(),'weekly-summary-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));port=sock.address().port;await new Promise(r=>sock.close(r));
  const password=randomBytes(24).toString('hex');
  cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();
  process.env.WEEKLY_SUMMARY_PASSWORD=password;
 }
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password:process.env.WEEKLY_SUMMARY_PASSWORD,database,ssl:false}));
  await pool.query(fixture);
  // 저장소 migration의 소유자 전용 읽기 정책 원문(이름·대상·조건)을 그대로 쓴다.
  const source=await read('supabase/migrations/20260923074619_web2_project_owner_only.sql');
  const readPolicy=source.match(/create policy app_spaces_scoped_read[\s\S]*?;/)?.[0];
  assert.ok(readPolicy&&/using \(owner_id = \(select auth\.uid\(\)\)\)/.test(readPolicy),'owner-only read policy text in repo');
  await pool.query(`
   alter table public.app_spaces add column owner_id uuid, add column name text not null default '가상 사업', add column parent_id uuid,
     add column metadata jsonb not null default '{"project_system":"v2"}';
   grant select, insert, update, delete on public.app_spaces to authenticated;
   alter table public.app_spaces enable row level security;
   ${readPolicy}
   create policy synthetic_spaces_owner on public.app_spaces for all to authenticated
     using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`);
  await pool.query('delete from public.app_spaces'); // 바탕 fixture의 이름 없는 줄은 이 시험과 상관없다
  await pool.query(`insert into public.app_spaces(id,workspace_id,owner_id,name,parent_id,metadata) values
   ($1,$4,$6,'가상 사업 가',null,'{"project_system":"v2","color":"blue"}'),($2,$4,$6,'가상 세부 과제',$1,'{"project_system":"v2"}'),($3,$5,$7,'가상 남의 사업',null,'{"project_system":"v2"}')`,[AREA,TASK,OTHER,WS_A,WS_B,OWNER,STRANGER]);
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  // 화면 PATCH와 같은 모양: id·owner_id 조건 + metadata 통째(다른 키는 그대로, weekly_summary만 더하거나 뺌) + 돌려받기.
  const patch=(who,id,ownerFilter,metadata,role='authenticated')=>as(role,who,c=>c.query('update public.app_spaces set metadata=$3::jsonb where id=$1 and owner_id=$2 returning id,metadata',[id,ownerFilter,JSON.stringify(metadata)]));
  const meta=async id=>(await pool.query('select metadata from public.app_spaces where id=$1',[id])).rows[0].metadata;

  await t.test('소유자: 빼기 저장(다른 키 그대로) → 다시 넣기는 키 없앰(기본 = 넣음)',async()=>{
   const off=await patch(OWNER,AREA,OWNER,{project_system:'v2',color:'blue',weekly_summary:false});
   assert.equal(off.rowCount,1);
   assert.deepEqual(await meta(AREA),{project_system:'v2',color:'blue',weekly_summary:false});
   const on=await patch(OWNER,AREA,OWNER,{project_system:'v2',color:'blue'});
   assert.equal(on.rowCount,1);
   assert.deepEqual(await meta(AREA),{project_system:'v2',color:'blue'});
   // 소유자가 읽는 줄에 값이 그대로 보인다(화면이 처음부터 최종 모양으로 그림).
   await patch(OWNER,AREA,OWNER,{project_system:'v2',color:'blue',weekly_summary:false});
   const seen=await as('authenticated',OWNER,c=>c.query('select id,metadata from public.app_spaces order by name'));
   assert.deepEqual(seen.rows.map(r=>[r.id,r.metadata.weekly_summary??null]),[[AREA,false],[TASK,null]]);
  });
  await t.test('다른 사람: owner_id에 자기 id·남의 id를 넣어도 0줄, 남의 줄은 읽히지도 않음',async()=>{
   const before=await meta(AREA);
   assert.equal((await patch(STRANGER,AREA,STRANGER,{weekly_summary:true})).rowCount,0);
   assert.equal((await patch(STRANGER,AREA,OWNER,{weekly_summary:true})).rowCount,0);
   assert.equal((await as('authenticated',STRANGER,c=>c.query('update public.app_spaces set metadata=metadata-$2 where id=$1 returning id',[AREA,'weekly_summary']))).rowCount,0);
   assert.deepEqual(await meta(AREA),before);
   const seen=await as('authenticated',STRANGER,c=>c.query('select id from public.app_spaces'));
   assert.deepEqual(seen.rows.map(r=>r.id),[OTHER]);
  });
  await t.test('로그인 없음(anon): 권한 없음으로 거절, 값 그대로',async()=>{
   const before=await meta(AREA);
   await assert.rejects(patch('',AREA,OWNER,{project_system:'v2'},'anon'),/permission denied/);
   assert.deepEqual(await meta(AREA),before);
  });
  await t.test('최악의 경우(쓰기 정책이 넓게 열림)에도 소유자 전용 읽기 정책 때문에 남의 줄은 0줄',async()=>{
   await pool.query('create policy synthetic_wide_update on public.app_spaces for update to authenticated using (true) with check (true)');
   try{
    const before=await meta(AREA);
    assert.equal((await patch(STRANGER,AREA,OWNER,{project_system:'v2'})).rowCount,0);
    assert.deepEqual(await meta(AREA),before);
   }finally{await pool.query('drop policy synthetic_wide_update on public.app_spaces')}
  });
 }finally{
  await closePool(pool);
  if(cluster)await cluster.stop().catch(()=>{});
  if(adminPool){await adminPool.query('drop database if exists '+database+' with (force)').catch(()=>{});for(const role of ['anon','authenticated','public_probe','service_role'])await adminPool.query(`drop role if exists ${role}`).catch(()=>{});await closePool(adminPool);}
 }
});
