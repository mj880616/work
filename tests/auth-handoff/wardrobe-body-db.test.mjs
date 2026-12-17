// Fresh local PostgreSQL only. No Supabase or production credentials. All data synthetic.
// X1-1 옷장 DB(20261216223000_wardrobe_body, 요청 #4185): '내 몸' 표 app_body_measures·app_body_shapes(주인만, 하루 한 줄, 휴지통 deleted_at)
// + 그림 검사 private.app_drawing_svg_ok + jsonb 모양 검사 private.app_body_json_ok — through the approved DB workflow runner.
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
const version='20261216223000',name='wardrobe_body',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const prerequisites=`
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  create role supabase_read_only_user login bypassrls;
  grant pg_read_all_data to supabase_read_only_user;
  grant authenticated to postgres;
  grant service_role to postgres;
  create table public.app_note_folders(id uuid primary key, workspace_id uuid not null references public.app_workspaces(id), name text not null, table_view jsonb);
  alter table public.app_note_folders enable row level security;
  grant select on public.app_note_folders to authenticated;
  create policy test_owner_all on public.app_note_folders for all to authenticated using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`;
const FOLDER_A='24000000-0000-4000-8000-0000000000a1',FOLDER_B='24000000-0000-4000-8000-0000000000b1';
// The folder view function as 20261211080000_note_properties made it (cut from that file, so the hash check sees the production body).
const noteProps=await readFile(new URL('../../supabase/migrations/20261211080000_note_properties.sql',import.meta.url),'utf8');
const tableViewFn=noteProps.slice(noteProps.indexOf('create function public.app_note_folder_set_table_view'),noteProps.indexOf('$$;',noteProps.indexOf('create function public.app_note_folder_set_table_view'))+3)
 +'\nrevoke all on function public.app_note_folder_set_table_view(uuid, jsonb) from public, anon, authenticated, service_role;\ngrant execute on function public.app_note_folder_set_table_view(uuid, jsonb) to authenticated;';
const GOOD='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 500"><defs><linearGradient id="g1"><stop offset="0" stop-color="#ccc"/></linearGradient></defs><ellipse cx="100" cy="30" rx="18" ry="22" fill="url(#g1)" stroke="#333" stroke-width="1.4"/><path d="M80 60 C90 70 110 70 120 60" fill="none" stroke="#333"/><use href="#g1"/></svg>';

