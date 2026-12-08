// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// V91-PS1(이슈 3829번) 사진 찾기 빠르게(20261208230000_photo_find_fast): 찾는 말 표 전체를 읽지 않고 내 작업공간·낱말 앞부분 색인으로만 읽는다.
// 지킬 것: ① 고치기 전 함수는 찾을 때마다 표 전체를 읽는다(seq scan) — 원인 재현. ② 적용 뒤 같은 물음에 같은 답(모양·순서·상한·more 그대로),
// 묶어 둔 계획(generic plan, 6번째 부르기부터)에서도 표 전체를 읽지 않고 새 색인만 쓴다. ③ 주인 RLS·남의 작업공간·anon·service_role 거절 그대로,
// word_key는 사람이 넣거나 고칠 수 없고 늘 lower(word). ④ dry-run은 아무것도 안 바꾸고, rollback은 snapshot으로 돌아간다(찾는 말 줄은 그대로).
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
const version='20261208230000',name='photo_find_fast',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

// 앨범 표(시험용 최소본, photo-find-db.test.mjs와 같음) + 운영과 같은 작업공간 소속 읽기(자기 줄만: task12a_member_self_select).
const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;
  alter table public.app_workspace_members enable row level security;
  grant select on public.app_workspace_members to authenticated;
  create policy task12a_member_self_select on public.app_workspace_members for select to authenticated using (user_id = (select auth.uid()));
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

// 같은 물음 묶음(적용 전·뒤 답이 같아야 한다). [사람, 낱말, 시작 날, 끝 날, 상한]
const QUESTIONS=[[OWNER,['가짜개']],[OWNER,['가짜']],[OWNER,['가짜개','가짜바다']],[OWNER,['여행']],[OWNER,['여행','가짜바다']],[OWNER,['가짜개'],'2026-10-01','2026-10-31'],
  [OWNER,[],'2026-07-01','2026-08-31'],[OWNER,['  가짜바다 ','']],[OWNER,['100%_']],[OWNER,['1_0']],[OWNER,['%']],[OWNER,['가짜'],null,null,1],[OWNER,['ABC']],[OWNER,['abc가']],
  [OWNER,['채움']],[OWNER,['채움1']],[OWNER,['채움'],null,null,7],[STRANGER,['가짜개']],[STRANGER,['여행']],[STRANGER,['채움']]];

