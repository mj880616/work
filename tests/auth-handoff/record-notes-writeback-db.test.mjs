// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('A 조직'·'가상 사업').
// NTR3 DB-2(20261210110000_record_notes_writeback): 노트 → 옛 표. 기록 노트 저장 함수 public.app_record_note_save 하나가
// 같은 거래에서 노트와 조직 기록(app_suborganization_updates)·사업 보고(app_meetings)를 함께 바꾼다.
// 날짜 줄 글·날짜 칩·상세 고침 → 기록 고침, 새 날짜 줄 → 기록 1행(id는 서버), 칩을 지운 줄 → 휴지통(글은 노트에 보통 글로 남음),
// 보고 노트 틀 칸 → 사업 보고 칸, 결과 블록은 서버만, 다른 작업공간 0·anon/PUBLIC 실행권 없음, 거울과 되부름 없음, 짝 파일 흐름.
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
const version='20261210110000',name='record_notes_writeback',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
// 노트 updated_at은 마이크로초까지 비교하므로(기준 시각) 글자로 받는다(앱도 PostgREST 글자를 그대로 돌려줌).
pg.types.setTypeParser(1184,x=>x);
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
  insert into public.app_operator_features values ('${WS_A}', 'nojo_words');
  -- 운영 조직 기록 표의 칸(만든 사람·고친 시각) — DB-2가 새 기록에 쓴다.
  alter table public.app_suborganization_updates add column created_by uuid, add column updated_at timestamptz not null default now();`;

test('NTR3 DB-2: saving a record note writes the org records and business reports back in the same transaction',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'record-writeback-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);
  await pool.query(await read('supabase/migrations/20261203120000_note_parent.sql'));
  await pool.query(await read('supabase/migrations/20261209170000_note_subnote_depth3.sql'));
  await pool.query(await read('supabase/migrations/20261210100000_record_notes_mirror.sql'));
  const migration=await read('supabase/migrations/'+stem+'.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql');
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const owner=fn=>as('authenticated',OWNER,fn);
  const q=(sql,args=[])=>owner(c=>c.query(sql,args));
  const orgNote=async(org=ORG_A)=>(await pool.query("select * from public.app_notes where record_kind='org' and record_ref=$1",[org])).rows[0];
  const types=n=>n.doc.doc.content.map(x=>x.type==='record_line'?'line:'+x.attrs.date+':'+(x.content||[]).map(c=>c.text||'/').join(''):x.type==='record_detail'?'detail':x.content?.[0]?.text||x.type);
  const save=(note,content,base,props=null,who=OWNER)=>as('authenticated',who,c=>c.query('select public.app_record_note_save($1,$2,$3,$4) r',[note,{v:'ed1',doc:{type:'doc',content}},base,props])).then(r=>r.rows[0].r);
  const rows=async(org=ORG_A)=>(await pool.query("select id,raw_text,detail_text,to_char(occurred_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI') at,deleted_at is not null trashed,created_by from public.app_suborganization_updates where organization_id=$1 order by occurred_at desc,id desc",[org])).rows;
  const para=text=>({type:'paragraph',content:[{type:'text',text}]});
  const before=(await pool.query(snapshot)).rows,beforeCheck=(await pool.query(precheck)).rows;

  await t.test('pair files pass the workflow parser (expanded flow); precheck all 예; no anon/PUBLIC grants in the file',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');
   assert.deepEqual(plan.review.definer.sort(),['private.app_record_writeback_day','private.app_record_writeback_plain','public.app_record_note_save']);
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).rules,'expanded');
   const summary=(await read('docs/'+stem+'.summary.md')).trim().split('\n');
   assert.deepEqual(summary.map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public|service_role)\b|rtw_|disable row level|drop policy|alter policy|create policy|set_config|create trigger|execute format/i);
   assert.deepEqual([...code.matchAll(/grant [^;]+;/gi)].map(m=>m[0]),['grant execute on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) to authenticated;']);
   yes(beforeCheck);
  });
  await t.test('dry-run leaves no trace; apply passes postcheck; nothing changes for existing rows',async()=>{
   await pool.query(migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   await pool.query(migration);assert.equal(await history(),1);
   yes((await pool.query(postcheck)).rows);
   for(const role of ['anon','service_role','public_probe'])
     assert.equal((await pool.query(`select has_function_privilege('${role}','public.app_record_note_save(uuid,jsonb,timestamptz,jsonb)','execute') x`)).rows[0].x,false,role);
   await assert.rejects(as('anon','',c=>c.query("select public.app_record_note_save(gen_random_uuid(),'{}'::jsonb,now(),null)")),/permission denied/);
   await assert.rejects(q("select private.app_record_writeback_plain('[]'::jsonb)"),/permission denied/);
  });
  let note;
  await t.test('setup: two org records mirrored into the org note (DB-1)',async()=>{
   await q("insert into public.app_suborganization_updates(id,organization_id,occurred_at,raw_text,detail_text) values ($1,$3,'2026-12-01 10:00+09','첫 기록',null),($2,$3,'2026-12-05 15:30+09','둘째 기록','상세 글')",[id(1),id(2),ORG_A]);
   note=await orgNote();
   assert.deepEqual(types(note),['line:2026-12-05:둘째 기록','detail','line:2026-12-01:첫 기록']);
  });
  await t.test('editing a line text, its date chip and its detail updates the record in the same save; my text follows the record',async()=>{
   const c=structuredClone(note.doc.doc.content);
   c[0].content=[{type:'text',text:'둘째 고침'}];c[0].attrs.date='2026-12-07';
   c[1].content=[para('상세 고침'),para('둘째 줄')];
   c.push(para('내 메모'));
   const r=await save(note.id,c,note.updated_at);
   assert.deepEqual([r.ok,r.added,r.changed,r.trashed],[true,0,1,0]);
   const [a,b]=await rows();
   assert.deepEqual([a.raw_text,a.detail_text,a.at],['둘째 고침','상세 고침\n둘째 줄','2026-12-07 15:30']); // 시각은 그대로, 날짜만
   assert.deepEqual([b.raw_text,b.at],['첫 기록','2026-12-01 10:00']);
   note=await orgNote();
   assert.equal(new Date(r.updated_at).getTime(),new Date(note.updated_at).getTime());
   assert.deepEqual(types(note),['line:2026-12-07:둘째 고침','detail','line:2026-12-01:첫 기록','내 메모']);
   assert.equal(note.doc.doc.content[1].content[0].content[0].text,'상세 고침');
  });
  await t.test('a new date line (no id, or a made-up id) becomes one new record with a server id; moving a date reorders lines',async()=>{
   const c=structuredClone(note.doc.doc.content);
   c.splice(3,0,{type:'record_line',attrs:{rid:null,date:'2026-12-09'},content:[{type:'text',text:'새 기록'}]},para('새 줄 아래 내 글'),
     {type:'record_line',attrs:{rid:id(999),date:'2026-11-30'},content:[{type:'text',text:'가짜 id 줄'}]});
   const r=await save(note.id,c,note.updated_at);
   assert.deepEqual([r.added,r.changed,r.trashed],[2,0,0]);
   const all=await rows();
   assert.deepEqual(all.map(x=>[x.raw_text,x.at.slice(0,10),x.created_by]),[['새 기록','2026-12-09',OWNER],['둘째 고침','2026-12-07',null],['첫 기록','2026-12-01',null],['가짜 id 줄','2026-11-30',OWNER]]);
   assert.ok(!all.some(x=>x.id===id(999)),'client id not trusted');
   note=await orgNote();
   assert.deepEqual(types(note),['line:2026-12-09:새 기록','새 줄 아래 내 글','line:2026-12-07:둘째 고침','detail','line:2026-12-01:첫 기록','line:2026-11-30:가짜 id 줄','내 메모']); // 내 메모는 바로 위 날짜 줄(가짜 id 줄)을 따라감
  });
  await t.test('removing a date chip (the line becomes plain text) sends that record to the trash and keeps the text visible',async()=>{
   const c=structuredClone(note.doc.doc.content);
   const i=c.findIndex(x=>x.type==='record_line'&&x.content[0].text==='첫 기록');
   c[i]=para('첫 기록');
   const r=await save(note.id,c,note.updated_at);
   assert.deepEqual([r.added,r.changed,r.trashed],[0,0,1]);
   assert.equal((await rows()).find(x=>x.raw_text==='첫 기록').trashed,true);
   note=await orgNote();
   assert.deepEqual(types(note),['line:2026-12-09:새 기록','새 줄 아래 내 글','line:2026-12-07:둘째 고침','detail','첫 기록','line:2026-11-30:가짜 id 줄','내 메모']);
   // 휴지통에서 되살리면 날짜 줄이 다시 생긴다(DB-1 거울).
   await q('update public.app_suborganization_updates set deleted_at=null where id=$1',[id(1)]);
   note=await orgNote();
   assert.ok(types(note).includes('line:2026-12-01:첫 기록'));
  });
  await t.test('only my own text changed: no record write; stale base, empty line, bad date and nested record blocks are refused with nothing changed',async()=>{
   const c=structuredClone(note.doc.doc.content);c.push(para('끝 메모'));
   const r=await save(note.id,c,note.updated_at);
   assert.deepEqual([r.added,r.changed,r.trashed],[0,0,0]);
   const stale=note.updated_at;note=await orgNote();
   const snap=JSON.stringify(await rows());
   await assert.rejects(save(note.id,note.doc.doc.content,stale),/STALE/);
   const empty=structuredClone(note.doc.doc.content);empty[0].content=[];
   await assert.rejects(save(note.id,empty,note.updated_at),/RECORD_LINE_EMPTY/);
   const bad=structuredClone(note.doc.doc.content);bad[0].attrs.date='2026-02-30';
   await assert.rejects(save(note.id,bad,note.updated_at),/BAD_INPUT/);
   const nested=[...note.doc.doc.content,{type:'toggle',content:[{type:'record_line',attrs:{rid:null,date:'2026-12-01'},content:[{type:'text',text:'숨김'}]}]}];
   await assert.rejects(save(note.id,nested,note.updated_at),/BAD_INPUT/);
   const orphan=[{type:'record_detail',attrs:{rid:id(2)},content:[para('주인 없는 상세')]},...note.doc.doc.content];
   await assert.rejects(save(note.id,orphan,note.updated_at),/BAD_INPUT/);
   assert.equal(JSON.stringify(await rows()),snap);
   assert.equal((await orgNote()).updated_at,note.updated_at);
   // 노트 표에 직접 고치는 길은 DB-1 지킴이가 그대로 막는다.
   const touched=structuredClone(note.doc);touched.doc.content[0].content=[{type:'text',text:'몰래'}];
   await assert.rejects(q('update public.app_notes set doc=$2 where id=$1',[note.id,touched]),/RECORD_NOTE_SERVER_PART/);
  });
  await t.test('weekly report, work journal and HWP inputs are the same: a note save leaves the record row exactly as the org record screen would',async()=>{
   // 주간보고·업무일지·한글 파일은 조직 기록 행(raw_text·detail_text·occurred_at·deleted_at·doc)을 읽는다(⑤ 전까지 그대로).
   // 같은 고침을 기록 화면(표 PATCH)과 노트 저장(이 함수)으로 각각 한 뒤 두 행의 읽는 칸이 같은지 본다.
   await q("insert into public.app_suborganization_updates(id,organization_id,occurred_at,raw_text,detail_text) values ($1,$3,'2026-11-10 09:15+09','화면 쪽','상세'),($2,$3,'2026-11-10 09:15+09','노트 쪽','상세')",[id(41),id(42),ORG_A]);
   await q("update public.app_suborganization_updates set raw_text='같은 고침', detail_text='새 상세\n둘째', occurred_at='2026-11-12 09:15+09', doc=null where id=$1",[id(41)]);
   note=await orgNote();
   const c=structuredClone(note.doc.doc.content);
   const i=c.findIndex(x=>x.type==='record_line'&&x.attrs.rid===id(42));
   c[i].content=[{type:'text',text:'같은 고침'}];c[i].attrs.date='2026-11-12';
   c[i+1].content=[para('새 상세'),para('둘째')];
   await save(note.id,c,note.updated_at);
   const read=async rid=>(await pool.query("select raw_text,detail_text,occurred_at,deleted_at,doc,organization_id from public.app_suborganization_updates where id=$1",[rid])).rows[0];
   assert.deepEqual(await read(id(42)),await read(id(41)));
   note=await orgNote();
  });
  await t.test('other workspaces: a stranger gets NOT_FOUND for my note and cannot reach my org through their own note',async()=>{
   await assert.rejects(save(note.id,note.doc.doc.content,note.updated_at,null,STRANGER),/NOT_FOUND/);
   await as('authenticated',STRANGER,c=>c.query("insert into public.app_suborganization_updates(organization_id,raw_text) values ($1,'B 기록')",[ORG_B]));
   const b=await orgNote(ORG_B);
   // 남의 기록 id를 넣어도 새 기록(자기 조직)으로만 들어간다.
   const c=[...b.doc.doc.content,{type:'record_line',attrs:{rid:id(2),date:'2026-12-02'},content:[{type:'text',text:'B 둘째'}]}];
   const r=await save(b.id,c,b.updated_at,null,STRANGER);
   assert.equal(r.added,1);
   assert.equal((await rows()).find(x=>x.id===id(2)).raw_text,'둘째 고침');
   assert.deepEqual((await rows(ORG_B)).map(x=>x.raw_text).sort(),['B 기록','B 둘째']);
   await assert.rejects(save(note.id,note.doc.doc.content,note.updated_at,null,''),/NOT_SIGNED_IN/);
  });
  await t.test('report note: field values write back to the business report; the result block stays server-only',async()=>{
   await q(`insert into public.app_meetings(id,workspace_id,title,series_name,meeting_at,round_no,location,business_area_id,transcript_text) values
     ($1,$2,'정례 회의 1차','정례 회의','2026-12-02 14:00+09',1,'회의실',$3,'결과 한 줄')`,[id(11),WS_A,PROJECT_A]);
   const rn=(await pool.query("select * from public.app_notes where record_kind='report' and record_ref=$1",[id(11)])).rows[0];
   const c=[...rn.doc.doc.content,para('보고 메모')];
   const r=await save(rn.id,c,rn.updated_at,{date:'2026-12-03',title:'정례 회의 2차',round:2,location:'',series:'정례 회의'});
   assert.equal(r.changed,1);
   const m=(await pool.query("select title,round_no,location,to_char(meeting_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI') at from public.app_meetings where id=$1",[id(11)])).rows[0];
   assert.deepEqual(m,{title:'정례 회의 2차',round_no:2,location:null,at:'2026-12-03 14:00'});
   const after=(await pool.query("select * from public.app_notes where id=$1",[rn.id])).rows[0];
   assert.equal(after.title,'정례 회의 2차');assert.equal(after.record_props.date,'2026-12-03');
   assert.deepEqual(after.doc.doc.content.map(x=>x.type),['record_body','paragraph']);
   const body=structuredClone(after.doc.doc.content);body[0].content=[para('몰래 결과')];
   await assert.rejects(save(rn.id,body,after.updated_at,null),/RECORD_NOTE_SERVER_PART/);
   await assert.rejects(save(rn.id,after.doc.doc.content,after.updated_at,{owner:'x'}),/BAD_INPUT/);
   await assert.rejects(save(rn.id,after.doc.doc.content,after.updated_at,{round:'두'}),/BAD_INPUT/);
   const series=(await pool.query("select id,updated_at from public.app_notes where record_kind='report_series'")).rows[0];
   await assert.rejects(save(series.id,[],series.updated_at),/NOT_RECORD_NOTE/);
  });
  await t.test('no loop with the mirror: marks are cleared and nothing is pending after saves',async()=>{
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_sync_marks')).rows[0].n,0);
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_pending')).rows[0].n,0);
   // 거울 도중(서버 쓰기 표시가 있는 거래)에는 부를 수 없다.
   const n=await orgNote();
   await assert.rejects(owner(async c=>{await c.query('reset role');await c.query('insert into public.app_record_note_sync_marks values (txid_current())');
     await c.query('set local role authenticated');return c.query('select public.app_record_note_save($1,$2,$3,null)',[n.id,n.doc,n.updated_at]);}),/BUSY/);
  });
  await t.test('rollback (SQL Editor) removes the function; saved record edits stay',async()=>{
   const kept=JSON.stringify(await rows());
   await pool.query(rollbackSQL);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(snapshot)).rows,before);
   yes((await pool.query(postcheck)).rows);
   assert.equal(JSON.stringify(await rows()),kept);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
