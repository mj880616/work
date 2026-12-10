// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('가상 사업'·'둘째 사업'·'정례 회의').
// NTR6: 20261211010000_report_series_one_note — 사업 보고의 사업 영역을 넣거나 바꾸면 같은 회의 이름의 묶음 노트가 영역 폴더에 새로 생기고
//   '사업 보고' 바로 아래 옛 묶음 노트가 남던 일(두 벌). 고친 뒤: 회의 이름 하나에 묶음 노트 하나, 영역이 바뀌면 옮김, 이미 생긴 두 벌은 합침.
// 고치기 전(NTR5까지) 증상을 첫 시험이 재현한다.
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
import {fixture,OWNER,STRANGER,WS_A,WS_B,ORG_A,ORG_B,PROJECT_A,PROJECT_A2,PROJECT_B} from './basket4-fixture.mjs';
import {prepareMigration,checkSQL} from '../../scripts/ops/db-migration-plan.mjs';
const MIG={version:'20261211010000',name:'report_series_one_note'};
const stemOf=m=>m.version+'_'+m.name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
pg.types.setTypeParser(1184,x=>x);
const id=n=>`2e000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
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

test('NTR6: one series note per series name; an area change moves it instead of making a second one',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'report-series-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);await pool.query(shape5);
  for(const f of ['20261203120000_note_parent','20261209170000_note_subnote_depth3','20261210100000_record_notes_mirror','20261210110000_record_notes_writeback',
    '20261210200000_record_notes_linked','20261210210000_record_notes_backfill','20261210230000_report_area_round_titles'])await pool.query(await read('supabase/migrations/'+f+'.sql'));
  const files=async m=>({migration:await read('supabase/migrations/'+stemOf(m)+'.sql'),rollback:await read('docs/'+stemOf(m)+'.rollback.sql'),
    snapshot:await read('docs/'+stemOf(m)+'.snapshot.sql'),precheck:await read('docs/'+stemOf(m)+'.precheck.sql'),postcheck:await read('docs/'+stemOf(m)+'.postcheck.sql'),
    summary:await read('docs/'+stemOf(m)+'.summary.md')});
  const F=await files(MIG);
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[MIG.version,MIG.name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const q=(sql,args=[],who=OWNER)=>as('authenticated',who,c=>c.query(sql,args));
  const report=(id_,{ws=WS_A,title,series=null,at,area=null,who=OWNER})=>
    q(`insert into public.app_meetings(id,workspace_id,title,series_name,meeting_at,business_area_id) values ($1,$2,$3,$4,$5,$6)`,[id_,ws,title,series,at,area],who);
  const setArea=(m,area,none=false)=>q('update public.app_meetings set business_area_id=$2,business_area_none=$3 where id=$1',[m,area,none]);
  // 회의 이름 묶음 노트(휴지통 밖): [폴더, 회차 노트 수, 사람 글]
  const series=async name=>(await pool.query(`select s.metadata->>'folder' folder,s.raw_text,
      (select count(*)::int from public.app_notes c where c.parent_note_id=s.id and c.deleted_at is null) kids
     from public.app_notes s where s.record_kind='report_series' and s.deleted_at is null and s.record_props->>'series'=$1 order by s.id`,[name])).rows;
  const noteOf=async m=>(await pool.query(`select n.metadata->>'folder' folder,p.title parent,p.metadata->>'folder' parent_folder,p.deleted_at is not null parent_trashed
     from public.app_notes n left join public.app_notes p on p.id=n.parent_note_id where n.record_kind='report' and n.record_ref=$1`,[m])).rows[0];
  const pending=async()=>(await pool.query('select count(*)::int n from public.app_record_note_pending')).rows[0].n;
  const R={};for(let i=1;i<=12;i++)R[i]=id(900+i);

  await t.test('before the fix: putting or changing an area makes a second series note and leaves the old one under the report folder',async()=>{
   await report(R[1],{title:'갑 회의',series:'갑 회의',at:'2026-11-03 10:00+09'});
   await report(R[2],{title:'갑 회의',series:'갑 회의',at:'2026-11-10 10:00+09'});
   await report(R[3],{title:'을 회의',series:'을 회의',at:'2026-11-04 10:00+09'});
   await report(R[4],{title:'을 회의',series:'을 회의',at:'2026-11-11 10:00+09'});
   assert.deepEqual(await series('갑 회의'),[{folder:'사업 보고',raw_text:'',kids:2}]);
   // 사람이 옛 '을 회의' 묶음 노트에 글을 씀(기록 블록 밖 — 지킴이가 허용).
   await q(`update public.app_notes set doc=$2,raw_text='묶음 메모' where record_kind='report_series' and record_props->>'series'=$1`,
     ['을 회의',{v:'ed1',doc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'묶음 메모'}]}]}}]);
   // 화면 [사업영역 바꾸기] = 보고의 business_area_id 고치기(소유자 RLS).
   await setArea(R[1],PROJECT_A);await setArea(R[2],PROJECT_A);   // 갑: 두 회차 모두 → 옛 묶음 빈 채로 남음
   await setArea(R[4],PROJECT_A);                                 // 을: 최근 회차만 → 옛 묶음(글 + 1회차)과 새 묶음 두 벌
   const g=await series('갑 회의');
   assert.equal(g.length,2,'두 벌(증상)');
   assert.deepEqual(g.map(x=>[x.folder,x.kids]).sort(),[['가상 사업',2],['사업 보고',0]]);
   assert.deepEqual((await series('을 회의')).map(x=>[x.folder,x.kids]).sort(),[['가상 사업',1],['사업 보고',1]]);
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
   assert.equal(v(check)['series names with two or more notes'],'2');
  });

  await t.test('dry-run leaves no trace; apply merges the doubles into one series note in the area folder, keeps hand-written text, trashes the empty ones',async()=>{
   await pool.query(F.migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   assert.equal((await series('갑 회의')).length,2);
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
   assert.deepEqual(await series('갑 회의'),[{folder:'가상 사업',raw_text:'',kids:2}]);
   assert.deepEqual(await series('을 회의'),[{folder:'가상 사업',raw_text:'묶음 메모',kids:2}]); // 글 있는 옛 노트를 남겨 영역 폴더로 옮김
   for(const k of [1,2,3,4])assert.deepEqual(await noteOf(R[k]),{folder:'가상 사업',parent:k<3?'갑 회의':'을 회의',parent_folder:'가상 사업',parent_trashed:false},'r'+k);
   const run=(await pool.query('select workspace_id,series_trashed,doubles_left,misplaced_left,pending_left from public.app_report_series_runs')).rows;
   assert.deepEqual(run,[{workspace_id:null,series_trashed:2,doubles_left:0,misplaced_left:0,pending_left:0}]);
   assert.equal((await pool.query("select count(*)::int n from public.app_notes where record_kind='report_series' and deleted_at is not null")).rows[0].n,2); // 지우지 않고 휴지통
   assert.equal(await pending(),0);
   await assert.rejects(q('select * from public.app_report_series_backup'),/permission denied/);
   await assert.rejects(q('select * from public.app_report_series_runs'),/permission denied/);
   await assert.rejects(q("select private.app_report_series_place($1,'갑 회의')",[WS_A]),/permission denied/);
  });

  await t.test('after the fix: a report without an area, then an area, then another area — one series note that moves each time',async()=>{
   await report(R[5],{title:'병 회의',series:'병 회의',at:'2026-11-05 10:00+09'});
   await report(R[6],{title:'병 회의',series:'병 회의',at:'2026-11-12 10:00+09'});
   assert.deepEqual(await series('병 회의'),[{folder:'사업 보고',raw_text:'',kids:2}]);
   await setArea(R[6],PROJECT_A);
   assert.deepEqual(await series('병 회의'),[{folder:'가상 사업',raw_text:'',kids:2}]);
   assert.deepEqual(await noteOf(R[5]),{folder:'가상 사업',parent:'병 회의',parent_folder:'가상 사업',parent_trashed:false});
   await setArea(R[6],PROJECT_A3);                       // A → B
   assert.deepEqual(await series('병 회의'),[{folder:'둘째 사업',raw_text:'',kids:2}]);
   assert.equal((await noteOf(R[5])).folder,'둘째 사업');
   await setArea(R[6],null,true);                        // '사업 영역 없음' → '사업 보고' 바로 아래
   assert.deepEqual(await series('병 회의'),[{folder:'사업 보고',raw_text:'',kids:2}]);
   await setArea(R[5],PROJECT_A);                        // 더 오래된 회차의 영역은 자리를 정하지 않는다(가장 최근 정한 보고가 정함)
   assert.deepEqual(await series('병 회의'),[{folder:'사업 보고',raw_text:'',kids:2}]);
   assert.equal((await pool.query("select count(*)::int n from public.app_notes where record_kind='report_series' and record_props->>'series'='병 회의'")).rows[0].n,1);
   // 회의 이름을 바꿔 회차가 모두 떠나면 옛 묶음 노트는 휴지통(빈 것만).
   await q("update public.app_meetings set series_name='정 회의' where id = any($1)",[[R[5],R[6]]]);
   assert.deepEqual(await series('병 회의'),[]);
   assert.equal((await series('정 회의'))[0].kids,2);
   // 다른 작업공간의 같은 이름은 따로.
   await report(R[7],{ws:WS_B,title:'정 회의',series:'정 회의',at:'2026-11-20 10:00+09',who:STRANGER});
   assert.equal((await series('정 회의')).length,2);
   assert.equal((await as('authenticated',STRANGER,c=>c.query("select count(*)::int n from public.app_notes where workspace_id=$1",[WS_A]))).rows[0].n,0);
   assert.equal(await pending(),0);
  });

  await t.test('backfill is idempotent: a second run changes nothing',async()=>{
   const snap=async()=>(await pool.query('select id,title,raw_text,doc,metadata,parent_note_id,record_props,deleted_at from public.app_notes where record_kind is not null order by id')).rows;
   const a=await snap();
   await pool.query('insert into public.app_report_series_runs(workspace_id) values (null),($1)',[WS_A]);
   assert.deepEqual(await snap(),a);
   const runs=(await pool.query('select series_trashed,doubles_left,misplaced_left,pending_left from public.app_report_series_runs order by id')).rows.slice(1);
   assert.deepEqual(runs,[{series_trashed:0,doubles_left:0,misplaced_left:0,pending_left:0},{series_trashed:0,doubles_left:0,misplaced_left:0,pending_left:0}]);
  });

  await t.test('rollback (SQL Editor) brings back the trashed series notes and the old rule; apply again merges again',async()=>{
   await pool.query(F.rollback);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   assert.equal(await pending(),0);
   assert.deepEqual((await series('을 회의')).map(x=>[x.folder,x.kids,x.raw_text]).sort(),[['가상 사업',1,''],['사업 보고',1,'묶음 메모']]);
   assert.equal((await series('갑 회의')).length,2);
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
   assert.deepEqual(await series('을 회의'),[{folder:'가상 사업',raw_text:'묶음 메모',kids:2}]);
   assert.deepEqual(await series('갑 회의'),[{folder:'가상 사업',raw_text:'',kids:2}]);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
