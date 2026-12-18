// Fresh local PostgreSQL only. No Supabase, Google or production credentials.
// WEEKWORD-집행위좁히기(요청 #4731): 운영자 프로필 한 행의 '*집행위*' 한 항목만 그 자리에서 '*본부집행위*'로. 순서·다른 항목·다른 행은 그대로,
// 바꿀 행이 정확히 1이 아니면 멈춤, 두 번 적용 거절, 되돌리기. 지어낸 계정만.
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
import {fixture,OWNER,STRANGER,WS_A} from './basket4-fixture.mjs';
import {prepareMigration} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261218200000',name='weekly_meeting_word_narrow',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
const OUTSIDER='20000000-0000-4000-8000-000000000003',CUSTOM='20000000-0000-4000-8000-000000000004';
const BEFORE=['궤도집행국회의','본부집행위','가상운영위','*상집*','*중집*','*집행위*','*집행국*','*상무집행*','*중앙집행*','가상정례'];
const AFTER=BEFORE.map(k=>k==='*집행위*'?'*본부집행위*':k);
const set=(user,list)=>`update public.app_profiles set weekly_hidden_meeting_kinds=array[${list.map(k=>`'${k}'`).join(',')}]::text[] where user_id='${user}'`;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

// Production-like prerequisites: task12a profile RLS + 20261022090000 column (applied from its own file) + operator allow table.
// OWNER = 운영자(WS_A에 calls 허용), STRANGER = 다른 작업공간 주인(옛 기본 목록), OUTSIDER = WS_A의 owner 아닌 구성원.
const prerequisites=`
  create function private.app_is_owner_profile(p_user uuid)
  returns boolean language sql stable security definer
  set search_path = pg_catalog, public
  as $$
    select exists (
      select 1
      from public.app_workspace_members subject
      join public.app_workspace_members owner
        on owner.workspace_id = subject.workspace_id
       and owner.role = 'owner'
       and owner.user_id = (select auth.uid())
      where subject.user_id = p_user
    )
  $$;
  revoke all on function private.app_is_owner_profile(uuid) from public, anon, authenticated;
  grant execute on function private.app_is_owner_profile(uuid) to authenticated, service_role;
  create table public.app_profiles(user_id uuid primary key,display_name text,created_at timestamptz default now(),updated_at timestamptz default now());
  alter table public.app_profiles enable row level security;
  create policy task12a_owner_all on public.app_profiles for all to authenticated
    using (private.app_is_owner_profile(user_id)) with check (private.app_is_owner_profile(user_id));
  create policy task12a_profile_self_select on public.app_profiles for select to authenticated
    using (user_id = (select auth.uid()));
  revoke all on public.app_profiles from public, anon, authenticated;
  grant select, update on public.app_profiles to authenticated;
  create table public.app_operator_features(workspace_id uuid not null references public.app_workspaces(id), feature text not null, primary key(workspace_id, feature));
  alter table public.app_operator_features enable row level security;
  revoke all on public.app_operator_features from public, anon, authenticated, service_role;
  insert into public.app_operator_features values ('${WS_A}', 'calls');
  insert into public.app_workspace_members values ('${WS_A}', '${OUTSIDER}', 'viewer');
  insert into public.app_profiles(user_id,display_name) values ('${OWNER}','운영자'),('${STRANGER}','남'),('${OUTSIDER}','다른 구성원');
  insert into supabase_migrations.schema_migrations(version,name) values('20261018112943','doc_categories_profile');
`;