test('wardrobe body db: plan, dry-run, apply, owner only, day key, trash, shapes, svg check, rollback',{timeout:240000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'wardrobe-body-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex'),cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1','-c','log_statement=none','-c','log_min_error_statement=panic'],onLog:()=>{},onError:()=>{}});
 let pool;
 try{
  await cluster.initialise();await cluster.start();pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(prerequisites);await pool.query(tableViewFn);
  await pool.query('insert into public.app_note_folders values ($1,$2,$3,null),($4,$5,$6,null)',[FOLDER_A,WS_A,'가상 옷장',FOLDER_B,WS_B,'남의 폴더']);
  const migration=await read('supabase/migrations/'+stem+'.sql');
  const [precheck,postcheck,snapshot,rollbackSQL]=await Promise.all(['precheck','postcheck','snapshot','rollback'].map(k=>read('docs/'+stem+'.'+k+'.sql')));
  const readOnly=async sql=>{const c=await pool.connect();try{await c.query('begin read only');await c.query('set local role supabase_read_only_user');const r=await c.query(sql);await c.query('commit');return r.rows;}catch(e){await c.query('rollback');throw e;}finally{c.release();}};
  const query=async(sql,options={})=>{if(options.readOnly)return readOnly(sql);const c=await pool.connect();try{const r=await c.query(sql);return Array.isArray(r)?[]:r.rows;}catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}};
  const run=(mode,id)=>runMigrationPlan(prepareMigration({mode,version,runId:id,root}),query,{saveSnapshot:async()=>{}});
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn),stranger=fn=>as('authenticated',STRANGER,fn),server=fn=>as('service_role','',fn),anon=fn=>as('anon','',fn);
  const before=(await pool.query(snapshot)).rows,beforeCheck=await readOnly(precheck);
  const measure=(c,ws,day,cols={kg:70.2})=>{const k=Object.keys(cols);return c.query(`insert into public.app_body_measures(workspace_id,day,${k.join(',')}) values ($1,$2,${k.map((_,i)=>'$'+(i+3)).join(',')}) returning id`,[ws,day,...k.map(x=>cols[x])]).then(r=>r.rows[0].id);};
  const shape=(c,ws,cols)=>{const k=Object.keys(cols);return c.query(`insert into public.app_body_shapes(workspace_id,${k.join(',')}) values ($1,${k.map((_,i)=>'$'+(i+2)).join(',')}) returning id`,[ws,...k.map(x=>cols[x])]).then(r=>r.rows[0].id);};

  await t.test('approval plan: expanded rules, full flow, only the folder view function is definer, dry-run ends in rollback',()=>{
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.flow,'full');
   assert.deepEqual(plan.review?.definer||[],['public.app_note_folder_set_table_view']);
   assert.match(toDryRun(migration),/rollback;\s*$/);
  });
  await t.test('precheck: all yes before apply',()=>{
   for(const r of beforeCheck)if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
  await t.test('dry-run leaves schema and history unchanged',async()=>{
   const dry=await run('dry-run','9951');assert.equal(dry.ok,true,dry.summary);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('apply passes postcheck; second apply refused',async()=>{
   const apply=await run('apply','9952');assert.equal(apply.ok,true,apply.summary);
   const want={'migration recorded':'예','tables and helpers':'예','RLS on both':'예','one owner policy each':'예','anon service_role or public privilege':'아니오',
    'authenticated insert or update whole table':'아니오','authenticated update of id workspace_id created_at':'아니오','helpers immutable invoker':'예','folder view function accepts wardrobe':'예','triggers':'0'};
   for(const r of await readOnly(postcheck))if(r.item in want)assert.equal(r.value,want[r.item],r.item);
   assert.equal((await run('apply','9953')).ok,false);
  });
  await t.test('measures: owner writes own, one live row a day, trash frees the day, stranger/server/anon see nothing',async()=>{
   const a=await owner(c=>measure(c,WS_A,'2026-12-16'));
   await assert.rejects(owner(c=>measure(c,WS_A,'2026-12-16',{kg:71})),{code:'23505'});
   await assert.rejects(owner(c=>measure(c,WS_B,'2026-12-16')),{code:'42501'});
   await assert.rejects(owner(c=>measure(c,WS_A,'2026-12-17',{device:'x'})),{code:'23514'});
   await owner(c=>c.query("update public.app_body_measures set deleted_at=now(),updated_at=now() where id=$1",[a]));
   await owner(c=>measure(c,WS_A,'2026-12-16',{fat_pct:22.5,muscle_kg:31.2,ranges:'{"fat_pct":{"lo":10,"hi":20}}',segments:'{"trunk":{"muscle":25,"fat":9}}',device:'가상 기계'}));
   await assert.rejects(owner(c=>c.query('update public.app_body_measures set workspace_id=$1',[WS_B])),{code:'42501'});
   await assert.rejects(owner(c=>c.query("update public.app_body_measures set created_at=now()")),{code:'42501'});
   assert.equal((await owner(c=>c.query('select id from public.app_body_measures'))).rows.length,2);
   assert.equal((await stranger(c=>c.query('select id from public.app_body_measures'))).rows.length,0);
   await assert.rejects(server(c=>c.query('select id from public.app_body_measures')),{code:'42501'});
   await assert.rejects(anon(c=>c.query('select id from public.app_body_measures')),{code:'42501'});
   assert.equal((await stranger(c=>c.query('delete from public.app_body_measures'))).rowCount,0);
   assert.equal((await owner(c=>c.query('delete from public.app_body_measures where id=$1',[a]))).rowCount,1);
  });
  await t.test('measures: number ranges and jsonb shapes',async()=>{
   for(const cols of [{kg:10},{kg:301},{fat_pct:80},{bmr:100},{ranges:'{"fat_pct":{"lo":30,"hi":20}}'},{kg:70,ranges:'{"x":{"lo":1,"hi":2}}'},
     {kg:70,segments:'{"trunk":{"muscle":25,"bone":1}}'},{kg:70,segments:'{"head":{"muscle":1}}'},{kg:70,source:'other'}])
    await assert.rejects(owner(c=>measure(c,WS_A,'2026-11-01',cols)),{code:'23514'},JSON.stringify(cols));
  });
  await t.test('shapes: svg allow-list, anchors order, measures, photo pointer only',async()=>{
   const s=await owner(c=>shape(c,WS_A,{svg:GOOD,anchors:'{"neck":{"x":100,"y":55},"chest_y":110,"waist":{"y":170,"w":60},"hip":{"y":220,"w":70},"ankle_y":470}',
    measures:'{"chest":{"v":96,"measured":false},"leg_ratio":{"v":0.47}}',height_cm:172,base_weight:70.2}));
   await owner(c=>shape(c,WS_A,{photo:'{"src":"gd","id":"abc_123"}'}));
   const bad=['<svg viewBox="0 0 100 100"><script>x()</script></svg>','<svg viewBox="0 0 100 100"><image href="https://example.invalid/a.png"/></svg>',
    '<svg viewBox="0 0 100 100"><foreignObject/></svg>','<svg viewBox="0 0 100 100" onload="x()"><path d="M0 0"/></svg>',
    '<svg viewBox="0 0 100 100"><path style="fill:red" d="M0 0"/></svg>','<svg viewBox="0 0 100 100"><path fill="url(http://x.invalid)" d="M0 0"/></svg>',
    '<svg viewBox="0 0 100 100"><use href="data:x"/></svg>','<svg viewBox="0 0 100 100"><text>a</text></svg>','<svg><path d="M0 0"/></svg>',
    '<svg viewBox="0 0 100 100"><!ENTITY x "y"><path d="M0 0"/></svg>','<svg viewBox="0 0 100 100"><path d="M0 0" title="&#106;"/></svg>',
    '<svg viewBox="0 0 100 100"><path d="'+'M0 0 '.repeat(10000)+'"/></svg>'];
   for(const svg of bad)await assert.rejects(owner(c=>shape(c,WS_A,{svg})),{code:'23514'},svg.slice(0,60));
   for(const anchors of ['{"chest_y":200,"waist":{"y":150,"w":60}}','{"neck":{"x":300,"y":10}}','{"tail":1}'])
    await assert.rejects(owner(c=>shape(c,WS_A,{svg:GOOD,anchors})),{code:'23514'},anchors);
   for(const measures of ['{"chest":{"v":5}}','{"leg_ratio":{"v":2}}','{"chest":{"v":90,"x":1}}'])
    await assert.rejects(owner(c=>shape(c,WS_A,{svg:GOOD,measures})),{code:'23514'},measures);
   for(const photo of ['{"src":"http","id":"a"}','{"src":"gd","id":"a/../b"}','{"src":"gd","id":"a","url":"x"}'])
    await assert.rejects(owner(c=>shape(c,WS_A,{photo})),{code:'23514'},photo);
   await assert.rejects(owner(c=>shape(c,WS_A,{height_cm:170})),{code:'23514'});
   await assert.rejects(owner(c=>shape(c,WS_B,{svg:GOOD})),{code:'42501'});
   assert.equal((await stranger(c=>c.query('select id from public.app_body_shapes where id=$1',[s]))).rows.length,0);
   await assert.rejects(anon(c=>c.query('select private.app_drawing_svg_ok($1)',[GOOD])),{code:'42501'});
   assert.equal((await owner(c=>c.query('select private.app_drawing_svg_ok($1) ok',[GOOD]))).rows[0].ok,true);
  });
  await t.test('folder view: wardrobe settings accepted for my folder only, shapes checked, other keys as before',async()=>{
   const setView=(c,id,v)=>c.query('select public.app_note_folder_set_table_view($1,$2) r',[id,v===null?null:JSON.stringify(v)]).then(r=>r.rows[0].r);
   const v={cols:['p_abcdefgh'],wardrobe:{on:true,region:'서울 › 가상구',fit:true,goal_kg:68.5,goal_fat:18,height:172,ref:'m30',more:{day:'2026-12-16',n:1}}};
   assert.deepEqual((await owner(c=>setView(c,FOLDER_A,v))).table_view,v);
   assert.deepEqual((await pool.query('select table_view from public.app_note_folders where id=$1',[FOLDER_A])).rows[0].table_view,v);
   await assert.rejects(owner(c=>setView(c,FOLDER_B,{wardrobe:{on:true}})),{code:'42501'});
   for(const wardrobe of [{},{on:'yes'},{on:true,x:1},{on:true,region:'a'.repeat(41)},{on:true,region:'a\nb'},{on:true,goal_kg:10},{on:true,goal_fat:90},
     {on:true,height:20},{on:true,ref:'Bad Ref'},{on:true,fit:1},{on:true,more:{day:'12-16',n:1}},{on:true,more:{day:'2026-12-16',n:1.5}},{on:true,more:{day:'2026-12-16',n:1,x:2}},[]])
    await assert.rejects(owner(c=>setView(c,FOLDER_A,{wardrobe})),{code:'22023'},JSON.stringify(wardrobe));
   await assert.rejects(owner(c=>setView(c,FOLDER_A,{look:'x'})),{code:'22023'});
   assert.equal((await owner(c=>setView(c,FOLDER_A,{cols:[],cal_key:null}))).ok,true);
   await assert.rejects(anon(c=>setView(c,FOLDER_A,{cols:[]})),{code:'42501'});
  });
  await t.test('rollback stops while rows exist, then returns to the snapshot',async()=>{
   await assert.rejects(pool.query(rollbackSQL),/WARDROBE_BODY_ROLLBACK_BLOCKED: rows exist/);
   await pool.query('delete from public.app_body_measures; delete from public.app_body_shapes;');
   await pool.query(rollbackSQL);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   for(const r of await readOnly(precheck))if(/^(예|아니오)$/.test(r.value))assert.equal(r.value,'예',r.item);
  });
 }finally{
  await closePool(pool);
  await cluster.stop().catch(()=>{});
 }
});