test('photo find fast db: cause (full scan) reproduced, same answers after apply, index only, guards, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'photo-find-fast-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261130150000_photo_words.sql'));
  await pool.query(await read('supabase/migrations/20261130150100_photo_find.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('select pg_stat_force_next_flush()');await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const findIn=(c,words,from=null,to=null,limit=null)=>c.query('select public.app_photo_find($1::text[],$2::date,$3::date,$4::integer) r',[words,from,to,limit]).then(r=>r.rows[0].r);
  const find=(sub,words,from=null,to=null,limit=null,role='authenticated')=>as(role,sub,c=>findIn(c,words,from,to,limit));
  const ask=()=>Promise.all(QUESTIONS.map(([sub,words,from,to,limit])=>find(sub,words,from,to,limit)));
  // 찾는 말 표 읽기 통계(색인·전체 읽기 횟수). 부른 쪽이 pg_stat_force_next_flush()로 내보낸 뒤 읽는다.
  const scans=async()=>{const c=await pool.connect();try{await c.query("set stats_fetch_consistency='none'");const r=await c.query("select seq_scan::int s,idx_scan::int i from pg_stat_user_tables where relid='public.app_photo_words'::regclass");return r.rows[0];}finally{c.release();}};
  const keys=r=>r.items.map(i=>i.k);
  // 시험 자료(가짜 낱말·가짜 열쇠만). 주인 A와 남 B 작업공간 모두에 같은 낱말을 둔다. '채움' 줄은 표를 키워 계획이 색인을 고르게 한다(운영처럼 사진마다 여러 낱말).
  await pool.query(`insert into public.app_photo_words(workspace_id,source,item_key,word,origin,label,taken_day,hidden_at) values
   ('${WS_A}','phone','ms:1','가짜개','auto','clip:1:1','2026-10-03',null),
   ('${WS_A}','phone','ms:1','가짜바다','me',null,'2026-10-03',null),
   ('${WS_A}','gdrive','gd:f2','가짜개집','me',null,'2026-09-01',null),
   ('${WS_A}','onedrive','od:3','가짜개','auto','clip:1:1',null,now()),
   ('${WS_A}','phone','ms:4','100%_말','me',null,'2026-08-01',null),
   ('${WS_A}','phone','ms:6','ABC가나','me',null,'2026-06-01',null),
   ('${WS_B}','phone','ms:9','가짜개','me',null,'2026-10-05',null)`);
  await pool.query(`insert into public.app_photo_words(workspace_id,source,item_key,word,origin,label,taken_day)
   select w,'phone','ms:'||(1000+g),'채움'||(g%997),'auto','clip:1:'||(g%997),date '2020-01-01'+(g%2000) from generate_series(1,12000) g, (values ('${WS_A}'::uuid),('${WS_B}'::uuid)) v(w)`);
  await pool.query(`with t as (insert into public.app_photo_tags(workspace_id,name) values ('${WS_A}','가짜여행') returning id)
   insert into public.app_photo_tag_items(tag_id,workspace_id,source,item_key,taken_day) select id,'${WS_A}'::uuid,'phone','ms:5','2026-07-01'::date from t union all select id,'${WS_A}'::uuid,'phone','ms:1','2026-10-03'::date from t`);
  await pool.query(`with t as (insert into public.app_photo_tags(workspace_id,name) values ('${WS_B}','가짜여행') returning id)
   insert into public.app_photo_tag_items(tag_id,workspace_id,source,item_key,taken_day) select id,'${WS_B}'::uuid,'phone','ms:8','2026-07-02'::date from t`);
  await pool.query('analyze public.app_photo_words');
  const rowsBefore=(await pool.query('select count(*)::int n from public.app_photo_words')).rows[0].n;
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck),answersBefore=await ask();

  await t.test('approval plan: expanded rules, full flow, no definer function',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review.definer,[]);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });
  await t.test('precheck: all yes before apply',()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
  await t.test('cause: the old find reads the whole words table every time (seq scan)',async()=>{
   const a=await scans();
   await as('authenticated',OWNER,async c=>{for(let i=0;i<8;i++)await findIn(c,['가짜개']);});
   const b=await scans();
   assert.ok(b.s-a.s>=8,`seq scans ${a.s} → ${b.s}`);
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9971');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused',async()=>{
   const apply=await run('apply','9972');assert.equal(apply.ok,true,apply.summary);
   for(const r of await readOnly(postcheck))assert.equal(r.value,'예',r.item);
   assert.equal((await run('apply','9973')).ok,false);
  });
  await t.test('same answers as before for every question (shape, order, limit, more, own workspace only)',async()=>{
   assert.deepEqual(await ask(),answersBefore);
   assert.deepEqual(keys(await find(OWNER,['가짜개'])),['ms:1','gd:f2']);
   assert.deepEqual(keys(await find(STRANGER,['가짜개'])),['ms:9']);
   assert.equal((await find(OWNER,['채움'],null,null,7)).more,true);
  });
  await t.test('index only: no whole-table read, also after the cached generic plan (6th call on)',async()=>{
   const a=await scans();
   await as('authenticated',OWNER,async c=>{for(let i=0;i<10;i++){await findIn(c,['가짜개']);await findIn(c,['채움12','가짜']);}});
   await as('authenticated',STRANGER,async c=>{for(let i=0;i<8;i++)await findIn(c,['채움12']);});
   const b=await scans();
   assert.equal(b.s-a.s,0,`seq scans ${a.s} → ${b.s}`);
   assert.ok(b.i-a.i>=36,`index scans ${a.i} → ${b.i}`);
  });
  await t.test('word_key = lower(word), kept on rename; people cannot write it',async()=>{
   await as('authenticated',OWNER,c=>c.query(`insert into public.app_photo_words(workspace_id,source,item_key,word,origin,taken_day) values ('${WS_A}','phone','ms:7','XYZ말','me','2026-05-01')`));
   assert.deepEqual(keys(await find(OWNER,['xyz'])),['ms:7']);
   await as('authenticated',OWNER,c=>c.query(`update public.app_photo_words set word='QRS말' where item_key='ms:7' and workspace_id='${WS_A}'`));
   assert.deepEqual(keys(await find(OWNER,['qrs'])),['ms:7']);
   assert.deepEqual(keys(await find(OWNER,['xyz'])),[]);
   assert.equal((await pool.query("select word_key from public.app_photo_words where item_key='ms:7'")).rows[0].word_key,'qrs말');
   await assert.rejects(as('authenticated',OWNER,c=>c.query(`insert into public.app_photo_words(workspace_id,source,item_key,word,origin,word_key) values ('${WS_A}','phone','ms:8','말','me','x')`)));
   await assert.rejects(as('authenticated',OWNER,c=>c.query(`update public.app_photo_words set word_key='x' where item_key='ms:7'`)));
   await as('authenticated',OWNER,c=>c.query(`delete from public.app_photo_words where item_key='ms:7' and workspace_id='${WS_A}'`));
  });
  await t.test('guards unchanged: stranger rows hidden, anon and service_role refused, no login refused, input checks',async()=>{
   assert.deepEqual(keys(await find(STRANGER,['여행'])),['ms:8']);
   await assert.rejects(find('',['가짜개'],null,null,null,'anon'),{code:'42501'});
   await assert.rejects(find('',['가짜개'],null,null,null,'service_role'),{code:'42501'});
   await assert.rejects(find('',['가짜개']),{code:'42501'},'authenticated role without a user');
   for(const [w,f,to,l] of [[[],null,null,null],[['','  '],null,null,null],[Array.from({length:11},(_,i)=>'말'+i),null,null,null],[['가'.repeat(31)],null,null,null],
     [['가\n짜'],null,null,null],[[null],null,null,null],[['가짜'],'2026-10-02','2026-10-01',null],[['가짜'],null,null,0],[['가짜'],null,null,2001]])
    await assert.rejects(find(OWNER,w,f,to,l),{code:'22023'},JSON.stringify([w,f,to,l]));
  });
  await t.test('rollback returns to the snapshot; words stay; old answers',async()=>{
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   for(const r of await readOnly(postcheck))assert.equal(r.value,'예',r.item);
   assert.equal((await pool.query('select count(*)::int n from public.app_photo_words')).rows[0].n,rowsBefore);
   assert.deepEqual(await ask(),answersBefore);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
