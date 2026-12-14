// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('A 폴더'·'01. 업무메모').
// WORKNOTE PR-1(20261214090000_work_notes_mirror, 요청 #4393): 노트 '업무 메모'(work_root) 아래 = 업무 자료 폴더 나무의 같은 거래 거울.
// 켜기 → 거울 만들기, 업무 자료 폴더 이름·옮기기·색 → 거울 따라감, 사람이 거울 폴더를 직접 고치거나 그 아래 폴더를 만들면 거절,
// 업무 자료 폴더 휴지통(노트 남기기 keep / 함께 지우기 trash) → 되살리면 노트도 돌아옴(하위 노트 포함), 영구 삭제 → 표시만 지움,
// 노트 화면 손질(양방향, 판 확인), 다른 사람·비로그인 거절, 거울이 실패해도 업무 자료 저장은 됨, 99단 한도, 끄기, 짝 파일 흐름.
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
import {recordShape,noteFolderTree,libraryShape} from './work-notes-fixture.mjs';
import {prepareMigration,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
const version='20261214090000',name='work_notes_mirror',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const ROOT='2e000000-0000-4000-8000-000000000001',OLD='2e000000-0000-4000-8000-000000000002';
const LA='2f000000-0000-4000-8000-00000000000a',LA1='2f000000-0000-4000-8000-0000000000a1',LB='2f000000-0000-4000-8000-00000000000b';
const N1='2d100000-0000-4000-8000-000000000001',N2='2d100000-0000-4000-8000-000000000002';

test('WORKNOTE PR-1: work notes folder mirrors the library folder tree in the same transaction',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'work-notes-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(recordShape);await pool.query(noteFolderTree);await pool.query(libraryShape);
  for(const m of ['20261203120000_note_parent','20261209170000_note_subnote_depth3','20261210100000_record_notes_mirror'])
   await pool.query(await read('supabase/migrations/'+m+'.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql');
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const q=(sql,args=[])=>as('authenticated',OWNER,c=>c.query(sql,args));
  const rpc=async(sql,args=[])=>(await q(sql,args)).rows[0].r;
  const tree=async()=>(await pool.query(`select f.name,f.record_role r,p.name parent from public.app_note_folders f left join public.app_note_folders p on p.id=f.parent_id
    where f.workspace_id=$1 order by f.name`,[WS_A])).rows.map(x=>[x.name,x.r,x.parent]);
  const notes=async()=>(await pool.query(`select n.title,f.name folder,n.metadata->>'work_from' wf,n.metadata ? 'work_trashed' wt,n.deleted_at is not null del
    from public.app_notes n left join public.app_note_folders f on f.id::text=n.metadata->>'folder_id' where n.workspace_id=$1 order by n.title`,[WS_A])).rows.map(x=>[x.title,x.folder,x.wf,x.wt,x.del]);
  const mirror=async lib=>(await pool.query("select id from public.app_note_folders where record_role='work' and record_ref=$1",[lib])).rows[0]?.id;
  const restore=lib=>pool.query('update public.app_library_folders set deleted_at=null,deleted_root_id=null where deleted_root_id=$1',[lib]); // 휴지통 되돌리기 RPC가 쓰는 줄과 같다
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('pair files pass the workflow parser (expanded flow); precheck all 예',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   assert.equal(prepareMigration({mode:'apply',version,runId:'1',root}).rules,'expanded');
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).rules,'expanded');
   assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}));
   const summary=(await read('docs/'+stem+'.summary.md')).trim().split('\n');
   assert.deepEqual(summary.map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public)\b|rtw_|disable row level|drop policy|alter policy|set_config/i);
   assert.deepEqual([...code.matchAll(/grant execute on function ([\s\S]*?) to (\w+);/g)].map(m=>m[2]),['authenticated']);
   yes(beforeCheck);
  });
  await t.test('dry-run leaves no trace; apply passes postcheck; nothing changes until turned on',async()=>{
   await pool.query(migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   await pool.query(migration);assert.equal(await history(),1);
   yes((await pool.query(postcheck)).rows);
   await pool.query("insert into public.app_library_folders(id,workspace_id,name,sort_order) values ($1,$3,'A 폴더',1),($2,$3,'B 폴더',2)",[LA,LB,WS_A]);
   await pool.query("insert into public.app_library_folders(id,workspace_id,parent_id,name,sort_order) values ($1,$3,$2,'A-1 폴더',1)",[LA1,LA,WS_A]);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_folders')).rows[0].n,0);
  });
  await t.test('turning on marks one plain top folder and builds the mirror; old sub folders stay',async()=>{
   await q("insert into public.app_note_folders(id,workspace_id,name) values ($1,$2,'01. 업무메모')",[ROOT,WS_A]);
   await q("insert into public.app_note_folders(id,workspace_id,parent_id,name) values ($1,$2,$3,'옛 폴더')",[OLD,WS_A,ROOT]);
   await assert.rejects(q('select public.app_note_work_root_set($1,true)',[OLD]),/WORK_ROOT_SHAPE/);
   const r=await rpc('select public.app_note_work_root_set($1,true) r',[ROOT]);
   assert.equal(r.made,3);
   assert.deepEqual(await tree(),[['01. 업무메모','work_root',null],['A 폴더','work','01. 업무메모'],['A-1 폴더','work','A 폴더'],['B 폴더','work','01. 업무메모'],['옛 폴더',null,'01. 업무메모']]);
   await q("insert into public.app_note_folders(workspace_id,name) values ($1,'두번째')",[WS_A]);
   await assert.rejects(q("select public.app_note_work_root_set((select id from public.app_note_folders where name='두번째'),true)"),/WORK_ROOT_TAKEN/);
   await q("delete from public.app_note_folders where name='두번째'");
   await assert.rejects(q("update public.app_note_folders set record_role='work' where id=$1",[OLD]),/permission denied/);
  });
  await t.test('library rename, move and color follow in the same transaction; note folder name text follows',async()=>{
   await q("insert into public.app_notes(id,workspace_id,title,metadata) values ($1,$2,'노트1',jsonb_build_object('folder_id',$3::text,'folder','A-1 폴더'))",[N1,WS_A,await mirror(LA1)]);
   await q("insert into public.app_notes(id,workspace_id,title,metadata,parent_note_id) values ($1,$2,'하위',jsonb_build_object('folder_id',$3::text,'folder','A-1 폴더'),$4)",[N2,WS_A,await mirror(LA1),N1]);
   await q("update public.app_library_folders set name='A-1 새이름' where id=$1",[LA1]);
   await q('update public.app_library_folders set parent_id=$1 where id=$2',[LA,LB]);
   await pool.query('update public.app_library_folders set color=4 where id=$1',[LB]); // 색 RPC가 쓰는 칸
   assert.deepEqual((await tree()).filter(x=>x[1]==='work'),[['A 폴더','work','01. 업무메모'],['A-1 새이름','work','A 폴더'],['B 폴더','work','A 폴더']]);
   assert.equal((await pool.query('select color from public.app_note_folders where id=$1',[await mirror(LB)])).rows[0].color,4);
   assert.equal((await pool.query("select metadata->>'folder' f from public.app_notes where id=$1",[N1])).rows[0].f,'A-1 새이름');
  });
  await t.test('people cannot edit mirror folders directly or add folders under the mirror; root name and note-only settings stay free',async()=>{
   const a=await mirror(LA);
   await assert.rejects(q("insert into public.app_note_folders(workspace_id,parent_id,name) values ($1,$2,'몰래')",[WS_A,a]),/WORK_FOLDER_SERVER_PART/);
   await assert.rejects(q("insert into public.app_note_folders(workspace_id,parent_id,name) values ($1,$2,'몰래')",[WS_A,ROOT]),/WORK_FOLDER_SERVER_PART/);
   for(const sql of ["update public.app_note_folders set name='x' where id=$1",'update public.app_note_folders set color=2 where id=$1',
     'update public.app_note_folders set sort_order=9 where id=$1','update public.app_note_folders set parent_id=null where id=$1','delete from public.app_note_folders where id=$1'])
    await assert.rejects(q(sql,[a]),/WORK_FOLDER_SERVER_PART/);
   await q("insert into public.app_note_folders(workspace_id,name) values ($1,'다른')",[WS_A]);
   await assert.rejects(q("update public.app_note_folders set parent_id=$1 where name='다른'",[a]),/WORK_FOLDER_SERVER_PART/);
   await assert.rejects(q('delete from public.app_note_folders where id=$1',[ROOT]),/WORK_FOLDER_SERVER_PART/);
   await q("update public.app_note_folders set name='01. 업무 메모', color=2, sort_order=3 where id=$1",[ROOT]);
   await q("update public.app_note_folders set note_sort='manual' where id=$1",[a]);
   await q("update public.app_note_folders set parent_id=$1 where name='다른'",[OLD]);
   await q('delete from public.app_note_folders where id=$1',[OLD]); // 옛 하위 폴더는 지울 수 있고, 아래 폴더는 한 단 위로(work_root 아래로) 오른다
   assert.equal((await pool.query("select parent_id from public.app_note_folders where name='다른'")).rows[0].parent_id,ROOT);
   await q("delete from public.app_note_folders where name='다른'");
  });
  await t.test('library folder trash: keep lifts notes and restore brings them back; trash takes notes (and sub-notes) along and restore revives them',async()=>{
   assert.equal((await rpc('select public.app_library_folder_note_count($1) r',[LA])).notes,1);
   await rpc("select public.app_library_folder_trash($1,'keep') r",[LA]);
   assert.deepEqual((await tree()).filter(x=>x[1]==='work'),[]);
   assert.deepEqual(await notes(),[['노트1','01. 업무 메모',LA1,false,false],['하위','01. 업무 메모',LA1,false,false]]);
   await restore(LA);
   assert.deepEqual(await notes(),[['노트1','A-1 새이름',null,false,false],['하위','A-1 새이름',null,false,false]]);
   await rpc("select public.app_library_folder_trash($1,'trash') r",[LA]);
   assert.deepEqual(await notes(),[['노트1','01. 업무 메모',LA1,true,true],['하위','01. 업무 메모',LA1,false,true]]);
   await restore(LA);
   assert.deepEqual(await notes(),[['노트1','A-1 새이름',null,false,false],['하위','A-1 새이름',null,false,false]]);
   await assert.rejects(q("select public.app_library_folder_trash($1,'maybe')",[LA]),/WORK_NOTES_CHOICE/);
   // 지금 화면 길(폴더 DELETE)은 고르지 않은 지우기 = keep.
   await q('delete from public.app_library_folders where id=$1',[LB]);
   assert.equal(await mirror(LB),undefined);
   await restore(LB);
   assert.ok(await mirror(LB));
  });
  await t.test('a note moved by hand or restored from note trash by hand drops its return mark; purge clears the marks',async()=>{
   await rpc("select public.app_library_folder_trash($1,'keep') r",[LA1]);
   await q("update public.app_notes set metadata=metadata||jsonb_build_object('folder_id',$2::text) where id=$1",[N1,await mirror(LB)]);
   await restore(LA1);
   assert.deepEqual((await notes())[0],['노트1','B 폴더',null,false,false]);
   assert.deepEqual((await notes())[1],['하위','A-1 새이름',null,false,false]);
   await rpc("select public.app_library_folder_trash($1,'trash') r",[LA1]);
   await pool.query('update public.app_notes set deleted_at=null where id=$1',[N2]); // 노트 휴지통 되돌리기 RPC가 쓰는 줄과 같다
   await pool.query('delete from public.app_library_folders where id=$1',[LA1]); // 휴지통에서 영구 삭제
   assert.deepEqual(await notes(),[['노트1','B 폴더',null,false,false],['하위','A 폴더',null,false,false]]);
  });
  await t.test('note screen edits change the library folder (both ways) with a version check; others and anon are refused',async()=>{
   const b=await mirror(LB);
   await rpc(`select public.app_note_work_folder_edit($1,'rename','B 고침',null,null,null,null,'{"name":"B 폴더"}') r`,[b]);
   assert.equal((await pool.query('select name from public.app_library_folders where id=$1',[LB])).rows[0].name,'B 고침');
   await assert.rejects(q(`select public.app_note_work_folder_edit($1,'rename','늦은 쪽',null,null,null,null,'{"name":"B 폴더"}')`,[b]),/WORK_FOLDER_CHANGED/);
   await rpc("select public.app_note_work_folder_edit($1,'move',null,$2,null,null,null,null) r",[b,ROOT]);
   assert.equal((await pool.query('select parent_id from public.app_library_folders where id=$1',[LB])).rows[0].parent_id,null);
   const made=await rpc("select public.app_note_work_folder_edit($1,'create','C 폴더',null,null,null,null,null) r",[b]);
   assert.equal((await pool.query('select parent_id,name from public.app_library_folders where id=$1',[made.library_id])).rows[0].parent_id,LB);
   assert.equal((await pool.query('select parent_id from public.app_note_folders where id=$1',[made.folder_id])).rows[0].parent_id,b);
   await rpc("select public.app_note_work_folder_edit($1,'color',null,null,null,6::smallint,null,null) r",[b]);
   assert.equal((await pool.query('select color from public.app_library_folders where id=$1',[LB])).rows[0].color,6);
   await rpc("select public.app_note_work_folder_edit($1,'rename','01. 업무메모',null,null,null,null,null) r",[ROOT]);
   assert.equal((await pool.query('select name from public.app_note_folders where id=$1',[ROOT])).rows[0].name,'01. 업무메모');
   await rpc("select public.app_note_work_folder_edit($1,'trash',null,null,null,null,'keep',null) r",[made.folder_id]);
   assert.notEqual((await pool.query('select deleted_at from public.app_library_folders where id=$1',[made.library_id])).rows[0].deleted_at,null);
   await assert.rejects(q("select public.app_note_work_folder_edit($1,'move',null,$2,null,null,null,null)",[b,b]),/LIB_FOLDER_CYCLE/);
   await assert.rejects(q("select public.app_note_work_folder_edit($1,'boom',null,null,null,null,null,null)",[b]),/WORK_FOLDER_ACTION/);
   for(const sql of ["select public.app_note_work_folder_edit($1,'create','침범',null,null,null,null,null)",'select public.app_note_work_root_set($1,false)'])
    await assert.rejects(as('authenticated',STRANGER,c=>c.query(sql,[ROOT])),/WORK_FOLDER_NOT_FOUND|WORK_ROOT_NOT_FOUND/);
   await assert.rejects(as('authenticated',STRANGER,c=>c.query("select public.app_library_folder_trash($1,'keep')",[LA])),/LIB_FOLDER_NOT_FOUND/);
   await assert.rejects(as('authenticated',STRANGER,c=>c.query('select public.app_library_folder_note_count($1)',[LA])),/LIB_FOLDER_NOT_FOUND/);
   await assert.rejects(as('anon','',c=>c.query('select public.app_library_folder_note_count($1)',[LA])),/permission denied/);
   await assert.rejects(q('select * from public.app_work_note_pending'),/permission denied/);
   await assert.rejects(q("insert into public.app_work_note_trash_marks values (txid_current(),'trash')"),/permission denied/);
  });
  await t.test('a failing mirror never blocks the library save; it is listed and the next change resyncs; 99 levels at most',async()=>{
   await pool.query("alter table public.app_note_folders add constraint test_boom check (name <> '폭발')");
   await q("insert into public.app_library_folders(workspace_id,name) values ($1,'폭발')",[WS_A]);
   assert.equal((await pool.query("select count(*)::int n from public.app_library_folders where name='폭발'")).rows[0].n,1);
   assert.deepEqual((await pool.query('select workspace_id,code from public.app_work_note_pending')).rows,[{workspace_id:WS_A,code:'23514'}]);
   await pool.query('alter table public.app_note_folders drop constraint test_boom');
   await q("update public.app_library_folders set name='고침' where name='폭발'");
   assert.equal((await pool.query('select count(*)::int n from public.app_work_note_pending')).rows[0].n,0);
   assert.ok((await tree()).some(x=>x[0]==='고침'&&x[1]==='work'));
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_sync_marks')).rows[0].n,0);
   await pool.query(`do $$ declare p uuid; n uuid; begin for i in 1..100 loop
     insert into public.app_library_folders(workspace_id,parent_id,name) values ('${WS_A}',p,'깊이'||i) returning id into n; p := n; end loop; end $$`);
   assert.equal((await pool.query("select count(*)::int n from public.app_note_folders where name like '깊이%'")).rows[0].n,99);
  });
  await t.test('turning off releases the marks and stops the mirror; folders and notes stay',async()=>{
   const folders=(await pool.query('select count(*)::int n from public.app_note_folders')).rows[0].n;
   await rpc('select public.app_note_work_root_set($1,false) r',[ROOT]);
   assert.equal((await pool.query("select count(*)::int n from public.app_note_folders where record_role in ('work','work_root')")).rows[0].n,0);
   await q("insert into public.app_library_folders(workspace_id,name) values ($1,'꺼진 뒤')",[WS_A]);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_folders')).rows[0].n,folders);
   await rpc('select public.app_note_work_root_set($1,true) r',[ROOT]);
  });
  await t.test('rollback (SQL Editor) removes the mirror and keeps folders and notes as ordinary ones',async()=>{
   const folders=(await pool.query('select count(*)::int n from public.app_note_folders')).rows[0].n,n=(await pool.query('select count(*)::int n from public.app_notes')).rows[0].n;
   await pool.query(rollbackSQL);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   yes((await pool.query(postcheck)).rows);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_folders where record_role is not null')).rows[0].n,0);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_folders')).rows[0].n,folders);
   assert.equal((await pool.query('select count(*)::int n from public.app_notes')).rows[0].n,n);
   await q("insert into public.app_library_folders(workspace_id,name) values ($1,'되돌린 뒤')",[WS_A]);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_folders')).rows[0].n,folders);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
