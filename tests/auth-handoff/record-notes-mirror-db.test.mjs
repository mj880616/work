// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('A 조직'·'가상 사업').
// NTR2 DB-1(20261210100000_record_notes_mirror): 조직 기록·사업 보고 → 노트 '같은 거래 거울'.
// 조직 기록 입력 → '조직 기록' 폴더의 조직 노트 날짜 줄, 고침·날짜 바꿈·휴지통·조직 이름 → 노트에 반영(사람 글은 그 기록 자리를 따라감),
// 사업 보고 → '사업 보고' › 사업 영역 폴더 › 묶음 노트(같은 회의 이름) › 회차 노트, 노트 기록 부분은 서버만, 다른 작업공간은 안 건드림,
// 거울이 실패해도 기록 저장은 됨, 짝 파일(precheck·snapshot·postcheck·rollback) 흐름.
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
import {fixture,OWNER,STRANGER,WS_A,WS_B,ORG_A,ORG_B,PROJECT_A,PROJECT_A2} from './basket4-fixture.mjs';
import {prepareMigration,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
const version='20261210100000',name='record_notes_mirror',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const id=n=>`2d000000-0000-4000-8000-${String(n).padStart(12,'0')}`;

// 운영 표 모양 중 이 migration이 쓰는 칸만 합성한다(노트는 note-parent-db.test.mjs 모양 + 제목·본문 칸).
const shape=`
  insert into supabase_migrations.schema_migrations(version,name) values ('20261026100000','trash_notes_db');
  create table public.app_notes(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    kind text not null default 'note',title text,raw_text text not null default '',doc jsonb,metadata jsonb not null default '{}'::jsonb,
    occurred_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
    constraint app_notes_title_check check (kind <> 'note' or char_length(title) between 1 and 200),
    constraint app_notes_raw_text_check check (length(raw_text) <= 100000));
  alter table public.app_notes enable row level security;
  revoke all on public.app_notes from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_notes to authenticated;
  create policy notes_owner_all on public.app_notes for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy app_notes_trash_hidden on public.app_notes as restrictive for all to authenticated using (deleted_at is null) with check (deleted_at is null);
  create function private.app_trash_note_before_delete() returns trigger language plpgsql security definer set search_path = '' as $$
  begin
    if old.deleted_at is not null or old.kind not in ('basket', 'note') or pg_catalog.pg_trigger_depth() > 1 then return old; end if;
    update public.app_notes set deleted_at = pg_catalog.now() where id = old.id and deleted_at is null;
    return null;
  end $$;
  revoke all on function private.app_trash_note_before_delete() from public, anon, authenticated, service_role;
  create trigger app_notes_a_trash_before_delete before delete on public.app_notes for each row execute function private.app_trash_note_before_delete();
  create table public.app_note_folders(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    parent_id uuid references public.app_note_folders(id) on delete cascade,name text not null,sort_order integer not null default 0,color smallint,
    constraint app_note_folders_name_check check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'));
  alter table public.app_note_folders enable row level security;
  revoke all on public.app_note_folders from public,anon,authenticated,service_role;
  grant select,delete on public.app_note_folders to authenticated;
  grant insert (id,workspace_id,parent_id,name,sort_order) on public.app_note_folders to authenticated;
  grant update (parent_id,name,sort_order,color) on public.app_note_folders to authenticated;
  create policy note_folders_owner_all on public.app_note_folders for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  alter table public.app_suborganizations add column deleted_at timestamptz;
  create table public.app_suborganization_updates(id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.app_suborganizations(id) on delete cascade,
    occurred_at timestamptz not null default now(),raw_text text not null,detail_text text,doc jsonb,deleted_at timestamptz);
  alter table public.app_suborganization_updates enable row level security;
  revoke all on public.app_suborganization_updates from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_suborganization_updates,public.app_suborganizations to authenticated;
  create function private.app_is_owner_organization(p uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
    select exists (select 1 from public.app_suborganizations o where o.id = p and private.app_is_workspace_owner(o.workspace_id)) $$;
  grant execute on function private.app_is_owner_organization(uuid) to authenticated;
  create policy task12a_owner_all on public.app_suborganization_updates for all to authenticated
    using (private.app_is_owner_organization(organization_id)) with check (private.app_is_owner_organization(organization_id));
  alter table public.app_meetings add column series_name text, add column meeting_at timestamptz, add column round_no integer, add column location text,
    add column project_id uuid references public.app_spaces(id), add column business_area_id uuid references public.app_spaces(id),
    add column business_area_none boolean not null default false, add column transcript_text text, add column transcript_doc jsonb,
    add column notes text, add column notes_doc jsonb, add column next_plan text, add column deleted_at timestamptz;
  alter table public.app_meetings enable row level security;
  revoke all on public.app_meetings from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_meetings to authenticated;
  create policy task12a_owner_all on public.app_meetings for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  alter table public.app_spaces add column parent_id uuid references public.app_spaces(id), add column name text;
  update public.app_spaces set name = '가상 사업';
  update public.app_spaces set name = '세부 과제', parent_id = '${PROJECT_A}' where id = '${PROJECT_A2}';
  update public.app_suborganizations set name = 'A 조직' where id = '${ORG_A}';
  update public.app_suborganizations set name = 'B 조직' where id = '${ORG_B}';
  create table public.app_profiles(user_id uuid primary key, custom_words jsonb);
  create table public.app_operator_features(workspace_id uuid not null, feature text not null);
  alter table public.app_profiles enable row level security; alter table public.app_operator_features enable row level security;
  revoke all on public.app_profiles, public.app_operator_features from public, anon, authenticated, service_role;
  insert into public.app_profiles values ('${OWNER}', null), ('${STRANGER}', null);
  -- 내 작업공간은 노조 낱말 묶음(사용자 결정 '조직 기록'·'사업 보고'), 다른 작업공간은 WORK ON+ 기본 낱말.
  insert into public.app_operator_features values ('${WS_A}', 'nojo_words');`;

test('NTR2 DB-1: org records and business reports mirrored into record notes in the same transaction',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'record-notes-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);
  await pool.query(await read('supabase/migrations/20261203120000_note_parent.sql'));
  await pool.query(await read('supabase/migrations/20261209170000_note_subnote_depth3.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql');
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn);
  const q=(sql,args=[])=>owner(c=>c.query(sql,args));
  const orgNote=async(org=ORG_A)=>(await pool.query("select * from public.app_notes where record_kind='org' and record_ref=$1",[org])).rows[0];
  const types=n=>n.doc.doc.content.map(x=>x.type==='record_line'?'line:'+x.attrs.rid.slice(-2):x.type==='record_detail'?'detail:'+x.attrs.rid.slice(-2):x.content?.[0]?.text||x.type);
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('pair files pass the workflow parser (expanded flow); precheck all 예',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).rules,'expanded');
   assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}));
   const summary=(await read('docs/'+stem+'.summary.md')).trim().split('\n');
   assert.deepEqual(summary.map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public)\b|rtw_|disable row level|drop policy|alter policy|grant |set_config/i);
   yes(beforeCheck);
  });
  await t.test('dry-run leaves no trace; apply passes postcheck; nothing made for existing rows',async()=>{
   await pool.query(migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   await pool.query(migration);assert.equal(await history(),1);
   yes((await pool.query(postcheck)).rows);
   assert.equal((await pool.query('select count(*)::int n from public.app_notes')).rows[0].n,0);
  });
  await t.test('an org record makes the org note in the 조직 기록 folder with date lines (newest on top) and the detail block',async()=>{
   await q("insert into public.app_suborganization_updates(id,organization_id,occurred_at,raw_text,detail_text) values ($1,$3,'2026-12-01 10:00+09','첫 기록',null),($2,$3,'2026-12-05 10:00+09',$4,'상세 글')",[id(1),id(2),ORG_A,'둘째 기록\n둘째 줄']);
   const n=await orgNote();
   assert.equal(n.title,'A 조직');assert.equal(n.kind,'note');assert.equal(n.metadata.folder,'조직 기록');
   assert.deepEqual(types(n),['line:02','detail:02','line:01']);
   const line=n.doc.doc.content[0];
   assert.equal(line.attrs.date,'2026-12-05');assert.deepEqual(line.content.map(x=>x.type),['text','hard_break','text']);
   assert.match(n.raw_text,/둘째 기록\n둘째 줄\n상세 글\n첫 기록/);
   const f=(await pool.query("select name,record_role from public.app_note_folders where id=$1",[n.metadata.folder_id])).rows[0];
   assert.deepEqual(f,{name:'조직 기록',record_role:'org_root'});
   assert.equal(n.record_props.organization_id,ORG_A);
  });
  await t.test('my own text under a date line follows that record when its date changes; trash removes the line and restore brings it back',async()=>{
   const n=await orgNote();
   const content=n.doc.doc.content.flatMap(x=>x.type==='record_detail'?[x,{type:'paragraph',content:[{type:'text',text:'사람 글'}]}]:[x]);
   await q('update public.app_notes set doc=$2 where id=$1',[n.id,{v:'ed1',doc:{type:'doc',content}}]);
   assert.deepEqual(types(await orgNote()),['line:02','detail:02','사람 글','line:01']);
   await q("update public.app_suborganization_updates set occurred_at='2026-11-20 10:00+09', raw_text='둘째 고침' where id=$1",[id(2)]);
   assert.deepEqual(types(await orgNote()),['line:01','line:02','detail:02','사람 글']);
   assert.equal((await orgNote()).doc.doc.content[1].content[0].text,'둘째 고침');
   await q('update public.app_suborganization_updates set deleted_at=now() where id=$1',[id(1)]);
   assert.deepEqual(types(await orgNote()),['line:02','detail:02','사람 글']);
   await q('update public.app_suborganization_updates set deleted_at=null where id=$1',[id(1)]);
   assert.deepEqual(types(await orgNote()),['line:01','line:02','detail:02','사람 글']);
   await q("update public.app_suborganizations set name='A 조직 새 이름' where id=$1",[ORG_A]);
   assert.equal((await orgNote()).title,'A 조직 새 이름');
  });
  await t.test('the record part of a note is server-only; my own text, tags-like metadata and sub-notes stay free',async()=>{
   const n=await orgNote();
   const touched=structuredClone(n.doc);touched.doc.content[0].content=[{type:'text',text:'몰래'}];
   await assert.rejects(q('update public.app_notes set doc=$2 where id=$1',[n.id,touched]),/RECORD_NOTE_SERVER_PART/);
   await assert.rejects(q("update public.app_notes set title='x' where id=$1",[n.id]),/RECORD_NOTE_SERVER_PART/);
   await assert.rejects(q('delete from public.app_notes where id=$1',[n.id]),/RECORD_NOTE_SERVER_PART/);
   await assert.rejects(q("update public.app_notes set metadata=metadata||'{\"folder_id\":null}' where id=$1",[n.id]),/RECORD_NOTE_SERVER_PART/);
   await assert.rejects(q("insert into public.app_notes(workspace_id,title,record_kind,record_ref,record_props) values ($1,'t','org',$2,'{}')",[WS_A,ORG_A]),/RECORD_NOTE_SERVER_ONLY|duplicate/);
   await assert.rejects(q("insert into public.app_notes(workspace_id,title,record_kind,record_ref,record_props) values ($1,'t','org',$2,'{}')",[WS_A,id(77)]),/RECORD_NOTE_SERVER_ONLY/);
   await q("update public.app_notes set metadata=metadata||'{\"pin\":true}' where id=$1",[n.id]);
   await q("insert into public.app_notes(workspace_id,title,parent_note_id) values ($1,'하위',$2)",[WS_A,n.id]);
   const root=n.metadata.folder_id;
   await assert.rejects(q("update public.app_note_folders set name='바꿈' where id=$1",[root]),/RECORD_FOLDER_SERVER_PART/);
   await assert.rejects(q('delete from public.app_note_folders where id=$1',[root]),/RECORD_FOLDER_SERVER_PART/);
   await q('update public.app_note_folders set color=3, sort_order=5 where id=$1',[root]);
   await assert.rejects(q("insert into public.app_note_folders(workspace_id,name,record_role) values ($1,'x','org_root')",[WS_A]),/permission denied/);
   await assert.rejects(q('select * from public.app_record_note_pending'),/permission denied/);
   await assert.rejects(q('insert into public.app_record_note_sync_marks values (txid_current())'),/permission denied/);
  });
  await t.test('business reports: 사업 보고 › area folder (top project) › series note by meeting name › round note; one-off under the area',async()=>{
   await q(`insert into public.app_meetings(id,workspace_id,title,series_name,meeting_at,round_no,location,business_area_id,transcript_text,notes,next_plan) values
     ($1,$5,'정례 회의 1차','정례 회의','2026-12-02 14:00+09',1,'회의실',$6,'결과 한 줄','특이 없음','다음 준비'),
     ($2,$5,'정례 회의 2차','정례 회의','2026-12-09 14:00+09',2,null,$7,null,null,null),
     ($3,$5,'한 번 보고',null,'2026-12-03 14:00+09',null,null,$6,'결과',null,null),
     ($4,$5,'영역 없음',null,'2026-12-04 14:00+09',null,null,null,null,null,null)`,[id(11),id(12),id(13),id(14),WS_A,PROJECT_A2,PROJECT_A]);
   const rows=(await pool.query("select n.record_ref,n.title,n.metadata->>'folder' folder,p.title parent,n.record_props->>'date' d from public.app_notes n left join public.app_notes p on p.id=n.parent_note_id where n.record_kind='report' order by n.title")).rows;
   assert.deepEqual(rows.map(r=>[r.title,r.folder,r.parent,r.d]),[['영역 없음','사업 보고',null,'2026-12-04'],['정례 회의 1차','가상 사업','정례 회의','2026-12-02'],['정례 회의 2차','가상 사업','정례 회의','2026-12-09'],['한 번 보고','가상 사업',null,'2026-12-03']]);
   assert.equal((await pool.query("select count(*)::int n from public.app_notes where record_kind='report_series'")).rows[0].n,1);
   const folders=(await pool.query("select f.name,f.record_role,p.name parent from public.app_note_folders f left join public.app_note_folders p on p.id=f.parent_id where f.record_role is not null order by f.name")).rows;
   assert.deepEqual(folders.map(f=>[f.name,f.record_role,f.parent]),[['가상 사업','area','사업 보고'],['사업 보고','report_root',null],['조직 기록','org_root',null]]);
   const r1=(await pool.query("select * from public.app_notes where record_ref=$1",[id(11)])).rows[0];
   assert.equal(r1.doc.doc.content[0].type,'record_body');assert.match(r1.raw_text,/^결과 한 줄\n특이사항\n특이 없음\n다음 할 일\n다음 준비$/);
   assert.equal(r1.record_props.location,'회의실');assert.equal(r1.record_props.round,1);
   // 빈 결과는 content 칸 없이(편집기 cleanDoc이 저장하는 모양과 같게 — 지킴이가 글자 그대로 비교, tests/ed-record-nodes.test.mjs와 같은 모양).
   const r4=(await pool.query("select doc from public.app_notes where record_ref=$1",[id(14)])).rows[0];
   assert.deepEqual(r4.doc.doc.content,[{type:'record_body',attrs:{rid:id(14)}}]);
  });
  await t.test('editing a report keeps my own text; area renames follow; trash and restore follow the report',async()=>{
   const r1=(await pool.query("select * from public.app_notes where record_ref=$1",[id(11)])).rows[0];
   await q('update public.app_notes set doc=$2 where id=$1',[r1.id,{v:'ed1',doc:{type:'doc',content:[...r1.doc.doc.content,{type:'paragraph',content:[{type:'text',text:'내 메모'}]}]}}]);
   await q("update public.app_meetings set transcript_text='결과 고침', series_name='임시 회의' where id=$1",[id(11)]);
   const after=(await pool.query("select n.raw_text,p.title parent from public.app_notes n join public.app_notes p on p.id=n.parent_note_id where n.record_ref=$1",[id(11)])).rows[0];
   assert.equal(after.parent,'임시 회의');assert.match(after.raw_text,/^결과 고침\n[\s\S]*\n내 메모$/);
   await pool.query("update public.app_spaces set name='가상 사업 새 이름' where id=$1",[PROJECT_A]); // 프로젝트 화면 저장(합성 표는 권한 없이 만듦)
   assert.equal((await pool.query("select name from public.app_note_folders where record_role='area'")).rows[0].name,'가상 사업 새 이름');
   await q('update public.app_meetings set deleted_at=now() where id=$1',[id(13)]);
   assert.notEqual((await pool.query("select deleted_at from public.app_notes where record_ref=$1",[id(13)])).rows[0].deleted_at,null);
   await q('update public.app_meetings set deleted_at=null where id=$1',[id(13)]);
   assert.equal((await pool.query("select deleted_at from public.app_notes where record_ref=$1",[id(13)])).rows[0].deleted_at,null);
   const series=(await pool.query("select id from public.app_notes where record_kind='report_series' and title='정례 회의'")).rows[0].id;
   await assert.rejects(q('delete from public.app_notes where id=$1',[series]),/RECORD_NOTE_SERVER_PART/);
   await assert.rejects(q('update public.app_notes set parent_note_id=null where record_ref=$1',[id(12)]),/RECORD_NOTE_SERVER_PART/);
  });
  await t.test('other workspaces: the stranger cannot write into my org; their record lands only in their own note',async()=>{
   await assert.rejects(as('authenticated',STRANGER,c=>c.query("insert into public.app_suborganization_updates(organization_id,raw_text) values ($1,'침범')",[ORG_A])),/row-level security/);
   await as('authenticated',STRANGER,c=>c.query("insert into public.app_suborganization_updates(organization_id,raw_text) values ($1,'B 기록')",[ORG_B]));
   const b=await orgNote(ORG_B);assert.equal(b.workspace_id,WS_B);assert.equal(b.title,'B 조직');
   assert.equal((await as('authenticated',STRANGER,c=>c.query("select count(*)::int n from public.app_notes where workspace_id=$1",[WS_A]))).rows[0].n,0);
   assert.deepEqual((await pool.query("select name,record_role from public.app_note_folders where workspace_id=$1 and record_role is not null",[WS_B])).rows,[{name:'관리 대상 기록',record_role:'org_root'}]);
   assert.equal(b.metadata.folder,'관리 대상 기록');
   // 주인이 이름을 고치면 다음 저장 때 폴더 이름·노트의 폴더 이름이 따라간다.
   await pool.query(`update public.app_profiles set custom_words='{"org_one":"거래처"}' where user_id=$1`,[STRANGER]);
   await as('authenticated',STRANGER,c=>c.query("insert into public.app_suborganization_updates(organization_id,raw_text) values ($1,'B 둘째')",[ORG_B]));
   assert.equal((await pool.query("select name from public.app_note_folders where workspace_id=$1 and record_role='org_root'",[WS_B])).rows[0].name,'거래처 기록');
   assert.equal((await orgNote(ORG_B)).metadata.folder,'거래처 기록');
  });
  await t.test('a failing mirror never blocks the record save; it is listed for a later resync and cleared by the next save',async()=>{
   await pool.query("alter table public.app_notes add constraint test_boom check (raw_text not like '%폭발%')");
   await q("insert into public.app_suborganization_updates(id,organization_id,raw_text) values ($1,$2,'폭발')",[id(5),ORG_A]);
   assert.equal((await pool.query('select count(*)::int n from public.app_suborganization_updates where id=$1',[id(5)])).rows[0].n,1);
   assert.deepEqual((await pool.query('select kind,code from public.app_record_note_pending')).rows,[{kind:'org',code:'23514'}]);
   await pool.query('alter table public.app_notes drop constraint test_boom');
   await q("update public.app_suborganization_updates set raw_text='고침' where id=$1",[id(5)]);
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_pending')).rows[0].n,0);
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_sync_marks')).rows[0].n,0);
  });
  await t.test('rollback (SQL Editor) removes the mirror and keeps the notes as ordinary notes',async()=>{
   const notes=(await pool.query('select count(*)::int n from public.app_notes')).rows[0].n;
   await pool.query(rollbackSQL);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   yes((await pool.query(postcheck)).rows);
   assert.equal((await pool.query('select count(*)::int n from public.app_notes')).rows[0].n,notes);
   await q("insert into public.app_suborganization_updates(organization_id,raw_text) values ($1,'되돌린 뒤')",[ORG_A]);
   assert.equal((await pool.query('select count(*)::int n from public.app_notes')).rows[0].n,notes);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
