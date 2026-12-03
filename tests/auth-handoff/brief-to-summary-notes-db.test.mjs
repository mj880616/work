// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic (가상 자료·가상 발언자만, 실제 이름·업무 내용 없음).
// SUMMARY-자료요약노트 ②(20261203140000_brief_to_summary_notes): 옛 브리핑을 '자료 요약' 노트로 한 번에 옮기는 데이터 이전.
// 지키는 것: 자료마다 가장 최근에 다 된 브리핑 한 건만(진행 중·실패·옛 다 된 건 제외) · 고친 글(edited)이 있으면 그 글 · 글 모양이 앱의 [노트로 보관](archiveNote)과 같음(v3·v2·v1·인용·쪽·우리 관련) ·
// 노트는 브리핑과 같은 작업공간·맨 위 '자료 요약' 폴더(있으면 재사용, 없으면 더함) · AI 재료 기본값 그대로 · 옛 브리핑·자료 행은 그대로 · 두 번 돌리지 않음(멱등) ·
// 남의 작업공간은 보이지 않음 · rollback은 고치지 않았고 밑줄·메모가 없는 노트만 지움.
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
import {archiveNote} from '../../app/brief-room-model.mjs';
const version='20261203140000',name='brief_to_summary_notes',stem=version+'_'+name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
const uid=(p,n)=>`${p}000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const docId=n=>uid('3a',n),briefId=n=>uid('3b',n);

// 앞 단계 표 모양만 합성한다(운영 migration 체인 전체는 각 단계 시험이 이미 지킨다). 노트 표는 운영과 같은 휴지통 트리거를 가진다.
const shape=`
  insert into supabase_migrations.schema_migrations(version,name) values ('20261113220000','document_briefs'),('20261125143000','document_brief_edit'),
    ('20261028170000','note_folders'),('20261017052234','journal_memo_notes_kind'),('20261026100000','trash_notes_db');
  create table public.app_documents(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    title text,file_name text,mime_type text);
  alter table public.app_documents enable row level security;
  revoke all on public.app_documents from public,anon,authenticated,service_role; grant select on public.app_documents to authenticated;
  create policy docs_owner on public.app_documents for select to authenticated using (private.app_is_workspace_owner(workspace_id));
  create table public.app_document_briefs(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    document_id uuid not null references public.app_documents(id) on delete cascade,status text not null default 'queued',page_count integer,brief jsonb,edited jsonb,edited_at timestamptz,
    created_at timestamptz not null default now(),updated_at timestamptz not null default now(),finished_at timestamptz);
  alter table public.app_document_briefs enable row level security;
  revoke all on public.app_document_briefs from public,anon,authenticated,service_role; grant select on public.app_document_briefs to authenticated;
  create policy briefs_owner on public.app_document_briefs for select to authenticated using (private.app_is_workspace_owner(workspace_id));
  create table public.app_notes(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    raw_text text not null default 'x' check (length(raw_text) <= 100000),occurred_at timestamptz not null default now(),created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),ai_export_allowed boolean not null default true,metadata jsonb not null default '{}'::jsonb,kind text not null default 'basket',
    title text,deleted_at timestamptz,
    constraint app_notes_kind_check check (kind in ('basket','note','work','diary')),
    constraint app_notes_title_check check (case when kind='note' then title is not null and length(btrim(title))>=1 and length(title)<=200 and title !~ '[\\r\\n]' else title is null end));
  alter table public.app_notes enable row level security;
  revoke all on public.app_notes from public,anon,authenticated,service_role; grant select,insert,update,delete on public.app_notes to authenticated;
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
    parent_id uuid references public.app_note_folders(id) on delete cascade,name text not null,sort_order integer not null default 0,created_at timestamptz not null default now(),
    constraint app_note_folders_name_check check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'));
  alter table public.app_note_folders enable row level security;
  revoke all on public.app_note_folders from public,anon,authenticated,service_role; grant select,delete on public.app_note_folders to authenticated;
  create policy note_folders_owner_all on public.app_note_folders for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create table public.app_news_highlights(id uuid primary key default gen_random_uuid(),source_type text not null,source_id uuid not null);
  create table public.app_note_comments(id uuid primary key default gen_random_uuid(),note_id uuid not null references public.app_notes(id) on delete cascade);`;

const v3={v:3,gist:['첫째 요지',' 둘째 요지 ','','셋째','넷째는 앞 셋만 남김'],
  sections:[{title:'소제목 하나',items:[{text:'항목 가',page:3,ours:true},{text:'항목 나',page:null,ours:false},{text:'  ',page:2}]},{title:'',items:[{text:'제목 없는 줄',page:7}]},{title:'빈 소제목',items:[]}],
  quotes:[{text:'여러 줄\n인용 글',speaker:'가상 발언자',heading:'가상 안건',page:12},{text:'짧은 인용',speaker:'',heading:'',page:null},{text:'',speaker:'x'}]};
const editedV3={v:3,gist:['고친 요지'],sections:[{title:'고친 소제목',items:[{text:'고친 줄',page:5,ours:false}]}],quotes:[]};
const v2={v:2,glance:['v2 요지 하나','둘'],todos:[{text:'할 일 글',due:'12/5'},{text:'기한 없음'},{text:' '}],orgs:[{name:'가상조직',text:'조직 글'},{text:'이름 없는 조직 글'}],
  counters:[{claim:'주장',reply:'답'},{claim:'답 없는 주장'}],quotes:[{text:'v2 인용',speaker:'발',page:4}]};
const v1={lead:'한 줄 요지',touches:['닿는 하나','닿는 둘'],todos:['할 일 하나'],conflicts:['부딪힘 하나']};
const DOCS=[ // n, 작업공간, 제목, 파일 이름
  [1,WS_A,'가상 자료 하나','a.pdf'],[2,WS_A,null,'파일 이름만.hwp'],[3,WS_A,'다시 만든 자료','c.pdf'],[4,WS_A,'옛 v2 자료','d.pdf'],[5,WS_A,'옛 v1 자료','e.pdf'],
  [6,WS_A,'진행 중 자료','f.pdf'],[7,WS_A,'실패 자료','g.pdf'],[8,WS_A,'다시 만드는 중','h.pdf'],
  [9,WS_B,"줄\n바꿈  있는 'x' "+'긴'.repeat(300),'i.pdf'],[10,WS_B,'빈 내용 자료','j.pdf']];
const BRIEFS=[ // n, 자료, 작업공간, 상태, 쪽수, 결과, 고친 글, 끝난 때
  [1,1,WS_A,'done',20,v3,null,'2026-11-20T03:00:00Z'],[2,2,WS_A,'done',null,v3,editedV3,'2026-11-20T03:00:00Z'],
  [3,3,WS_A,'done',null,{v:3,gist:['옛 요지'],sections:[],quotes:[]},null,'2026-11-01T01:00:00Z'],
  [4,3,WS_A,'done',null,{v:3,gist:['새 요지'],sections:[{title:'S',items:[{text:'새 줄'}]}],quotes:[]},null,'2026-11-21T01:00:00Z'],
  [5,4,WS_A,'done',null,v2,null,'2026-11-20T03:00:00Z'],[6,5,WS_A,'done',null,v1,null,'2026-11-20T03:00:00Z'],
  [7,6,WS_A,'running',null,null,null,'2026-11-20T03:00:00Z'],[8,7,WS_A,'failed',null,null,null,'2026-11-20T03:00:00Z'],
  [9,8,WS_A,'done',null,{v:3,gist:['앞서 된 요지'],sections:[],quotes:[]},null,'2026-11-10T01:00:00Z'],[10,8,WS_A,'running',null,null,null,'2026-11-25T01:00:00Z'],
  [11,9,WS_B,'done',null,{v:3,gist:['B 요지'],sections:[],quotes:[]},null,'2026-11-20T03:00:00Z'],[12,10,WS_B,'done',null,{v:3,gist:[],sections:[],quotes:[]},null,'2026-11-20T03:00:00Z']];
const MIGRATED_DOCS=[1,2,3,4,5,8,9,10]; // 옮겨질 자료(6 진행 중·7 실패는 제외)

test('SUMMARY-자료요약노트 ② DB: prechecks, dry-run, apply, note shape, idempotent, owner-only, rollback keeps edited notes',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'brief-summary-notes-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);
  for(const [n,ws,title,file] of DOCS)await pool.query('insert into public.app_documents(id,workspace_id,title,file_name) values($1,$2,$3,$4)',[docId(n),ws,title,file]);
  for(const [n,d,ws,status,page,brief,edited,at] of BRIEFS)await pool.query(
   'insert into public.app_document_briefs(id,workspace_id,document_id,status,page_count,brief,edited,created_at,updated_at,finished_at) values($1,$2,$3,$4,$5,$6,$7,$8,$8,$9)',
   [briefId(n),ws,docId(d),status,page,brief&&JSON.stringify(brief),edited&&JSON.stringify(edited),at,status==='done'?at:null]);
  // 작업공간 B에는 이미 맨 위 '자료 요약' 폴더가 있다(재사용), A에는 없다(새로 더함).
  await pool.query("insert into public.app_note_folders(id,workspace_id,name,sort_order) values($1,$2,'자료 요약',5),($3,$2,'다른 폴더',-3),($4,$5,'다른 폴더',2)",[uid('3c',1),WS_B,uid('3c',2),uid('3c',3),WS_A]);
  const migration=await read('supabase/migrations/'+stem+'.sql'),rollbackSQL=await read('docs/'+stem+'.rollback.sql');
  const snapshot=await read('docs/'+stem+'.snapshot.sql'),precheck=await read('docs/'+stem+'.precheck.sql'),postcheck=await read('docs/'+stem+'.postcheck.sql');
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value??r.ok]));
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[version,name])).rows[0].n;
  const markers=()=>pool.query("select * from public.app_notes where metadata->>'summary_from' is not null order by title");
  const frozen=async()=>(await pool.query("select md5(string_agg(row(b.*)::text,'|' order by b.id)) as b,(select md5(string_agg(row(d.*)::text,'|' order by d.id)) from public.app_documents d) as d from public.app_document_briefs b")).rows[0];
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const before=(await pool.query(snapshot)).rows,beforeCheck=v((await pool.query(precheck)).rows),briefsBefore=await frozen();

  await t.test('pair files pass the workflow parser; the migration takes the approval-once expanded flow and only adds rows',async()=>{
   for(const sql of [precheck,postcheck,snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version,runId:'1',root});
   assert.equal(plan.rules,'expanded');assert.deepEqual(plan.targets,[]);
   assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).rules,'expanded');
   const summary=(await read('docs/'+stem+'.summary.md')).trim().split('\n');
   assert.deepEqual(summary.map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=migration.replace(/--.*$/gm,'');
   assert.match(code,/^begin;\n/);assert.match(code,/\ncommit;\n$/);
   assert.doesNotMatch(code,/\bto (anon|public)\b|rtw_|disable row level|drop policy|alter policy|\bgrant\b|\bcreate (function|trigger|table|policy)\b|\balter table\b|\bdrop\b/i);
   // 옛 브리핑·자료 표는 읽기만 한다(넣기·고치기·지우기 없음).
   assert.doesNotMatch(code,/\b(update|delete\s+from|insert\s+into)\s+public\.app_(document_briefs|documents)\b/i);
   assert.match(rollbackSQL,/SQL Editor\(폰 경로 C\) 전용/);
   assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}));
  });
  await t.test('precheck: conditions are 예, 8 documents to migrate; postcheck last line is 예/아니오 only (no number lines)',async()=>{
   assert.equal(beforeCheck['new migration absent'],'예');assert.equal(beforeCheck['prerequisites recorded'],'예');assert.equal(beforeCheck['tables and columns present'],'예');
   assert.equal(beforeCheck['RLS enabled'],'예');assert.equal(beforeCheck['anon table privilege'],'아니오');assert.equal(beforeCheck['already migrated notes'],'0');
   assert.equal(beforeCheck['docs with done brief'],String(MIGRATED_DOCS.length));assert.equal(beforeCheck['workspaces with done brief'],'2');
   assert.equal(beforeCheck['briefs done with edited'],'1');assert.equal(beforeCheck['briefs queued or running'],'2');assert.equal(beforeCheck['briefs failed'],'1');
   assert.equal(beforeCheck['done briefs v3'],'7');assert.equal(beforeCheck['done briefs v2'],'1');assert.equal(beforeCheck['done briefs v1 or other'],'1');
   assert.equal(beforeCheck['workspaces with summary folder'],'1');assert.equal(beforeCheck['workspaces needing new folder'],'1');
   const post=(await pool.query(postcheck)).rows;
   for(const r of post)assert.match(String(r.value),/^(예|아니오)$/,r.item);
   assert.match(String(post.at(-1).value),/^(예|아니오)$/); // 마지막 줄도 예/아니오(숫자 줄 없음)
   // 실패 조건: 앞 단계 기록이 다르면 아무것도 바꾸지 않고 멈춘다.
   await pool.query("update supabase_migrations.schema_migrations set name='x' where version='20261125143000'");
   await assert.rejects(pool.query(migration),/BRIEF_TO_SUMMARY_NOTES_PREREQUISITE_CHANGED/);await pool.query('rollback');
   await pool.query("update supabase_migrations.schema_migrations set name='document_brief_edit' where version='20261125143000'");
   assert.equal(await history(),0);assert.equal((await markers()).rowCount,0);assert.deepEqual((await pool.query(snapshot)).rows,before);
  });
  await t.test('dry-run leaves no trace',async()=>{
   await pool.query(migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.equal((await markers()).rowCount,0);
   assert.deepEqual((await pool.query(snapshot)).rows,before);assert.deepEqual(v((await pool.query(precheck)).rows),beforeCheck);
   assert.equal((await pool.query('select count(*)::int n from public.app_note_folders')).rows[0].n,3);
  });
  await t.test('apply: one note per latest done brief, same shape as the app archive note, folders reused or added, briefs untouched',async()=>{
   await pool.query(migration);assert.equal(await history(),1);
   for(const r of (await pool.query(postcheck)).rows)assert.equal(r.value,'예',r.item);
   const notes=(await markers()).rows;
   assert.equal(notes.length,MIGRATED_DOCS.length);
   assert.deepEqual(notes.map(n=>n.metadata.summary.doc).sort(),MIGRATED_DOCS.map(docId).sort());
   const bySrc=new Map(BRIEFS.map(b=>[briefId(b[0]),b]));
   for(const n of notes){
    const doc=DOCS.find(d=>docId(d[0])===n.metadata.summary.doc),b=bySrc.get(n.metadata.summary_from);
    assert.equal(n.workspace_id,doc[1],'작업공간');assert.equal(b[2],n.workspace_id);
    assert.equal(n.kind,'note');assert.equal(n.ai_export_allowed,true);assert.equal(n.deleted_at,null);assert.equal(n.metadata.markdown,true);
    assert.equal(n.metadata.summary.by,'ai');assert.equal('sig' in n.metadata.summary,false);
    const label=String(doc[2]||doc[3]||'이름 없는 자료').replace(/[\s\x00-\x1f]+/g,' ').trim();
    assert.equal(n.title,[...`자료 요약 · ${label}`].slice(0,200).join(''));assert.equal(n.metadata.summary.name,[...label].slice(0,120).join(''));
    // 글 모양: 출처 줄만 다르고(앱 쪽은 파일 종류 꼬리표) 나머지는 [노트로 보관]과 글자까지 같다.
    const archived=archiveNote({doc:{id:doc[0],title:doc[2],file_name:doc[3]},row:{brief:b[5],edited:b[6],page_count:b[4],finished_at:b[7]}});
    assert.equal(n.raw_text.split('\n\n').slice(1).join('\n\n'),archived.raw_text.split('\n\n').slice(1).join('\n\n'),doc[2]||doc[3]);
    assert.match(n.raw_text,/^출처: 자료 요약 · 20\d\d-\d\d-\d\d · /);
    assert.equal(n.created_at.getTime(),n.updated_at.getTime());assert.equal(n.occurred_at.getTime(),new Date(b[7]).getTime());
   }
   // 가장 최근 다 된 것: 3번 자료는 새 요지, 8번 자료는 진행 중인 새 행이 있어도 앞서 다 된 글.
   const text=d=>notes.find(n=>n.metadata.summary.doc===docId(d)).raw_text;
   assert.match(text(3),/새 요지/);assert.doesNotMatch(text(3),/옛 요지/);assert.match(text(8),/앞서 된 요지/);
   assert.match(text(2),/고친 요지/);assert.doesNotMatch(text(2),/첫째 요지/); // 고친 글을 옮김
   assert.equal(notes.some(n=>[6,7].some(d=>n.metadata.summary.doc===docId(d))),false); // 진행 중·실패는 옮기지 않음
   // 폴더: A는 새로 하나, B는 있던 것 그대로(두 번째 '자료 요약' 폴더 없음). 노트는 모두 그 폴더에.
   const folders=(await pool.query("select * from public.app_note_folders where name='자료 요약'")).rows;
   assert.equal(folders.length,2);assert.equal(folders.find(f=>f.workspace_id===WS_B).id,uid('3c',1));
   const fa=folders.find(f=>f.workspace_id===WS_A);assert.equal(fa.parent_id,null);assert.equal(fa.sort_order,1); // 맨 위 폴더 중 가장 앞(2) 앞(1)
   for(const n of notes){const f=folders.find(x=>x.workspace_id===n.workspace_id);assert.equal(n.metadata.folder_id,f.id);assert.equal(n.metadata.folder,'자료 요약');}
   assert.deepEqual(await frozen(),briefsBefore); // 옛 브리핑·자료 행은 그대로
   // 구조(칸·정책·권한·트리거)는 그대로, 기록 한 줄만 늘었다.
   const after=(await pool.query(snapshot)).rows;assert.deepEqual(after.filter(r=>r.kind!=='history'),before.filter(r=>r.kind!=='history'));
   assert.equal(after.filter(r=>r.kind==='history').length,before.filter(r=>r.kind==='history').length+1);
  });
  await t.test('running it again is refused and adds nothing (idempotent)',async()=>{
   const n=(await markers()).rowCount;
   await assert.rejects(pool.query(migration),/BRIEF_TO_SUMMARY_NOTES_PREREQUISITE_CHANGED/);await pool.query('rollback');
   assert.equal((await markers()).rowCount,n);assert.equal(await history(),1);
  });
  await t.test('only the owner sees the notes; a stranger sees none; the notes are ordinary notes the owner can edit',async()=>{
   const seen=(await as('authenticated',OWNER,c=>c.query("select workspace_id from public.app_notes where metadata->>'summary_from' is not null"))).rows;
   assert.equal(seen.length,6);assert.ok(seen.every(r=>r.workspace_id===WS_A));
   assert.equal((await as('authenticated',STRANGER,c=>c.query("select 1 from public.app_notes where workspace_id=$1",[WS_A]))).rowCount,0);
   assert.equal((await as('authenticated',STRANGER,c=>c.query("select 1 from public.app_notes where metadata->>'summary_from' is not null"))).rowCount,2);
   assert.equal((await as('authenticated',OWNER,c=>c.query("update public.app_notes set raw_text=raw_text||'!' where metadata->'summary'->>'doc'=$1",[docId(4)]))).rowCount,1);
  });
  await t.test('rollback removes only untouched notes without marks or comments, keeps edited ones, folders and old briefs, and drops the record',async()=>{
   await pool.query("update public.app_notes set updated_at=created_at+interval '1 minute' where metadata->'summary'->>'doc'=$1",[docId(4)]); // 이전 뒤 고친 노트(앱 저장과 같음)
   const marked=(await pool.query("select id from public.app_notes where metadata->'summary'->>'doc'=$1",[docId(5)])).rows[0].id;
   await pool.query("insert into public.app_news_highlights(source_type,source_id) values('note',$1)",[marked]); // 밑줄을 단 노트
   const commented=(await pool.query("select id from public.app_notes where metadata->'summary'->>'doc'=$1",[docId(1)])).rows[0].id;
   await pool.query('insert into public.app_note_comments(note_id) values($1)',[commented]); // 메모를 단 노트
   await pool.query(rollbackSQL);
   const left=(await markers()).rows.map(n=>n.metadata.summary.doc).sort();
   assert.deepEqual(left,[docId(1),docId(4),docId(5)].sort());
   assert.equal((await pool.query('select count(*)::int n from public.app_notes where deleted_at is not null')).rows[0].n,0); // 영구 삭제(휴지통에 남지 않음)
   assert.equal(await history(),0);assert.equal((await pool.query("select count(*)::int n from public.app_note_folders where name='자료 요약'")).rows[0].n,2);
   assert.deepEqual(await frozen(),briefsBefore);
   assert.deepEqual((await pool.query(snapshot)).rows,before);
   for(const r of (await pool.query(postcheck)).rows)assert.equal(r.value,'예',r.item);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
