// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('가상 사업'·'정례 회의'·'A 조직').
// NTB3: 20261211030000_record_notes_top_blank — 기록 노트(회차·회의 이름 묶음·조직) 본문 맨 위에 눌러 바로 쓰는 빈 줄.
//   서버가 기록에 맞춰 노트를 다시 맞춰도 그 빈 줄과 사람이 거기 쓴 글을 지우거나 아래로 옮기지 않는다. 고치기 전(NTR6까지) 증상을 첫 시험이 재현한다.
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
const MIG={version:'20261211030000',name:'record_notes_top_blank'};
const stemOf=m=>m.version+'_'+m.name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
pg.types.setTypeParser(1184,x=>x);
const id=n=>`2f000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ORG_C=id(500),PROJECT_A3=id(510),PROJECT_T=id(511);

// 운영 표 모양 중 앞 migration들이 쓰는 칸(record-notes-linked-db.test.mjs와 같은 합성).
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


// NTR5에서 더 쓰는 칸: 보고 종류(한 줄 업데이트), 프로젝트 휴지통 표시, 같은 작업공간 검사 트리거(운영 app_enforce_workspace_links 모양 중 사업 영역·프로젝트만).
const shape5=`
  alter table public.app_meetings add column activity_kind text;
  alter table public.app_spaces add column deleted_at timestamptz;
  alter table public.app_spaces enable row level security;
  create function private.app_enforce_workspace_links() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
  begin
    if not private.app_space_in_workspace(new.project_id, new.workspace_id) or not private.app_space_in_workspace(new.business_area_id, new.workspace_id) then
      raise exception 'cross-workspace link rejected' using errcode = '42501';
    end if;
    return new;
  end $$;
  create trigger app_meetings_workspace_consistency before insert or update on public.app_meetings for each row execute function private.app_enforce_workspace_links();
  insert into public.app_spaces(id,workspace_id,name) values ('${PROJECT_A3}','${WS_A}','둘째 사업'),('${PROJECT_T}','${WS_A}','지운 사업');
  update public.app_spaces set deleted_at = now() where id = '${PROJECT_T}';
  alter table public.app_record_links add column source_meeting_id uuid references public.app_meetings(id) on delete cascade;`;

test('NTB3: record notes keep an empty top line; the mirror never moves or drops it or the text written there',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'record-top-blank-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);await pool.query(shape5);
  for(const f of ['20261203120000_note_parent','20261209170000_note_subnote_depth3','20261210100000_record_notes_mirror','20261210110000_record_notes_writeback',
    '20261210200000_record_notes_linked','20261210210000_record_notes_backfill','20261210230000_report_area_round_titles','20261211020000_report_series_one_note'])await pool.query(await read('supabase/migrations/'+f+'.sql'));
  const files=async m=>({migration:await read('supabase/migrations/'+stemOf(m)+'.sql'),rollback:await read('docs/'+stemOf(m)+'.rollback.sql'),
    snapshot:await read('docs/'+stemOf(m)+'.snapshot.sql'),precheck:await read('docs/'+stemOf(m)+'.precheck.sql'),postcheck:await read('docs/'+stemOf(m)+'.postcheck.sql'),
    summary:await read('docs/'+stemOf(m)+'.summary.md')});
  const F=await files(MIG);
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[MIG.version,MIG.name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const q=(sql,args=[],who=OWNER)=>as('authenticated',who,c=>c.query(sql,args));
  const report=(id_,{title,series=null,at})=>q(`insert into public.app_meetings(id,workspace_id,title,series_name,meeting_at) values ($1,$2,$3,$4,$5)`,[id_,WS_A,title,series,at]);
  const orgRecord=(id_,org,text,at)=>q('insert into public.app_suborganization_updates(id,organization_id,raw_text,occurred_at) values ($1,$2,$3,$4)',[id_,org,text,at]);
  const BLANK={type:'paragraph',attrs:{style:'body2'}};
  const P=text=>({type:'paragraph',attrs:{style:'body2'},content:[{type:'text',text}]});
  const noteBy=async(kind,ref)=>(await pool.query('select id,doc,updated_at,raw_text from public.app_notes where record_kind=$1 and record_ref=$2',[kind,ref])).rows[0];
  const seriesNote=async name=>(await pool.query("select id,doc from public.app_notes where record_kind='report_series' and deleted_at is null and record_props->>'series'=$1",[name])).rows[0];
  const kinds=c=>c.map(n=>n.type==='paragraph'?(n.content?'p:'+n.content.map(x=>x.text).join(''):'blank'):n.type);
  const top=async(kind,ref)=>kinds((await noteBy(kind,ref)).doc.doc.content);
  // 사람이 노트 화면에서 저장(편집기 → app_record_note_save, 소유자).
  const save=async(kind,ref,edit)=>{const n=await noteBy(kind,ref);return q('select public.app_record_note_save($1,$2,$3,null) r',[n.id,{v:'ed1',doc:{type:'doc',content:edit(n.doc.doc.content)}},n.updated_at]);};
  const setNotes=(m,text)=>q('update public.app_meetings set notes=$2 where id=$1',[m,text]);
  const R={};for(let i=1;i<=9;i++)R[i]=id(900+i);
  const U={};for(let i=1;i<=9;i++)U[i]=id(800+i);
  const pending=async()=>(await pool.query('select count(*)::int n from public.app_record_note_pending')).rows[0].n;

  await t.test('before the fix: a new record note starts with its record block, and text written above the result block is moved below it',async()=>{
   await report(R[1],{title:'정례 회의',series:'정례 회의',at:'2026-11-03 10:00+09'});
   assert.deepEqual(await top('report',R[1]),['record_body'],'맨 위 빈 줄 없음(증상)');
   assert.deepEqual(kinds((await seriesNote('정례 회의')).doc.doc.content),[],'묶음 노트 빈 본문(증상)');
   await orgRecord(U[1],ORG_A,'첫 기록','2026-11-02 10:00+09');
   assert.deepEqual(await top('org',ORG_A),['record_line'],'조직 노트 맨 위가 날짜 줄(증상)');
   // 결과 블록 위에 글을 쓰고 저장 → 보고를 고치면 거울이 그 글을 결과 블록 아래로 옮긴다(증상).
   await save('report',R[1],c=>[P('위 메모'),...c]);
   assert.deepEqual(await top('report',R[1]),['p:위 메모','record_body']);
   await setNotes(R[1],'특이 한 줄');
   assert.deepEqual(await top('report',R[1]),['record_body','p:위 메모'],'위에 쓴 글이 아래로(증상)');
   assert.equal(await pending(),0);
  });

  let before,check;
  await t.test('pair files pass the workflow parser (expanded flow); precheck all 예; no anon/PUBLIC grants; summary three lines',async()=>{
   before=(await pool.query(F.snapshot)).rows;check=(await pool.query(F.precheck)).rows;
   for(const sql of [F.precheck,F.postcheck,F.snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   assert.equal(prepareMigration({mode:'apply',version:MIG.version,runId:'1',root}).rules,'expanded');
   assert.equal(prepareMigration({mode:'dry-run',version:MIG.version,runId:'1',root}).rules,'expanded');
   assert.deepEqual(F.summary.trim().split('\n').map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=F.migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public|service_role)\b|rtw_|disable row level|(create|alter|drop) policy|set_config|execute format|\bgrant\b/i);
   yes(check);
   assert.ok(Number(v(check)['live record notes whose top is a server block or empty'])>=3);
  });

  await t.test('dry-run leaves no trace; apply gives every live record note one empty top line (counts only) and keeps the text',async()=>{
   await pool.query(F.migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   assert.deepEqual(await top('report',R[1]),['record_body','p:위 메모']);
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
   assert.deepEqual(await top('report',R[1]),['blank','record_body','p:위 메모']);
   assert.deepEqual(await top('org',ORG_A),['blank','record_line']);
   assert.deepEqual(kinds((await seriesNote('정례 회의')).doc.doc.content),['blank']);
   assert.equal(await pending(),0);
   const run=(await pool.query('select workspace_id,needed_before,series_given_blank,needed_after,pending_left from public.app_record_note_top_blank_runs')).rows;
   assert.equal(run.length,1);
   assert.equal(run[0].workspace_id,null);assert.ok(run[0].needed_before>=3);assert.ok(run[0].series_given_blank>=1);
   assert.equal(run[0].needed_after,0);assert.equal(run[0].pending_left,0);
   await assert.rejects(q('select * from public.app_record_note_top_blank_runs'),/permission denied/);
   await assert.rejects(q("select private.app_record_note_top_blank('[]'::jsonb)"),/permission denied/);
  });

  await t.test('after the fix: new notes start with the line; text written there stays on top through every resync; a removed line comes back',async()=>{
   await report(R[2],{title:'월례 회의',series:'월례 회의',at:'2026-11-10 10:00+09'});
   assert.deepEqual(await top('report',R[2]),['blank','record_body']);
   assert.deepEqual(kinds((await seriesNote('월례 회의')).doc.doc.content),['blank']);
   // 맨 위 빈 줄에 글을 씀 → 보고를 고쳐 거울이 다시 맞춰도 글은 맨 위 그대로, 결과 블록은 새 내용.
   await save('report',R[2],c=>[P('손 메모'),...c.slice(1)]);
   await setNotes(R[2],'특이 둘');
   const c2=(await noteBy('report',R[2])).doc.doc.content;
   assert.deepEqual(kinds(c2),['p:손 메모','record_body']);
   assert.match(JSON.stringify(c2[1]),/특이 둘/);
   // 결과 블록 아래 글도 자리 그대로.
   await save('report',R[2],c=>[...c,P('아래 메모')]);
   await setNotes(R[2],'특이 셋');
   assert.deepEqual(await top('report',R[2]),['p:손 메모','record_body','p:아래 메모']);
   // 사람이 빈 줄을 지우면 다음 맞추기 때 다시 생긴다(늘 한 줄).
   await save('report',R[1],c=>c.slice(1));
   assert.deepEqual(await top('report',R[1]),['record_body','p:위 메모']);
   await setNotes(R[1],'특이 넷');
   assert.deepEqual(await top('report',R[1]),['blank','record_body','p:위 메모']);
   // 조직 노트: 맨 위 빈 줄에 쓴 글은 새 기록이 들어와도 맨 위.
   await save('org',ORG_A,c=>[P('조직 메모'),...c.slice(1)]);
   await orgRecord(U[2],ORG_A,'둘째 기록','2026-11-20 10:00+09');
   assert.deepEqual(await top('org',ORG_A),['p:조직 메모','record_line','record_line']);
   // 새 조직(첫 기록) → 맨 위 빈 줄.
   await orgRecord(U[3],ORG_A,'셋째 기록','2026-11-21 10:00+09');
   assert.equal((await top('org',ORG_A))[0],'p:조직 메모');
   assert.equal(await pending(),0);
  });

  await t.test('series notes: the empty top line does not count as hand-written text — an emptied series note still goes to the trash',async()=>{
   await report(R[3],{title:'임시 회의',series:'임시 회의',at:'2026-11-12 10:00+09'});
   assert.deepEqual(kinds((await seriesNote('임시 회의')).doc.doc.content),['blank']);
   await q("update public.app_meetings set series_name='월례 회의' where id=$1",[R[3]]);
   assert.equal(await seriesNote('임시 회의'),undefined);
   assert.equal((await pool.query(`select count(*)::int n from public.app_notes where record_kind='report' and parent_note_id=$1`,[(await seriesNote('월례 회의')).id])).rows[0].n,2);
  });

  await t.test('rollback (SQL Editor) restores the old functions and removes only untouched server lines',async()=>{
   await pool.query(F.rollback);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   assert.deepEqual(await top('report',R[1]),['record_body','p:위 메모']);
   assert.deepEqual(await top('report',R[2]),['p:손 메모','record_body','p:아래 메모']);
   assert.deepEqual(await top('org',ORG_A),['p:조직 메모','record_line','record_line','record_line']);
   assert.deepEqual(kinds((await seriesNote('월례 회의')).doc.doc.content),[]);
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
   assert.deepEqual(await top('report',R[1]),['blank','record_body','p:위 메모']);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
