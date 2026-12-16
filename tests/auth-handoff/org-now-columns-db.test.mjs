// Fresh local PostgreSQL only. No Supabase, Google, OpenAI or production credentials. All data synthetic.
// ORGNOW ②(요청 #4511): 20261215230000_org_now_columns — app_org_key_people_briefs에 '지금' 문단 칸 7개 + 검사,
// brief NOT NULL 풀기(brief 또는 now_text 중 하나는 있어야 함), 새 칸에만 authenticated 칸 권한. 정책·RLS·트리거 그대로.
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
import {fixture,OWNER,STRANGER,WS_A,WS_B,ORG_A,ORG_B} from './basket4-fixture.mjs';
import {prepareMigration,toDryRun} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261215230000',name='org_now_columns',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const ORG_A2='23000000-0000-4000-8000-000000000021',ORG_A3='23000000-0000-4000-8000-000000000022';

const prerequisites=`
  revoke all on public.app_suborganizations from public, anon;
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  insert into public.app_suborganizations values ('${ORG_A2}','${WS_A}'), ('${ORG_A3}','${WS_A}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;`;

test('org now columns db: plan, dry-run, apply, owner boundary, checks, brief-or-now, cascade, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'org-now-columns-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261029014700_org_key_people.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL,summary]=await Promise.all(['precheck.sql','postcheck.sql','snapshot.sql','rollback.sql','summary.md'].map(k=>read('docs/'+stem+'.'+k)));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn);
  const refused=e=>['42501','23514'].includes(e.code);
  // An old-style row (brief only) written before the change must survive it unchanged.
  await owner(c=>c.query("insert into public.app_org_key_people_briefs(organization_id,workspace_id,day,brief) values ($1,$2,'2026-12-14','가상 요즘 문장.')",[ORG_A3,WS_A]));
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  const NOW={text:'가상 상태 한 문장임.\n다음: 12.20 가상 협의.',parts:{state:{text:'가상 상태 한 문장임.',refs:[1]},next:[],promises:[]},evidence:[{kind:'org_update',id:'a'}],key:'3|2026-12-15T00:00:00Z|0|0'};
  const writeNow=(sub,ws,org,o={})=>as('authenticated',sub,c=>c.query(
   `insert into public.app_org_key_people_briefs(organization_id,workspace_id,day,brief,now_text,now_parts,now_evidence,now_key,now_at,now_day,now_count)
    values ($1,$2,'2026-12-15',$3,$4,$5,$6,$7,$8,$9,$10)
    on conflict (organization_id) do update set now_text=excluded.now_text,now_parts=excluded.now_parts,now_evidence=excluded.now_evidence,
      now_key=excluded.now_key,now_at=excluded.now_at,now_day=excluded.now_day,now_count=excluded.now_count,updated_at=now()`,
   [org,ws,o.brief??null,'text' in o?o.text:NOW.text,JSON.stringify(o.parts??NOW.parts),JSON.stringify(o.evidence??NOW.evidence),o.key??NOW.key,
    'at' in o?o.at:'2026-12-15T01:00:00Z','nowDay' in o?o.nowDay:'2026-12-15',o.count??1]));

  await t.test('approval plan: expanded rules, full flow, no definer function, summary three lines',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).flow,'full');
   assert.match(toDryRun(migration),/rollback;\s*$/);
   assert.equal(summary.trim().split('\n').length,3);
   for(const head of ['무엇이 바뀌나:','잘못되면:','되돌리는 법:'])assert.ok(summary.includes(head),head);
  });
  await t.test('precheck: all yes before apply',()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9901');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused; old row kept',async()=>{
   const apply=await run('apply','9902');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
   const pre=Object.fromEntries(beforeCheck.map(r=>[r.item,r.value])),post=Object.fromEntries((await readOnly(postcheck)).map(r=>[r.item,r.value]));
   for(const k of ['briefs table grants','briefs policies hash','briefs triggers'])assert.equal(post[k],pre[k],k);
   assert.equal((await run('apply','9903')).ok,false);
   const old=(await pool.query('select brief,now_text,now_count from public.app_org_key_people_briefs where organization_id=$1',[ORG_A3])).rows[0];
   assert.deepEqual(old,{brief:'가상 요즘 문장.',now_text:null,now_count:0});
  });
  await t.test('owner only: owner writes and reads now; stranger and anon refused; other workspace refused',async()=>{
   await writeNow(OWNER,WS_A,ORG_A);
   const row=(await owner(c=>c.query('select brief,now_text,now_parts,now_evidence,now_count from public.app_org_key_people_briefs where organization_id=$1',[ORG_A]))).rows[0];
   assert.equal(row.brief,null);assert.equal(row.now_text,NOW.text);assert.deepEqual(row.now_parts,NOW.parts);assert.equal(row.now_count,1);
   // Owner may update the now columns of an existing brief row (brief kept).
   await writeNow(OWNER,WS_A,ORG_A3,{count:2});
   assert.equal((await pool.query('select brief from public.app_org_key_people_briefs where organization_id=$1',[ORG_A3])).rows[0].brief,'가상 요즘 문장.');
   assert.equal((await owner(c=>c.query("update public.app_org_key_people_briefs set now_count=now_count+1 where organization_id=$1",[ORG_A]))).rowCount,1);
   assert.equal((await stranger(c=>c.query('select count(*)::int n from public.app_org_key_people_briefs'))).rows[0].n,0);
   assert.equal((await stranger(c=>c.query("update public.app_org_key_people_briefs set now_text='가로채기' where organization_id=$1",[ORG_A]))).rowCount,0);
   assert.equal((await stranger(c=>c.query('delete from public.app_org_key_people_briefs where organization_id=$1',[ORG_A]))).rowCount,0);
   await assert.rejects(writeNow(STRANGER,WS_A,ORG_A2),refused);
   await assert.rejects(writeNow(OWNER,WS_A,ORG_B),{code:'23514'});
   await assert.rejects(writeNow(STRANGER,WS_B,ORG_A2),{code:'23514'});
   await assert.rejects(as('anon','',c=>c.query('select now_text from public.app_org_key_people_briefs')),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_org_key_people_briefs set organization_id=$1 where organization_id=$2',[ORG_A2,ORG_A])),{code:'42501'});
   await assert.rejects(owner(c=>c.query('update public.app_org_key_people_briefs set workspace_id=$1 where organization_id=$2',[WS_B,ORG_A])),{code:'42501'});
  });
  await t.test('checks: text length and control chars, evidence count, negative count, shapes, made-at, brief-or-now',async()=>{
   const bad=[{text:''},{text:'가'.repeat(601)},{text:'줄\t탭'},{text:'벨\u0007'},
    {evidence:Array.from({length:11},(_,i)=>({kind:'org_update',id:String(i)}))},{evidence:{kind:'x'}},{parts:[1,2]},
    {count:-1},{key:''},{key:'a\u0001'},{at:null},{nowDay:null},{text:null}];
   for(const o of bad)await assert.rejects(writeNow(OWNER,WS_A,ORG_A2,o),{code:'23514'},JSON.stringify(o).slice(0,60));
   assert.equal((await pool.query('select count(*)::int n from public.app_org_key_people_briefs where organization_id=$1',[ORG_A2])).rows[0].n,0);
   // Edge values pass: 600 chars, 10 evidence, newline allowed, count 0, brief only with no now text.
   await writeNow(OWNER,WS_A,ORG_A2,{text:'가'.repeat(600),evidence:Array.from({length:10},(_,i)=>({kind:'org_update',id:String(i)})),count:0});
   await owner(c=>c.query("update public.app_org_key_people_briefs set brief='가상 요즘.' where organization_id=$1",[ORG_A2]));
   assert.equal((await owner(c=>c.query("update public.app_org_key_people_briefs set now_text=null,now_parts=null,now_evidence=null where organization_id=$1",[ORG_A2]))).rowCount,1);
   // Neither brief nor now text: refused (insert and update).
   await assert.rejects(owner(c=>c.query("update public.app_org_key_people_briefs set brief=null where organization_id=$1",[ORG_A2])),{code:'23514'});
   await pool.query('delete from public.app_org_key_people_briefs where organization_id=$1',[ORG_A2]);
   await assert.rejects(owner(c=>c.query("insert into public.app_org_key_people_briefs(organization_id,workspace_id,day) values ($1,$2,'2026-12-15')",[ORG_A2,WS_A])),{code:'23514'});
   // Old brief checks still hold when brief is present.
   await assert.rejects(writeNow(OWNER,WS_A,ORG_A2,{brief:'가'.repeat(301)}),{code:'23514'});
  });
  await t.test('deleting an organization removes its row; rollback returns to the snapshot',async()=>{
   await pool.query('delete from public.app_suborganizations where id=$1',[ORG_A]);
   assert.equal((await pool.query('select count(*)::int n from public.app_org_key_people_briefs where organization_id=$1',[ORG_A])).rows[0].n,0);
   // A now-only row is removed by rollback (brief NOT NULL comes back); a brief row survives.
   await writeNow(OWNER,WS_A,ORG_A2);
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   assert.deepEqual((await pool.query('select organization_id::text o,brief from public.app_org_key_people_briefs order by 1')).rows,[{o:ORG_A3,brief:'가상 요즘 문장.'}]);
   for(const r of await readOnly(precheck))if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
