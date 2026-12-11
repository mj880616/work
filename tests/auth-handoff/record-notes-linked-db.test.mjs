// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('A 조직'·'가상 사업').
// NTR4: ① 20261210200000_record_notes_linked — 조직 기록 입력칸에서 사진·파일과 함께 저장한 기록(잊지 말기 업데이트 + 연결 줄, 사진만 있는 기록 포함)도
//   조직 노트의 날짜 줄이 되고, 사진은 그 줄 상세에 노트 사진(drive:<id>)으로·노트 첨부에 같은 모양으로 놓인다. 저장 함수는 그 줄을 서버 몫으로 지킨다.
//   ② 20261210210000_record_notes_backfill — 옛 기록 소급(조직 노트·보고 노트·묶음·사업 영역 폴더, 다시 맞출 일 포함), 두 번 돌려도 같은 결과, 건수만.
// 고치기 전(DB-1·DB-2만): 옛 기록과 사진만 있는 기록에는 노트 줄이 없다(요청의 두 증상) — 첫 시험이 재현한다.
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
const LINKED={version:'20261210200000',name:'record_notes_linked'},BACKFILL={version:'20261210210000',name:'record_notes_backfill'};
const stemOf=m=>m.version+'_'+m.name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
pg.types.setTypeParser(1184,x=>x);
const id=n=>`2d000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ORG_C=id(500);

// 운영 표 모양 중 이 두 migration이 쓰는 칸만 합성한다(record-notes-writeback-db.test.mjs 모양 + 업데이트 첨부·연결 줄 표).
const shape=`
  insert into supabase_migrations.schema_migrations(version,name) values ('20261026100000','trash_notes_db');
  create table public.app_notes(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    kind text not null default 'note',title text,raw_text text not null default '',doc jsonb,metadata jsonb not null default '{}'::jsonb,
    occurred_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
    attachments jsonb not null default '[]'::jsonb,
    constraint app_notes_title_check check (kind <> 'note' or char_length(title) between 1 and 200),
    constraint app_notes_raw_text_check check (length(raw_text) <= 100000),
    constraint app_notes_attachments_check check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 1000
      and not jsonb_path_exists(attachments, '$[*].keyvalue() ? (@.key != "drive_file_id" && @.key != "file_name" && @.key != "mime_type" && @.key != "size_bytes" && @.key != "ocr")')));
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
    occurred_at timestamptz not null default now(),raw_text text not null,detail_text text,doc jsonb,deleted_at timestamptz,
    created_by uuid,updated_at timestamptz not null default now());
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
  insert into public.app_suborganizations(id,workspace_id,name) values ('${ORG_C}','${WS_A}','C 조직');
  create table public.app_profiles(user_id uuid primary key, custom_words jsonb);
  create table public.app_operator_features(workspace_id uuid not null, feature text not null);
  alter table public.app_profiles enable row level security; alter table public.app_operator_features enable row level security;
  revoke all on public.app_profiles, public.app_operator_features from public, anon, authenticated, service_role;
  insert into public.app_profiles values ('${OWNER}', null), ('${STRANGER}', null);
  insert into public.app_operator_features values ('${WS_A}', 'nojo_words');
  -- 연결 줄 표(운영 모양 중 이 migration이 읽는 칸만). 조직 기록 입력칸의 사진·파일 기록 = 업데이트(kind basket) + 이 표의 한 줄.
  create table public.app_record_links(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    google_task_id text,note_id uuid references public.app_notes(id) on delete cascade,project_id uuid references public.app_spaces(id) on delete cascade,
    organization_id uuid references public.app_suborganizations(id) on delete cascade,status text not null default 'confirmed',summary text,
    created_at timestamptz not null default now());
  alter table public.app_record_links enable row level security;
  revoke all on public.app_record_links from public,anon,authenticated,service_role;
  grant select,insert,update,delete on public.app_record_links to authenticated;
  create policy record_links_owner_all on public.app_record_links for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));`;

const photo=(fid,name='사진.jpg')=>({drive_file_id:fid,file_name:name,mime_type:'image/jpeg',size_bytes:1234});

test('NTR4: linked photo records mirrored into org notes, and the backfill of old records',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'record-linked-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);
  await pool.query(await read('supabase/migrations/20261203120000_note_parent.sql'));
  await pool.query(await read('supabase/migrations/20261209170000_note_subnote_depth3.sql'));
  const files=async m=>({migration:await read('supabase/migrations/'+stemOf(m)+'.sql'),rollback:await read('docs/'+stemOf(m)+'.rollback.sql'),
    snapshot:await read('docs/'+stemOf(m)+'.snapshot.sql'),precheck:await read('docs/'+stemOf(m)+'.precheck.sql'),postcheck:await read('docs/'+stemOf(m)+'.postcheck.sql'),
    summary:await read('docs/'+stemOf(m)+'.summary.md')});
  const L=await files(LINKED),B=await files(BACKFILL);
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async m=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[m.version,m.name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const q=(sql,args=[])=>as('authenticated',OWNER,c=>c.query(sql,args));
  const orgNote=async(org=ORG_A)=>(await pool.query("select * from public.app_notes where record_kind='org' and record_ref=$1",[org])).rows[0];
  const types=n=>n.doc.doc.content.map(x=>x.type==='record_line'?'line:'+x.attrs.date+':'+(x.content||[]).map(c=>c.text||'/').join(''):x.type==='record_detail'?'detail:'+(x.content||[]).map(c=>c.type==='image'?'img:'+c.attrs.src:c.type==='file'?'file:'+c.attrs.src:c.content?.[0]?.text||c.type).join(','):x.content?.[0]?.text||x.type);
  const save=(note,content,base)=>as('authenticated',OWNER,c=>c.query('select public.app_record_note_save($1,$2,$3,null) r',[note,{v:'ed1',doc:{type:'doc',content}},base])).then(r=>r.rows[0].r);
  const updates=async(org=ORG_A)=>(await pool.query('select count(*)::int n from public.app_suborganization_updates where organization_id=$1',[org])).rows[0].n;
  const para=text=>({type:'paragraph',content:[{type:'text',text}]});
  // 조직 기록 입력칸의 사진 저장(update-places.js saveUpdateFilesBehind): 업데이트 한 행 + 연결 한 줄. 글 없이 사진만이면 raw_text ''·요약 = 파일 한 줄.
  const photoRecord=async({note,link,org=ORG_A,at,text='',summary=null,att})=>{
   await q("insert into public.app_notes(id,workspace_id,kind,raw_text,occurred_at,attachments) values ($1,$2,'basket',$3,$4,$5)",[note,WS_A,text,at,JSON.stringify(att)]);
   await q('insert into public.app_record_links(id,workspace_id,note_id,organization_id,summary) values ($1,$2,$3,$4,$5)',[link,WS_A,note,org,summary]);
  };

  await t.test('before the fix (DB-1·DB-2 only): old records and photo-only records make no note lines — the two reported symptoms',async()=>{
   // 옛 기록: DB-1 전에 쓴 기록(C 조직)·사업 보고.
   await q("insert into public.app_suborganization_updates(id,organization_id,occurred_at,raw_text) values ($1,$2,'2026-11-01 10:00+09','C 옛 기록 하나'),($3,$2,'2026-11-03 10:00+09','C 옛 기록 둘')",[id(51),ORG_C,id(52)]);
   await q(`insert into public.app_meetings(id,workspace_id,title,series_name,meeting_at,round_no,business_area_id,transcript_text) values
     ($1,$4,'옛 정례 1차','옛 정례','2026-11-04 14:00+09',1,$5,'옛 결과'),($2,$4,'옛 정례 2차','옛 정례','2026-11-11 14:00+09',2,$5,null),($3,$4,'옛 한 번 보고',null,'2026-11-05 14:00+09',null,null,null)`,
     [id(61),id(62),id(63),WS_A,PROJECT_A2]);
   await pool.query(await read('supabase/migrations/20261210100000_record_notes_mirror.sql'));
   await pool.query(await read('supabase/migrations/20261210110000_record_notes_writeback.sql'));
   // 새 글 기록(A 조직)은 노트가 됨.
   await q("insert into public.app_suborganization_updates(id,organization_id,occurred_at,raw_text) values ($1,$2,'2026-12-01 10:00+09','A 글 기록')",[id(1),ORG_A]);
   // 사진만 넣은 기록(A 조직): 업데이트 + 연결 — 노트에 줄이 생기지 않는다(원인 ②).
   await photoRecord({note:id(11),link:id(21),at:'2026-12-08 09:00+09',summary:'회의 사진',att:[photo('fileA1'),photo('fileA2')]});
   assert.deepEqual(types(await orgNote()),['line:2026-12-01:A 글 기록']);
   assert.deepEqual((await orgNote()).attachments,[]);
   // 옛 기록(C 조직)·옛 보고는 노트가 없다(원인 ①).
   assert.equal(await orgNote(ORG_C),undefined);
   assert.equal((await pool.query("select count(*)::int n from public.app_notes where record_kind='report'")).rows[0].n,0);
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_pending')).rows[0].n,0); // 실패해 쌓인 것도 아님
  });

  const linkedBefore=(await pool.query(L.snapshot)).rows,linkedCheck=(await pool.query(L.precheck)).rows;
  await t.test('linked: pair files pass the workflow parser (expanded flow); precheck all 예; no anon/PUBLIC grants',async()=>{
   for(const sql of [L.precheck,L.postcheck,L.snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version:LINKED.version,runId:'1',root});
   assert.equal(plan.rules,'expanded');
   assert.deepEqual(plan.review.definer.sort(),['private.app_record_note_on_linked_note','private.app_record_note_on_links','private.app_record_note_org_apply','public.app_record_note_save']);
   assert.equal(prepareMigration({mode:'dry-run',version:LINKED.version,runId:'1',root}).rules,'expanded');
   assert.throws(()=>prepareMigration({mode:'rollback',version:LINKED.version,runId:'1',root}));
   assert.deepEqual(L.summary.trim().split('\n').map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=L.migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public|service_role)\b|rtw_|disable row level|drop policy|alter policy|create policy|set_config|execute format/i);
   assert.deepEqual([...code.matchAll(/\bgrant (?:execute|select|insert|update|delete|all)\b[^;]+;/gi)].map(m=>m[0]),['grant execute on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) to authenticated;']);
   yes(linkedCheck);
  });
  await t.test('linked: dry-run leaves no trace; apply passes postcheck; nothing changes until the next save',async()=>{
   await pool.query(L.migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(LINKED),0);assert.deepEqual((await pool.query(L.snapshot)).rows,linkedBefore);
   await pool.query(L.migration);assert.equal(await history(LINKED),1);
   yes((await pool.query(L.postcheck)).rows);
   for(const fn of ['private.app_record_note_on_links()','private.app_record_note_on_linked_note()','private.app_record_note_org_apply(uuid)'])
     for(const role of ['anon','authenticated','service_role'])
       assert.equal((await pool.query(`select has_function_privilege('${role}','${fn}','execute') x`)).rows[0].x,false,fn+' '+role);
   assert.deepEqual(types(await orgNote()),['line:2026-12-01:A 글 기록']);
  });

  let note;
  await t.test('a photo-only record (update + link) becomes a date line; its photos sit in the detail as note photos and in the note attachments',async()=>{
   await photoRecord({note:id(12),link:id(22),at:'2026-12-09 09:00+09',summary:'현장 사진',att:[photo('fileB1')]});
   note=await orgNote();
   // 새 사진 기록 하나가 그 조직을 맞추면, 앞서 같은 길로 저장한 사진 기록(id 21)도 함께 날짜 줄이 된다.
   assert.deepEqual(types(note),['line:2026-12-09:현장 사진','detail:img:drive:fileB1','line:2026-12-08:회의 사진','detail:img:drive:fileA1,img:drive:fileA2','line:2026-12-01:A 글 기록']);
   assert.deepEqual(note.doc.doc.content[0].attrs.rid,id(22));
   assert.deepEqual(note.doc.doc.content[1],{type:'record_detail',attrs:{rid:id(22)},content:[{type:'image',attrs:{src:'drive:fileB1',alt:''}}]});
   assert.deepEqual(note.attachments,[photo('fileB1'),photo('fileA1'),photo('fileA2')]);
   // 업데이트가 바뀌면(예: 글자 읽기 결과가 첨부에 붙음) 따라온다. 글자 읽기 값(ocr)은 노트 첨부로 옮기지 않는다.
   await q("update public.app_notes set attachments=$2 where id=$1",[id(11),JSON.stringify([{...photo('fileA1'),ocr:{text:'읽은 글'}},photo('fileA3')])]);
   note=await orgNote();
   assert.deepEqual(types(note),['line:2026-12-09:현장 사진','detail:img:drive:fileB1','line:2026-12-08:회의 사진','detail:img:drive:fileA1,img:drive:fileA3','line:2026-12-01:A 글 기록']);
   assert.deepEqual(note.attachments.map(a=>a.drive_file_id),['fileB1','fileA1','fileA3']); // 빠진 사진(fileA2)은 노트 첨부에서도 빠짐
   assert.ok(note.attachments.every(a=>!('ocr' in a)));
  });
  await t.test('text with files: the line is the text (no summary); a PDF is a file block; a summary keeps the text in the detail',async()=>{
   await photoRecord({note:id(13),link:id(23),at:'2026-12-02 09:00+09',text:'교섭 자료 받음',att:[{drive_file_id:'fileC1',file_name:'자료.pdf',mime_type:'application/pdf',size_bytes:5000}]});
   await photoRecord({note:id(14),link:id(24),at:'2026-12-03 09:00+09',text:'긴 글 본문',summary:'요약 한 줄',att:[]});
   note=await orgNote();
   const t2=types(note);
   assert.deepEqual(t2.slice(4),['line:2026-12-03:요약 한 줄','detail:긴 글 본문','line:2026-12-02:교섭 자료 받음','detail:file:drive:fileC1','line:2026-12-01:A 글 기록']);
   assert.deepEqual(note.doc.doc.content.find(x=>x.type==='record_detail'&&x.attrs.rid===id(23)).content[0],{type:'file',attrs:{src:'drive:fileC1',name:'자료.pdf',size:5000}});
   assert.match(note.raw_text.replace(/\n+/g,'\n'),/현장 사진\n회의 사진\n요약 한 줄\n긴 글 본문\n교섭 자료 받음\nA 글 기록/); // 사진 블록은 글이 없어 빈 줄
  });
  await t.test('my own text and photo stay; trash, unlink and restore of the update follow; server photos leave the attachments with their line',async()=>{
   note=await orgNote();
   // 내 글과 내 사진(노트 첨부 + 본문)을 맨 아래에 둔다.
   const c=[...note.doc.doc.content,para('내 메모'),{type:'image',attrs:{src:'drive:mine1',alt:''}}];
   await q('update public.app_notes set doc=$2, attachments=attachments||$3 where id=$1',[note.id,{v:'ed1',doc:{type:'doc',content:c}},JSON.stringify([photo('mine1','내.jpg')])]);
   await q('delete from public.app_notes where id=$1',[id(11)]); // 사진 기록 업데이트를 휴지통으로(지우기 = 휴지통 트리거)
   note=await orgNote();
   assert.ok(!types(note).some(x=>x.includes('회의 사진')));
   assert.deepEqual(note.attachments.map(a=>a.drive_file_id),['fileB1','fileC1','mine1']);
   assert.deepEqual(types(note).slice(-2),['내 메모','image']);
   await pool.query('update public.app_notes set deleted_at=null where id=$1',[id(11)]); // 휴지통에서 되살림(서버 함수 길)
   assert.ok(types(await orgNote()).includes('line:2026-12-08:회의 사진'));
   await q('delete from public.app_record_links where id=$1',[id(23)]); // 연결 빼기
   note=await orgNote();
   assert.ok(!types(note).some(x=>x.includes('교섭 자료')));
   assert.ok(!note.attachments.some(a=>a.drive_file_id==='fileC1'));
   assert.ok(note.attachments.some(a=>a.drive_file_id==='mine1'));
   // 연결 요약을 고치면 줄 글이 따라간다.
   await q("update public.app_record_links set summary='현장 사진 고침' where id=$1",[id(22)]);
   assert.ok(types(await orgNote()).includes('line:2026-12-09:현장 사진 고침'));
  });
  await t.test('saving the org note keeps linked lines server-only: no new record rows, edits to them are refused, normal chips still write back',async()=>{
   note=await orgNote();
   const n0=await updates();
   let r=await save(note.id,note.doc.doc.content,note.updated_at);
   assert.deepEqual([r.ok,r.added,r.changed,r.trashed],[true,0,0,0]);
   assert.equal(await updates(),n0);
   note=await orgNote();
   const touched=structuredClone(note.doc.doc.content);touched[0].content=[{type:'text',text:'몰래'}];
   await assert.rejects(save(note.id,touched,note.updated_at),/RECORD_NOTE_SERVER_PART/);
   const photoGone=structuredClone(note.doc.doc.content);photoGone[1].content=[];
   await assert.rejects(save(note.id,photoGone,note.updated_at),/RECORD_NOTE_SERVER_PART/);
   const twice=[note.doc.doc.content[0],...note.doc.doc.content];
   await assert.rejects(save(note.id,twice,note.updated_at),/RECORD_NOTE_SERVER_PART/);
   // 새 날짜 칩 줄은 그대로 기록 한 줄이 된다.
   const added=[{type:'record_line',attrs:{rid:null,date:'2026-12-10'},content:[{type:'text',text:'노트에서 새 기록'}]},...note.doc.doc.content];
   r=await save(note.id,added,note.updated_at);
   assert.deepEqual([r.added,r.changed,r.trashed],[1,0,0]);
   assert.equal(await updates(),n0+1);
   note=await orgNote();
   assert.equal(types(note)[0],'line:2026-12-10:노트에서 새 기록');
   assert.ok(types(note).includes('line:2026-12-09:현장 사진 고침'));
   // 연결 줄(또는 그 사진 상세)을 빼고 저장하면 거절된다(서버 몫 — 연결은 조직 화면·잊지 말기에서 뺀다).
   await assert.rejects(save(note.id,note.doc.doc.content.filter(x=>!(x.attrs?.rid===id(22))),note.updated_at),/RECORD_NOTE_SERVER_PART/);
   await assert.rejects(save(note.id,note.doc.doc.content.filter(x=>!(x.type==='record_detail'&&x.attrs?.rid===id(22))),note.updated_at),/RECORD_NOTE_SERVER_PART/);
   assert.equal((await pool.query('select count(*)::int n from public.app_record_links where id=$1',[id(22)])).rows[0].n,1);
  });
  await t.test('other workspaces and other kinds stay out: a link row of another workspace, a note-kind link and task links are not mirrored',async()=>{
   await pool.query("insert into public.app_notes(id,workspace_id,kind,raw_text,attachments) values ($1,$2,'basket','남의 업데이트',$3)",[id(15),WS_B,JSON.stringify([photo('other1')])]);
   await pool.query('insert into public.app_record_links(workspace_id,note_id,organization_id) values ($1,$2,$3)',[WS_B,id(15),ORG_A]); // 다른 작업공간 줄(합성)
   await q("insert into public.app_notes(id,workspace_id,kind,title,raw_text) values ($1,$2,'note','보통 노트','노트 글')",[id(16),WS_A]);
   await q('insert into public.app_record_links(workspace_id,note_id,organization_id) values ($1,$2,$3)',[WS_A,id(16),ORG_A]);
   await q("insert into public.app_record_links(workspace_id,google_task_id,organization_id) values ($1,'task-1',$2)",[WS_A,ORG_A]);
   const n=await orgNote();
   assert.ok(!n.raw_text.includes('남의 업데이트')&&!n.raw_text.includes('노트 글'));
   assert.ok(!n.attachments.some(a=>a.drive_file_id==='other1'));
   assert.equal((await as('authenticated',STRANGER,c=>c.query("select count(*)::int n from public.app_notes where workspace_id=$1",[WS_A]))).rows[0].n,0);
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_pending')).rows[0].n,0);
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_sync_marks')).rows[0].n,0);
  });
  await t.test('linked rollback (SQL Editor) restores the two functions, drops the triggers and takes linked lines out of org notes',async()=>{
   await pool.query(L.rollback);
   assert.equal(await history(LINKED),0);assert.deepEqual((await pool.query(L.snapshot)).rows,linkedBefore);
   yes((await pool.query(L.postcheck)).rows);
   note=await orgNote();
   assert.ok(!types(note).some(x=>x.includes('현장 사진')));
   const n0=await updates();
   await save(note.id,note.doc.doc.content,note.updated_at); // 되돌린 저장 함수가 연결 줄을 새 기록으로 착각하지 않음
   assert.equal(await updates(),n0);
   await pool.query(L.migration);assert.equal(await history(LINKED),1);
   yes((await pool.query(L.postcheck)).rows);
  });

  let backBefore,backCheck;
  await t.test('backfill: pair files pass the workflow parser (expanded flow); precheck all 예',async()=>{
   backBefore=(await pool.query(B.snapshot)).rows;backCheck=(await pool.query(B.precheck)).rows;
   for(const sql of [B.precheck,B.postcheck,B.snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version:BACKFILL.version,runId:'1',root});
   assert.equal(plan.rules,'expanded');
   assert.deepEqual(plan.review.definer,['private.app_record_note_backfill']);
   assert.deepEqual(B.summary.trim().split('\n').map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=B.migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bgrant (?:execute|select|insert|update|delete|all)\b|rtw_|disable row level|(create|alter|drop) policy|set_config|execute format/i);
   yes(backCheck);
   assert.equal(v(backCheck)['report notes to make'],'5'); // 옛 보고 셋 + 합성 기본 보고 둘(작업공간마다 하나)
  });
  await t.test('backfill: dry-run leaves no trace; apply makes notes for old records (org notes with every line, report notes with series and area) and passes postcheck',async()=>{
   // 사진만 있는 기록만 있는 조직(C 조직에 사진 기록 하나 — 노트가 이미 있는 A 조직과 달리 트리거로 이미 생긴다), 다시 맞출 일 하나(가짜 실패).
   await pool.query("insert into public.app_record_note_pending(kind,ref,workspace_id,code) values ('report',$1,$2,'XX000')",[id(63),WS_A]);
   const notesBefore=(await pool.query('select count(*)::int n from public.app_notes where record_kind is not null')).rows[0].n;
   await pool.query(B.migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(BACKFILL),0);assert.deepEqual((await pool.query(B.snapshot)).rows,backBefore);
   assert.equal((await pool.query('select count(*)::int n from public.app_notes where record_kind is not null')).rows[0].n,notesBefore);
   await pool.query(B.migration);assert.equal(await history(BACKFILL),1);
   yes((await pool.query(B.postcheck)).rows);
   const c=await orgNote(ORG_C);
   assert.deepEqual(types(c),['line:2026-11-03:C 옛 기록 둘','line:2026-11-01:C 옛 기록 하나']);
   assert.equal(c.metadata.folder,'조직 기록');
   const reports=(await pool.query("select n.title,n.metadata->>'folder' folder,p.title parent from public.app_notes n left join public.app_notes p on p.id=n.parent_note_id where n.record_kind='report' and n.record_ref = any($1) order by n.title",[[id(61),id(62),id(63)]])).rows;
   assert.deepEqual(reports.map(r=>[r.title,r.folder,r.parent]),[['옛 정례 1차','가상 사업','옛 정례'],['옛 정례 2차','가상 사업','옛 정례'],['옛 한 번 보고','사업 보고',null]]);
   const run=(await pool.query('select workspace_id,orgs,reports,pending_tried,pending_left from public.app_record_note_backfill_runs')).rows;
   assert.deepEqual(run,[{workspace_id:null,orgs:2,reports:5,pending_tried:0,pending_left:0}]); // 다시 맞출 일은 보고 맞추기에서 이미 풀림
   assert.equal((await pool.query('select count(*)::int n from public.app_record_note_pending')).rows[0].n,0);
   assert.ok(types(await orgNote()).includes('line:2026-12-08:회의 사진'));
   // 내용은 돌려주지 않는다: 실행 표·함수에 API 역할 권한 없음.
   await assert.rejects(q('select * from public.app_record_note_backfill_runs'),/permission denied/);
   await assert.rejects(q('insert into public.app_record_note_backfill_runs(workspace_id) values (null)'),/permission denied/);
  });
  await t.test('backfill is idempotent: a second run (whole or one workspace) leaves every record note the same',async()=>{
   const snap=async()=>(await pool.query('select id,doc,title,metadata,attachments,parent_note_id,record_props from public.app_notes where record_kind is not null order by id')).rows;
   const folders=async()=>(await pool.query('select id,name,parent_id from public.app_note_folders order by id')).rows;
   const a=await snap(),f=await folders();
   await pool.query('insert into public.app_record_note_backfill_runs(workspace_id) values (null),($1)',[WS_A]);
   assert.deepEqual(await snap(),a);assert.deepEqual(await folders(),f);
   const runs=(await pool.query('select workspace_id,orgs,reports from public.app_record_note_backfill_runs order by id')).rows;
   assert.deepEqual(runs.slice(1),[{workspace_id:null,orgs:2,reports:5},{workspace_id:WS_A,orgs:2,reports:4}]);
  });
  await t.test('backfill rollback (SQL Editor) removes the run table, function and trigger; record notes stay as mirror notes',async()=>{
   const notes=(await pool.query('select count(*)::int n from public.app_notes where record_kind is not null')).rows[0].n;
   await pool.query(B.rollback);
   assert.equal(await history(BACKFILL),0);assert.deepEqual((await pool.query(B.snapshot)).rows,backBefore);
   yes((await pool.query(B.postcheck)).rows);
   assert.equal((await pool.query('select count(*)::int n from public.app_notes where record_kind is not null')).rows[0].n,notes);
   // 소급 장치가 있으면 링크 rollback은 막힌다(순서: 소급 rollback 먼저).
   await pool.query(B.migration);
   await assert.rejects(pool.query(L.rollback),/RECORD_NOTES_LINKED_ROLLBACK_BLOCKED/);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