test('weekly meeting word narrow: dry-run, apply once, one operator entry only, guarded rollback',{timeout:120000},async()=>{
 const directory=await mkdtemp(join(tmpdir(),'weekly-meeting-words-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);
  await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261022090000_weekly_report_meeting_kinds.sql'));
  await pool.query(await read('supabase/migrations/20261117190000_weekly_meeting_words.sql'));
  // 운영자 목록: 낱말 여섯 앞뒤에 직접 고른 종류가 있다. 다른 사람: 빈 목록, 직접 바꾼 비슷한 이름(별표 없음).
  await pool.query(set(OWNER,BEFORE));
  await pool.query("insert into public.app_workspaces values ('21000000-0000-4000-8000-000000000004')");
  await pool.query("insert into public.app_workspace_members values ('21000000-0000-4000-8000-000000000004',$1,'owner')",[CUSTOM]);
  await pool.query("insert into public.app_profiles(user_id,display_name) values ($1,'직접 바꾼 사람')",[CUSTOM]);
  await pool.query(set(CUSTOM,['집행위','가상회의']));
  const rollbackSQL=await read('docs/'+stem+'.rollback.sql'),snapshot=await read('docs/'+stem+'.snapshot.sql');
  const precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql');
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const query=async(sql,options={})=>{const c=await pool.connect();try{if(options.readOnly)await c.query('begin read only');const r=await c.query(sql);if(options.readOnly)await c.query('commit');return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const plan=(mode,run)=>prepareMigration({mode,version,runId:run,root});
  const run=(mode,id)=>runMigrationPlan(plan(mode,id),query,{saveSnapshot:async()=>{}});
  const rows=async()=>(await pool.query('select * from public.app_profiles order by user_id')).rows;
  const others=all=>all.filter(r=>r.user_id!==OWNER);
  const list=async()=>(await pool.query('select weekly_hidden_meeting_kinds k from public.app_profiles where user_id=$1',[OWNER])).rows[0].k;
  const rejects=async(sql,pattern,label)=>{const c=await pool.connect();try{await assert.rejects(c.query(sql),pattern,label);await c.query('rollback');}finally{c.release();}};
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows,beforeRows=await rows();
  const pre=Object.fromEntries(beforeCheck.map(r=>[r.item,r.value]));
  const checkPost=async()=>{const post=(await pool.query(postcheck)).rows;
   for(const r of post)assert.equal(r.value,/^(예|아니오)$/.test(r.value)?'예':pre[r.item],r.item);};

  // precheck: 개수·예/아니오·해시만, 목록 값은 나오지 않는다.
  assert.equal(pre['rows with the old word'],'1');assert.equal(pre['rows with the new word'],'0');
  for(const r of beforeCheck)assert.match(r.value,/^(예|\d+|[0-9a-f]{32})$/,r.item);

  // dry-run: 아무것도 남지 않는다.
  const dry=await run('dry-run','9901');assert.equal(dry.ok,true,dry.summary);
  assert.deepEqual(await rows(),beforeRows);assert.deepEqual((await pool.query(precheck)).rows,beforeCheck);

  // 바꿀 행이 정확히 1이 아니거나 전제가 다르면 멈추고 아무것도 바뀌지 않는다.
  const restore=set(OWNER,BEFORE);
  for(const [breakIt,fixIt] of [
   [set(OWNER,BEFORE.filter(k=>k!=='*집행위*')),restore],
   [set(STRANGER,['*집행위*']),set(STRANGER,[])],
   [set(OWNER,BEFORE.filter(k=>k!=='*집행위*'))+';'+set(STRANGER,['*집행위*']),restore+';'+set(STRANGER,[])],
   [set(OWNER,[...BEFORE,'*본부집행위*']),restore],
   [set(STRANGER,['*본부집행위*']),set(STRANGER,[])],
   ['delete from public.app_operator_features',`insert into public.app_operator_features values ('${WS_A}','calls')`],
   ['grant select on public.app_profiles to anon','revoke select on public.app_profiles from anon'],
   ['alter table public.app_profiles disable row level security','alter table public.app_profiles enable row level security'],
   ["delete from supabase_migrations.schema_migrations where version='20261117190000'","insert into supabase_migrations.schema_migrations(version,name) values('20261117190000','weekly_meeting_words')"],
  ]){
   await pool.query(breakIt);const broken=await rows();
   try{await rejects(migration,/WEEKLY_MEETING_WORD_NARROW_PREREQUISITE_CHANGED/,breakIt);assert.deepEqual(await rows(),broken);}
   finally{await pool.query(fixIt);}
  }
  assert.deepEqual(await rows(),beforeRows);

  // apply: 그 자리 한 항목만 바뀌고 순서·다른 항목·다른 행·구조는 그대로.
  const apply=await run('apply','9902');assert.equal(apply.ok,true,apply.summary);
  for(const word of BEFORE)if(word.startsWith('가상'))assert.ok(!apply.summary.includes(word),'목록 값은 로그에 없다');
  assert.deepEqual(await list(),AFTER);assert.deepEqual(others(await rows()),others(beforeRows));
  await checkPost();
  assert.deepEqual((await pool.query(snapshot)).rows.filter(r=>r.kind!=='history'),before);

  // 두 번 적용은 거절한다(원문 직접 실행·workflow 모두).
  await rejects(migration,/WEEKLY_MEETING_WORD_NARROW_PREREQUISITE_CHANGED/);
  assert.equal((await run('apply','9903')).ok,false);assert.deepEqual(await list(),AFTER);

  // 적용 뒤 목록이 달라졌으면 rollback도 멈춘다. 그대로면 한 항목만 되돌리고 다시 적용할 수 있다.
  await pool.query(set(STRANGER,['*집행위*']));await rejects(rollbackSQL,/WEEKLY_MEETING_WORD_NARROW_ROLLBACK_BLOCKED/);await pool.query(set(STRANGER,[]));
  assert.throws(()=>plan('rollback','9904'),/DB plan rejected/,'승인형 workflow rollback 모드는 받지 않는다(SQL Editor 전용)');
  await pool.query(rollbackSQL);
  assert.deepEqual(await rows(),beforeRows);assert.deepEqual((await pool.query(snapshot)).rows,before);
  assert.deepEqual((await pool.query(precheck)).rows,beforeCheck);await checkPost();
  await rejects(rollbackSQL,/WEEKLY_MEETING_WORD_NARROW_ROLLBACK_BLOCKED/);
  const again=await run('apply','9905');assert.equal(again.ok,true,again.summary);assert.deepEqual(await list(),AFTER);
 }finally{
  await closePool(pool);await cluster.stop().catch(()=>{});
 }
});
