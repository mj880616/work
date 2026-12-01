// Fresh local PostgreSQL only. No Supabase, AI or production credentials. All data synthetic.
// S73-147 READ-추천 ① DB(20261201170000_read_recs): 공용 의견 칸 app_ai_feedback(새) + 관심 칩 app_now_interests place·side + 하루 묶음 app_home_day_picks recs.
// - 승인형 workflow의 plan·dry-run·apply가 통과(확장 규칙)하고, dry-run은 아무것도 남기지 않는다. 기존 줄은 read·like 기본값으로 그대로 보인다.
// - 의견 칸: 내 작업공간 줄만 보고·넣고·고치고·지운다. 고치기는 body·active(+고친 시각)만, applied·rating·place·kind는 못 고친다.
//   답글은 같은 작업공간·같은 곳 의견에만(남의 의견에 답글 거절), 한 항목 평가는 하나. 곳 이름 다섯만. anon·service_role 권한 없음.
// - 관심 칩: 같은 낱말이 다른 곳에는 있을 수 있고(read 30자, 그 밖 60자), 화면은 place를 못 바꾼다.
// - 하루 묶음: 0~20개 배열만, 화면은 넣기 없이 고치기만, 남의 줄 안 보임.
// - 되돌리기는 의견·제외 칩이 있으면 멈추고, 없으면 새 표·칸을 지우고 옛 제약을 되살린 뒤 다시 적용된다.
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
import {prepareMigration,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
import {runMigrationPlan} from '../../scripts/ops/db-migration-run.mjs';
const version='20261201170000',name='read_recs',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

// 앞 단계 표(now_detail·home_day_picks)가 가리키는 글 표는 칸(id·workspace_id)만 갖춘 합성 모양이다(운영과 같은 소유자 정책·서버 권한).
const prerequisites=`
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;
  create table public.app_outside_posts(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id), title text not null default '합성 성명');
  create table public.app_news_items(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.app_workspaces(id), title text);
  alter table public.app_outside_posts enable row level security;
  alter table public.app_news_items enable row level security;
  revoke all on table public.app_outside_posts, public.app_news_items from public, anon, authenticated, service_role;
  grant select on table public.app_outside_posts, public.app_news_items to authenticated;
  create policy outside_posts_owner_select on public.app_outside_posts for select to authenticated using (private.app_is_workspace_owner(workspace_id));
  create policy news_items_owner_select on public.app_news_items for select to authenticated using (private.app_is_workspace_owner(workspace_id));
  revoke usage on schema private from service_role;
  insert into supabase_migrations.schema_migrations(version,name) values ('20261031230000','outside_statements'),('20261101233000','news_clipping');`;

test('read recs DB: plan, dry-run, apply, owner-only feedback, interests place/side, day recs, guarded rollback',{timeout:300000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'read-recs-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);
  await pool.query(await read('supabase/migrations/20261102140000_now_detail.sql'));
  await pool.query(await read('supabase/migrations/20261109180000_home_day_picks.sql'));
  // 기존 줄: 관심 주제 둘(확정·뺀 것)과 하루 고르기 한 줄. 적용 뒤에도 내용 그대로 read·like로 보여야 한다.
  await pool.query(`insert into public.app_now_interests(workspace_id,topic,state,origin) values ('${WS_A}','가상 주제','confirmed','user'),('${WS_A}','뺀 주제','dropped','ai'),('${WS_B}','가상 주제','confirmed','user');
    insert into public.app_home_day_picks(workspace_id,day) values ('${WS_A}','2026-11-30');`);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  const check=async sql=>Object.fromEntries((await readOnly(sql)).map(r=>[r.item,r.value]));
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const before=(await pool.query(snapshot)).rows;let pre;

  await t.test('files: read-only checks, three-line summary, expanded workflow accepts apply and dry-run',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   for(const mode of ['apply','dry-run']){const p=prepareMigration({mode,version,runId:'1',root});assert.equal(p.rules,'expanded');assert.equal(p.flow,'full');}
   const summary=(await read('docs/'+stem+'.summary.md')).trim().split('\n');
   assert.deepEqual(summary.map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   pre=await check(precheck);
   for(const k of ['new migration absent','prerequisites recorded','new table absent','interests without place and side','day picks without recs','interests old constraints','RLS enabled on both'])assert.equal(pre[k],'예',k);
   assert.equal(pre['anon table privilege'],'아니오');
   assert.equal(pre['interests rows'],'3');
  });

  await t.test('dry-run leaves schema, rows and history unchanged',async()=>{
   const dry=await run('dry-run','9981');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);assert.deepEqual(await check(precheck),pre);assert.equal(await history(),0);
  });

  await t.test('apply passes postcheck; existing rows read as read/like; second apply stops',async()=>{
   const result=await run('apply','9982');assert.equal(result.ok,true,result.summary);
   assert.equal(await history(),1);
   const post=await check(postcheck);
   for(const [k,v] of Object.entries(post))if(/^(예|아니오)$/.test(v))assert.equal(v,'예',k);
   for(const k of Object.keys(pre).filter(k=>!/^(예|아니오)$/.test(pre[k])))assert.equal(post[k],pre[k],k);
   const rows=(await pool.query('select topic,state,place,side from public.app_now_interests order by workspace_id,topic')).rows;
   assert.deepEqual(rows.map(r=>[r.topic,r.state,r.place,r.side]),[['가상 주제','confirmed','read','like'],['뺀 주제','dropped','read','like'],['가상 주제','confirmed','read','like']]);
   assert.deepEqual((await pool.query('select recs,recs_at from public.app_home_day_picks')).rows,[{recs:[],recs_at:null}]);
   assert.equal((await run('apply','9983')).ok,false,'second apply stops');
   await assert.rejects(pool.query(migration),/READ_RECS_PREREQUISITE_CHANGED/);await pool.query('rollback');
  });

  const note=(sub,ws,body,extra={})=>as('authenticated',sub,c=>c.query('insert into public.app_ai_feedback(workspace_id,place,kind,body,parent_id) values($1,$2,$3,$4,$5) returning id',[ws,extra.place??'read',extra.kind??'note',body,extra.parent??null]));
  const rate=(sub,ws,key,rating,place='brief')=>as('authenticated',sub,c=>c.query("insert into public.app_ai_feedback(workspace_id,place,kind,target_key,rating) values($1,$2,'rate',$3,$4) returning id",[ws,place,key,rating]));
  let mineId,theirsId;

  await t.test('feedback: owner writes own workspace only; replies stay in the same workspace and place; shape checks',async()=>{
   mineId=(await note(OWNER,WS_A,'노동 기사를 더\n보고 싶어요')).rows[0].id;
   theirsId=(await note(STRANGER,WS_B,'다른 사람 의견')).rows[0].id;
   await assert.rejects(note(OWNER,WS_B,'남의 작업공간'),{code:'42501'},'other workspace insert');
   await assert.rejects(note(STRANGER,WS_A,'남의 작업공간'),{code:'42501'},'stranger into my workspace');
   const reply=(await note(OWNER,WS_A,'덧붙임',{parent:mineId})).rows[0].id;assert.ok(reply);
   await assert.rejects(note(OWNER,WS_A,'남의 의견에 답글',{parent:theirsId}),{code:'23503'},'reply to another workspace');
   await assert.rejects(note(OWNER,WS_A,'다른 곳 의견에 답글',{parent:mineId,place:'brief'}),{code:'23503'},'reply across places');
   for(const place of ['read','weekly','brief','basket','note_related'])assert.ok((await note(OWNER,WS_A,'곳 '+place,{place})).rows[0].id,place);
   await assert.rejects(note(OWNER,WS_A,'없는 곳',{place:'news'}),{code:'23514'},'place check');
   for(const bad of ['','   ','가'.repeat(301),'탭\t글','제어\u0001글','캐리지\r리턴'])await assert.rejects(note(OWNER,WS_A,bad),{code:'23514'},JSON.stringify(bad.slice(0,8)));
   assert.ok((await note(OWNER,WS_A,'가'.repeat(300))).rows[0].id,'300 chars ok');
   assert.ok((await rate(OWNER,WS_A,'brief:abc-1:2',1)).rows[0].id);
   await assert.rejects(rate(OWNER,WS_A,'brief:abc-1:2',-1),{code:'23505'},'one rating per item');
   assert.ok((await rate(OWNER,WS_A,'brief:abc-1:2',-1,'basket')).rows[0].id,'same key in another place');
   await assert.rejects(rate(OWNER,WS_A,'brief:abc-1:3',2),{code:'23514'},'rating range');
   await assert.rejects(rate(OWNER,WS_A,'brief abc',1),{code:'23514'},'target key shape');
   await assert.rejects(rate(OWNER,WS_A,'k'.repeat(81),1),{code:'23514'},'target key length');
   await assert.rejects(as('authenticated',OWNER,c=>c.query("insert into public.app_ai_feedback(workspace_id,place,kind,body,rating) values($1,'read','note','글',1)",[WS_A])),{code:'23514'},'note with rating');
   await assert.rejects(as('authenticated',OWNER,c=>c.query("insert into public.app_ai_feedback(workspace_id,place,kind,target_key) values($1,'read','rate','k1')",[WS_A])),{code:'23514'},'rate without rating');
   await assert.rejects(as('authenticated',OWNER,c=>c.query("insert into public.app_ai_feedback(workspace_id,place,kind,body,applied) values($1,'read','note','글','반영')",[WS_A])),{code:'42501'},'applied not insertable');
   await assert.rejects(as('authenticated',OWNER,c=>c.query("insert into public.app_ai_feedback(workspace_id,place,kind,body,active) values($1,'read','note','글',false)",[WS_A])),{code:'42501'},'active not insertable');
  });

  await t.test('feedback: edits are body and active only; others cannot see, edit or delete my rows; anon and service_role nothing',async()=>{
   const upd=(sub,col,val,id=mineId)=>as('authenticated',sub,c=>c.query(`update public.app_ai_feedback set ${col}=$1 where id=$2`,[val,id]));
   assert.equal((await upd(OWNER,'body','고친 의견')).rowCount,1);
   assert.equal((await upd(OWNER,'active',false)).rowCount,1);
   assert.equal((await upd(OWNER,'updated_at',new Date().toISOString())).rowCount,1);
   for(const [col,val] of [['applied','반영: 노동 +'],['rating',1],['place','brief'],['kind','rate'],['workspace_id',WS_B],['parent_id',theirsId],['target_key','k'],['created_at',new Date().toISOString()]])
     await assert.rejects(upd(OWNER,col,val),{code:'42501'},col);
   assert.equal((await upd(STRANGER,'body','남이 고침')).rowCount,0,'stranger edits nothing');
   assert.equal((await upd(OWNER,'body','남의 것 고침',theirsId)).rowCount,0,'owner cannot edit another workspace');
   assert.equal((await as('authenticated',STRANGER,c=>c.query('select id from public.app_ai_feedback where workspace_id=$1',[WS_A]))).rows.length,0,'stranger sees none of mine');
   assert.equal((await as('authenticated',OWNER,c=>c.query('delete from public.app_ai_feedback where id=$1',[theirsId]))).rowCount,0,'cannot delete another workspace row');
   const mine=(await as('authenticated',OWNER,c=>c.query('select body,active,applied from public.app_ai_feedback where id=$1',[mineId]))).rows[0];
   assert.deepEqual(mine,{body:'고친 의견',active:false,applied:null});
   await assert.rejects(as('anon','',c=>c.query('select * from public.app_ai_feedback')),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query('select * from public.app_ai_feedback')),{code:'42501'});
   await assert.rejects(as('service_role','',c=>c.query("update public.app_ai_feedback set applied='x' where id=$1",[mineId])),{code:'42501'});
   // 지우면 답글도 함께 지워진다(한 단계).
   assert.equal((await as('authenticated',OWNER,c=>c.query('delete from public.app_ai_feedback where id=$1',[mineId]))).rowCount,1);
   assert.equal((await pool.query('select count(*)::int n from public.app_ai_feedback where parent_id=$1',[mineId])).rows[0].n,0);
  });

  await t.test('interests: place and side, per-place unique, topic length by place; screen cannot move a row to another place',async()=>{
   const add=(sub,ws,topic,extra={})=>as('authenticated',sub,c=>c.query('insert into public.app_now_interests(workspace_id,topic,state,place,side) values($1,$2,$3,$4,$5) returning id,place,side',[ws,topic,'confirmed',extra.place??'read',extra.side??'like']));
   const plain=await as('authenticated',OWNER,c=>c.query("insert into public.app_now_interests(workspace_id,topic,state) values($1,'기본값 주제','confirmed') returning place,side",[WS_A]));
   assert.deepEqual(plain.rows[0],{place:'read',side:'like'},'old screen insert keeps working');
   assert.ok((await add(OWNER,WS_A,'연예',{side:'avoid'})).rows[0].id);
   await assert.rejects(add(OWNER,WS_A,'연예'),{code:'23505'},'same word twice in one place');
   assert.ok((await add(OWNER,WS_A,'가상 주제',{place:'brief',side:'rule'})).rows[0].id,'same word in another place');
   await assert.rejects(add(OWNER,WS_A,'가'.repeat(31)),{code:'23514'},'read topic over 30');
   assert.ok((await add(OWNER,WS_A,'숫자는 '+'표'.repeat(56),{place:'brief',side:'rule'})).rows[0].id,'other places up to 60');
   await assert.rejects(add(OWNER,WS_A,'가'.repeat(61),{place:'basket',side:'rule'}),{code:'23514'},'over 60');
   await assert.rejects(add(OWNER,WS_A,'없는 쪽',{side:'hate'}),{code:'23514'},'side check');
   await assert.rejects(add(OWNER,WS_A,'없는 곳',{place:'news'}),{code:'23514'},'place check');
   await assert.rejects(add(OWNER,WS_B,'남의 곳'),{code:'42501'},'other workspace');
   await assert.rejects(as('authenticated',OWNER,c=>c.query("update public.app_now_interests set place='brief' where workspace_id=$1",[WS_A])),{code:'42501'},'place is fixed');
   assert.equal((await as('authenticated',OWNER,c=>c.query("update public.app_now_interests set side='avoid' where workspace_id=$1 and topic='기본값 주제'",[WS_A]))).rowCount,1,'side editable');
   assert.equal((await as('authenticated',STRANGER,c=>c.query("update public.app_now_interests set side='avoid' where workspace_id=$1",[WS_A]))).rowCount,0);
   // 서버 AI 후보 넣기 모양(겹치면 무시)이 새 묶음 열쇠로 돈다.
   const up=await pool.query(`insert into public.app_now_interests(workspace_id,topic,state,origin) values ('${WS_A}','연예','candidate','ai'),('${WS_A}','새 후보','candidate','ai') on conflict (workspace_id,place,topic) do nothing returning topic`);
   assert.deepEqual(up.rows.map(r=>r.topic),['새 후보']);
   await assert.rejects(as('anon','',c=>c.query('select * from public.app_now_interests')),{code:'42501'});
  });

  await t.test('day recs: 0-20 array, update only, own row only',async()=>{
   const set=(sub,val)=>as('authenticated',sub,c=>c.query("update public.app_home_day_picks set recs=$1, recs_at=now() where workspace_id=$2 and day='2026-11-30'",[JSON.stringify(val),WS_A]));
   const recs=Array.from({length:20},(_,i)=>({t:'n',id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),s:3,why:'가상 이유'}));
   assert.equal((await set(OWNER,recs)).rowCount,1);
   await assert.rejects(set(OWNER,[...recs,recs[0]]),{code:'23514'},'over 20');
   await assert.rejects(set(OWNER,{a:1}),{code:'23514'},'not an array');
   await assert.rejects(set(OWNER,[{why:'가'.repeat(6000)}]),{code:'23514'},'too big');
   assert.equal((await set(STRANGER,[])).rowCount,0,'stranger updates nothing');
   await assert.rejects(as('authenticated',OWNER,c=>c.query("insert into public.app_home_day_picks(workspace_id,day,recs) values($1,'2026-12-01','[]')",[WS_A])),{code:'42501'},'recs not insertable');
   await assert.rejects(as('service_role','',c=>c.query('select recs from public.app_home_day_picks')),{code:'42501'});
   assert.equal((await as('authenticated',OWNER,c=>c.query('select recs from public.app_home_day_picks'))).rows[0].recs.length,20);
  });

  await t.test('rollback stops while feedback or non-default interests exist; then restores the old constraints; re-apply works',async()=>{
   const blocked=async re=>{const c=await pool.connect();try{await assert.rejects(c.query(rollbackSQL),re);await c.query('rollback');}finally{c.release();}};
   await blocked(/READ_RECS_ROLLBACK_BLOCKED: feedback rows saved/);
   await pool.query('delete from public.app_ai_feedback');
   await blocked(/READ_RECS_ROLLBACK_BLOCKED: interests outside read\/like saved/);
   await pool.query("delete from public.app_now_interests where place<>'read' or side<>'like'");
   await pool.query(rollbackSQL);
   assert.equal(await history(),0);
   assert.deepEqual((await pool.query(snapshot)).rows,before,'catalog back to the snapshot');
   assert.equal((await pool.query("select to_regclass('public.app_ai_feedback') is null as gone")).rows[0].gone,true);
   const again=await run('apply','9984');assert.equal(again.ok,true,again.summary);
  });
 }finally{await closePool(pool);await cluster.stop().catch(()=>{});}
});
