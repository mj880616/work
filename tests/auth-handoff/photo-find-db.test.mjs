// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// S73-127 PHOTO-찾는말 ② 서버 한 번에 찾기(20261130150100_photo_find): 찾는 말 + 앨범 이름, SECURITY INVOKER — through the approved DB workflow runner.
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
const version='20261130150100',name='photo_find',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;
  -- 앨범 표 두 개(20261029150000_photo_tags + 20261030230000 출처 phone)와 같은 모양·같은 owner 정책. 시험용 최소본.
  create table public.app_photo_tags (id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    name text not null, cover_key text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (id, workspace_id));
  create table public.app_photo_tag_items (id uuid primary key default gen_random_uuid(), tag_id uuid not null, workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    source text not null check (source in ('onedrive','upload','phone')), item_key text not null, taken_day date, created_at timestamptz not null default now(),
    foreign key (tag_id, workspace_id) references public.app_photo_tags(id, workspace_id) on delete cascade, unique (tag_id, source, item_key));
  alter table public.app_photo_tags enable row level security;
  alter table public.app_photo_tag_items enable row level security;
  revoke all on table public.app_photo_tags from public, anon, authenticated, service_role;
  revoke all on table public.app_photo_tag_items from public, anon, authenticated, service_role;
  grant select, delete on table public.app_photo_tags to authenticated;
  grant insert (workspace_id, name, cover_key) on table public.app_photo_tags to authenticated;
  grant select, delete on table public.app_photo_tag_items to authenticated;
  grant insert (tag_id, workspace_id, source, item_key, taken_day) on table public.app_photo_tag_items to authenticated;
  create policy photo_tags_owner_all on public.app_photo_tags for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy photo_tag_items_owner_all on public.app_photo_tag_items for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`;

test('photo find db: plan, dry-run, apply, invoker, own workspace only, words and albums, input guard, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'photo-find-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261130150000_photo_words.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const find=(sub,words,from=null,to=null,limit=null,role='authenticated')=>as(role,sub,c=>c.query('select public.app_photo_find($1::text[],$2::date,$3::date,$4::integer) r',[words,from,to,limit]).then(r=>r.rows[0].r));
  const keys=r=>r.items.map(i=>i.k);
  // 시험 자료(가짜 낱말·가짜 열쇠만). 주인 A와 남 B 작업공간 모두에 같은 낱말을 둔다.
  await pool.query(`insert into public.app_photo_words(workspace_id,source,item_key,word,origin,label,taken_day,hidden_at) values
   ('${WS_A}','phone','ms:1','가짜개','auto','mlkit:1','2026-10-03',null),
   ('${WS_A}','phone','ms:1','가짜바다','me',null,'2026-10-03',null),
   ('${WS_A}','gdrive','gd:f2','가짜개집','me',null,'2026-09-01',null),
   ('${WS_A}','onedrive','od:3','가짜개','auto','mlkit:1',null,now()),
   ('${WS_A}','phone','ms:4','100%_말','me',null,'2026-08-01',null),
   ('${WS_B}','phone','ms:9','가짜개','me',null,'2026-10-05',null)`);
  await pool.query(`with t as (insert into public.app_photo_tags(workspace_id,name) values ('${WS_A}','가짜여행') returning id)
   insert into public.app_photo_tag_items(tag_id,workspace_id,source,item_key,taken_day) select id,'${WS_A}'::uuid,'phone','ms:5','2026-07-01'::date from t union all select id,'${WS_A}'::uuid,'phone','ms:1','2026-10-03'::date from t`);
  await pool.query(`with t as (insert into public.app_photo_tags(workspace_id,name) values ('${WS_B}','가짜여행') returning id)
   insert into public.app_photo_tag_items(tag_id,workspace_id,source,item_key,taken_day) select id,'${WS_B}'::uuid,'phone','ms:8','2026-07-02'::date from t`);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);

  await t.test('approval plan: expanded rules, full flow, no definer function, one invoker function',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });
  await t.test('precheck: all yes before apply',()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused',async()=>{
   const apply=await run('apply','9982');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.ok,'예',r.item);
   assert.equal((await run('apply','9983')).ok,false);
  });
  await t.test('finds by word prefix across sources, newest first, hidden auto words skipped, own workspace only',async()=>{
   const r=await find(OWNER,['가짜개']);
   assert.deepEqual(r.items,[{s:'phone',k:'ms:1',d:'2026-10-03',w:'word'},{s:'gdrive',k:'gd:f2',d:'2026-09-01',w:'word'}]);
   assert.equal(r.more,false);
   assert.ok(!keys(r).includes('od:3'),'hidden auto word');
   assert.ok(!keys(r).includes('ms:9'),'other workspace');
  });
  await t.test('every word must match; album names count as a word; date range narrows',async()=>{
   assert.deepEqual(keys(await find(OWNER,['가짜개','가짜바다'])),['ms:1']);
   assert.deepEqual(keys(await find(OWNER,['여행'])),['ms:1','ms:5']);
   assert.deepEqual((await find(OWNER,['여행'])).items.map(i=>i.w),['album','album']);
   assert.deepEqual(keys(await find(OWNER,['여행','가짜바다'])),['ms:1']);
   assert.deepEqual(keys(await find(OWNER,['가짜개'],'2026-10-01','2026-10-31')),['ms:1']);
   assert.deepEqual(keys(await find(OWNER,[],'2026-07-01','2026-08-31')),['ms:4','ms:5']);
   assert.deepEqual(keys(await find(OWNER,['  가짜바다 ',''])),['ms:1']);
  });
  await t.test('like wildcards in words are literal; limit and more',async()=>{
   assert.deepEqual(keys(await find(OWNER,['100%_'])),['ms:4']);
   assert.deepEqual(keys(await find(OWNER,['1_0'])),[]);
   assert.deepEqual(keys(await find(OWNER,['%'])),[]);
   const r=await find(OWNER,['가짜'],null,null,1);
   assert.deepEqual(keys(r),['ms:1']);assert.equal(r.more,true);
  });
  await t.test('stranger sees only own rows; anon and service_role cannot run it; no login refused',async()=>{
   assert.deepEqual(keys(await find(STRANGER,['가짜개'])),['ms:9']);
   assert.deepEqual(keys(await find(STRANGER,['여행'])),['ms:8']);
   await assert.rejects(find('',['가짜개'],null,null,null,'anon'),{code:'42501'});
   await assert.rejects(find('',['가짜개'],null,null,null,'service_role'),{code:'42501'});
   await assert.rejects(find('',['가짜개']),{code:'42501'},'authenticated role without a user');
  });
  await t.test('input guard: nothing to find, too many or long words, control chars, reversed dates, limit range',async()=>{
   for(const [w,f,to,l] of [[[],null,null,null],[['','  '],null,null,null],[Array.from({length:11},(_,i)=>'말'+i),null,null,null],[['가'.repeat(31)],null,null,null],
     [['가\n짜'],null,null,null],[[null],null,null,null],[['가짜'],'2026-10-02','2026-10-01',null],[['가짜'],null,null,0],[['가짜'],null,null,2001]])
    await assert.rejects(find(OWNER,w,f,to,l),{code:'22023'},JSON.stringify([w,f,to,l]));
  });
  await t.test('rollback returns to the snapshot; words stay',async()=>{
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   for(const r of await readOnly(postcheck))assert.equal(r.ok,'예',r.item);
   assert.equal((await pool.query('select count(*)::int n from public.app_photo_words')).rows[0].n,6);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
