// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('가상 사업'·'A노조'·'정례 회의').
// NTR5: 20261210230000_report_area_round_titles — ① 사업 영역을 비워 두고 저장한 보고에 같은 작업공간의 비슷한 보고(같은 회의 이름 → 같은 제목 →
//   같은 제목 앞부분)의 가장 최근 사업 영역을 서버가 채운다(저장 때 + 옛 보고 소급, 사람이 고른 값·'없음'은 그대로, 다른 작업공간은 안 봄).
//   ⑷ 지난 보고로 못 정하면 제목·회의 이름 안의 프로젝트·연결 담당조직 이름(가장 긴 이름, 갈리면 비움). 차수: 묶음마다 모순 없이 정해지는 빈 차수만 채움.
//   ② 보고 노트 제목 = 'YYMMDD_제N차_이름'(차수 없으면 'YYMMDD_이름'), 찾기용 raw_text 첫 줄 = 회의 이름.
// 고치기 전(NTR4까지): 빈 보고는 '사업 보고' 바로 아래, 같은 회의 이름 회차 노트가 모두 같은 제목 — 첫 시험이 재현한다.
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
const MIG={version:'20261210230000',name:'report_area_round_titles'};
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

test('NTR5: empty business areas filled from similar reports, round notes titled by date and round',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'report-area-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);await pool.query(shape5);
  for(const f of ['20261203120000_note_parent','20261209170000_note_subnote_depth3','20261210100000_record_notes_mirror','20261210110000_record_notes_writeback',
    '20261210200000_record_notes_linked','20261210210000_record_notes_backfill'])await pool.query(await read('supabase/migrations/'+f+'.sql'));
  const files=async m=>({migration:await read('supabase/migrations/'+stemOf(m)+'.sql'),rollback:await read('docs/'+stemOf(m)+'.rollback.sql'),
    snapshot:await read('docs/'+stemOf(m)+'.snapshot.sql'),precheck:await read('docs/'+stemOf(m)+'.precheck.sql'),postcheck:await read('docs/'+stemOf(m)+'.postcheck.sql'),
    summary:await read('docs/'+stemOf(m)+'.summary.md')});
  const F=await files(MIG);
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[MIG.version,MIG.name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const q=(sql,args=[],who=OWNER)=>as('authenticated',who,c=>c.query(sql,args));
  // 사업 보고 한 건 저장(앱 REST POST와 같은 길: 소유자 RLS로 app_meetings insert).
  const report=(id_,{ws=WS_A,title,series=null,at,round=null,area=null,project=null,none=false,kind=null,who=OWNER})=>
    q(`insert into public.app_meetings(id,workspace_id,title,series_name,meeting_at,round_no,business_area_id,project_id,business_area_none,activity_kind)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning business_area_id`,[id_,ws,title,series,at,round,area,project,none,kind],who).then(r=>r.rows[0].business_area_id);
  const areaOf=async m=>(await pool.query('select business_area_id from public.app_meetings where id=$1',[m])).rows[0].business_area_id;
  const noteOf=async m=>(await pool.query(`select n.title,n.raw_text,n.metadata->>'folder' folder,p.title parent,n.doc,n.updated_at,n.id from public.app_notes n
     left join public.app_notes p on p.id=n.parent_note_id where n.record_kind='report' and n.record_ref=$1`,[m])).rows[0];

  // 옛 보고(이 migration 전): 거울이 노트를 이미 만든 상태. 시각은 서울 기준.
  const R={};for(let i=1;i<=20;i++)R[i]=id(600+i);
  const roundOf=async m=>(await pool.query('select round_no from public.app_meetings where id=$1',[m])).rows[0].round_no;
  const RB=id(690);
  await t.test('before the fix: reports saved without an area sit right under the report folder, round notes share one title',async()=>{
   await report(R[10],{title:'정례 회의 0차',series:'정례 회의',at:'2026-10-01 14:00+09',none:true});           // 오래전 '없음'(더 최근 보고가 이긴다)
   await report(R[1],{title:'정례 회의',series:'정례 회의',at:'2026-11-04 14:00+09',round:1,area:PROJECT_A2});   // 사람이 고른 하위 프로젝트 → 맨 위 '가상 사업'
   await report(R[2],{title:'정례 회의',series:'정례 회의',at:'2026-11-11 14:00+09',round:2});                   // ⑴ 같은 회의 이름
   await report(R[3],{title:'정례 회의',series:'정례회의 ',at:'2026-11-18 14:00+09'});                            // ⑴ 띄어쓰기만 다름
   await report(R[4],{title:'단독 간담회',at:'2026-11-05 10:00+09',area:PROJECT_A3});
   await report(R[5],{title:'단독  간담회',at:'2026-11-20 10:00+09'});                                            // ⑵ 같은 제목
   await report(R[6],{title:'A노조 교섭 3차',at:'2026-11-06 10:00+09',area:PROJECT_A3});
   await report(R[7],{title:'A노조 교섭 4차',at:'2026-11-27 10:00+09'});                                          // ⑶ 제목 앞부분(첫 숫자 앞)
   await report(R[8],{title:'없음 회의',series:'없음 회의',at:'2026-11-02 10:00+09',none:true});
   await report(R[9],{title:'없음 회의',series:'없음 회의',at:'2026-11-09 10:00+09'});                            // 가장 최근 같은 이름이 '없음' → 비워 둠
   await report(R[11],{title:'지운 사업 회의',series:'지운 사업 회의',at:'2026-11-03 10:00+09',area:PROJECT_T});
   await report(R[12],{title:'지운 사업 회의',series:'지운 사업 회의',at:'2026-11-10 10:00+09'});                  // 근거 프로젝트가 휴지통 → 비워 둠
   await report(RB,{ws:WS_B,title:'가상 협의',series:'가상 협의',at:'2026-11-01 10:00+09',area:PROJECT_B,who:STRANGER}); // 다른 작업공간
   await report(R[13],{title:'가상 협의',series:'가상 협의',at:'2026-11-12 10:00+09'});                           // 다른 작업공간만 같은 이름 → 비워 둠
   await report(R[14],{title:'단독 간담회',series:'연쇄 모임',at:'2026-11-21 10:00+09'});                         // ⑵ → '둘째 사업'
   await report(R[15],{title:'zzz',series:'연쇄 모임',at:'2026-11-14 10:00+09'});                                 // 위가 채워진 뒤에야 ⑴로 채워짐
   await report(R[16],{title:'정례 회의',series:'정례 회의',at:'2026-11-30 10:00+09',kind:'oneline'});            // 한 줄 업데이트는 손대지 않음
   // ⑷ 이름으로: 하위 프로젝트 이름 → 그 맨 위, 연결 담당조직 이름(연결 사업 영역 하나) → 그 영역, 가장 긴 이름끼리 갈림·조직 연결이 둘 → 비움.
   await report(R[17],{title:'세부 과제 점검',at:'2026-11-08 10:00+09'});                                         // '세부 과제'(가상 사업 아래) → 가상 사업
   await report(R[18],{title:'둘째 사업 세부 과제 회의',at:'2026-11-08 11:00+09'});                              // 같은 길이 두 이름, 영역이 다름 → 비움
   await report(R[19],{title:'C 조직 간담회',at:'2026-11-08 12:00+09'});                                          // C 조직은 '둘째 사업' 보고에만 연결 → 둘째 사업
   await report(R[20],{title:'A 조직 협의',at:'2026-11-08 13:00+09'});                                            // A 조직은 두 사업 영역에 연결 → 비움
   await pool.query(`insert into public.app_record_links(workspace_id,organization_id,source_meeting_id,status) values
     ($1,$2,$3,'confirmed'),($1,$4,$3,'confirmed'),($1,$4,$5,'confirmed')`,[WS_A,ORG_C,R[4],ORG_A,R[1]]);
   for(const k of [2,3,5,7,9,12,13,14,15,16,17,18,19,20])assert.equal(await areaOf(R[k]),null,'r'+k);
   const n2=await noteOf(R[2]);
   assert.deepEqual([n2.title,n2.folder,n2.parent],['정례 회의','사업 보고','정례 회의']);
   assert.equal((await noteOf(R[1])).title,'정례 회의'); // 같은 회의 이름 회차가 모두 같은 제목(증상 ②)
  });

  let before,check;
  await t.test('pair files pass the workflow parser (expanded flow); precheck all 예; no anon/PUBLIC grants; summary three lines',async()=>{
   before=(await pool.query(F.snapshot)).rows;check=(await pool.query(F.precheck)).rows;
   for(const sql of [F.precheck,F.postcheck,F.snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   const plan=prepareMigration({mode:'apply',version:MIG.version,runId:'1',root});
   assert.equal(plan.rules,'expanded');
   assert.equal(prepareMigration({mode:'dry-run',version:MIG.version,runId:'1',root}).rules,'expanded');
   assert.deepEqual(F.summary.trim().split('\n').map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=F.migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public|service_role)\b|rtw_|disable row level|(create|alter|drop) policy|set_config|execute format/i);
   assert.deepEqual([...code.matchAll(/\bgrant (?:execute|select|insert|update|delete|all)\b[^;]+;/gi)].map(m=>m[0]),['grant execute on function public.app_record_note_save(uuid, jsonb, timestamptz, jsonb) to authenticated;']);
   yes(check);
   assert.equal(v(check)['empty reports'],'15'); // 빈 보고 열셋 + 합성 기본 보고 둘(이름 없음)
   assert.equal(v(check)['series reports without round'],'10'); // 다른 작업공간 보고 하나 포함(개수만)
  });

  await t.test('dry-run leaves no trace; apply fills by the three rules, moves the notes and titles round notes by date and round',async()=>{
   await pool.query(F.migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   assert.equal(await areaOf(R[2]),null);
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
   const want={2:PROJECT_A,3:PROJECT_A,5:PROJECT_A3,7:PROJECT_A3,14:PROJECT_A3,15:PROJECT_A3,17:PROJECT_A,19:PROJECT_A3};
   for(const [k,a] of Object.entries(want))assert.equal(await areaOf(R[k]),a,'r'+k);
   for(const k of [9,12,13,16,18,20])assert.equal(await areaOf(R[k]),null,'r'+k);
   // 차수: 정례 회의(앞 '0차'는 1차보다 앞이라 정할 수 없음 → 비움, 뒤는 마지막 + 1), 차수가 모두 빈 묶음은 날짜순 1차부터, 보고 하나뿐인 묶음은 그대로.
   const rounds={10:null,1:1,2:2,3:3,8:1,9:2,11:1,12:2,15:1,14:2,13:null,16:null};
   for(const [k,r] of Object.entries(rounds))assert.equal(await roundOf(R[k]),r,'round r'+k);
   assert.equal((await pool.query("select count(*)::int n from public.app_report_round_fills where how='backfill'")).rows[0].n,7);
   assert.equal(await areaOf(R[1]),PROJECT_A2); // 사람이 고른 값 그대로
   assert.equal((await pool.query('select business_area_none x from public.app_meetings where id=$1',[R[8]])).rows[0].x,true);
   const notes=(await pool.query("select count(*)::int n from public.app_notes where record_kind='report'")).rows[0].n;
   const run=(await pool.query('select workspace_id,filled,left_empty,round_filled,round_left,notes_synced,pending_left from public.app_report_area_fill_runs')).rows;
   assert.deepEqual(run,[{workspace_id:null,filled:8,left_empty:7,round_filled:7,round_left:1,notes_synced:notes,pending_left:0}]);
   assert.equal((await pool.query("select count(*)::int n from public.app_report_area_fills where how='backfill'")).rows[0].n,8);
   // 노트: 사업 영역 폴더·묶음 노트 아래로, 제목은 'YYMMDD_제N차_회의 이름'(차수 없으면 'YYMMDD_이름', 혼자인 노트는 보고 제목).
   const n2=await noteOf(R[2]);
   assert.deepEqual([n2.title,n2.folder,n2.parent],['261111_제2차_정례 회의','가상 사업','정례 회의']);
   assert.deepEqual([(await noteOf(R[1])).title,(await noteOf(R[1])).parent],['261104_제1차_정례 회의','정례 회의']);
   assert.deepEqual([(await noteOf(R[3])).title,(await noteOf(R[3])).folder,(await noteOf(R[3])).parent],['261118_제3차_정례회의','가상 사업','정례회의']);
   assert.deepEqual([(await noteOf(R[10])).title,(await noteOf(R[10])).folder],['261001_정례 회의','사업 보고']); // 차수 없으면 날짜_이름
   assert.deepEqual([(await noteOf(R[5])).title,(await noteOf(R[5])).folder,(await noteOf(R[5])).parent],['261120_단독  간담회','둘째 사업',null]); // 혼자인 노트
   assert.deepEqual([(await noteOf(R[14])).title,(await noteOf(R[14])).parent],['261121_제2차_연쇄 모임','연쇄 모임']); // 이름 = 회의 이름
   assert.deepEqual([(await noteOf(R[9])).title,(await noteOf(R[9])).folder],['261109_제2차_없음 회의','사업 보고']);
   assert.deepEqual([(await noteOf(R[19])).title,(await noteOf(R[19])).folder],['261108_C 조직 간담회','둘째 사업']);
   // 묶음 노트 제목은 회의 이름 그대로, 날짜가 있는 보고 노트는 모두 새 모양.
   assert.equal((await pool.query("select count(*)::int n from public.app_notes where record_kind='report_series' and title !~ '^[0-9]{6}_'")).rows[0].n,
     (await pool.query("select count(*)::int n from public.app_notes where record_kind='report_series'")).rows[0].n);
   assert.equal((await pool.query(`select count(*)::int n from public.app_notes n join public.app_meetings m on m.id=n.record_ref
     where n.record_kind='report' and m.meeting_at is not null and n.title !~ '^[0-9]{6}_(제[0-9]+차_)?.'`)).rows[0].n,0);
   // 찾기: 회의 이름이 raw_text 첫 줄(제목이 다르면 둘째 줄에 제목) — 화면·서버 찾기(제목 + raw_text)로 회의 이름이 찾힌다.
   assert.match(n2.raw_text,/^정례 회의(\n|$)/);
   assert.match((await noteOf(R[14])).raw_text,/^연쇄 모임\n단독 간담회(\n|$)/);
   assert.equal((await noteOf(R[5])).raw_text,'');
   const found=(await q("select count(*)::int n from public.app_notes where record_kind='report' and (coalesce(title,'')||' '||raw_text) ilike '%정례 회의%'")).rows[0].n;
   assert.equal(found,4); // 0차·1차·2차·한 줄 업데이트(회의 이름 '정례회의'인 보고는 다른 글자라 안 걸림)
   // 다른 작업공간 보고·노트는 그대로.
   assert.equal(await areaOf(RB),PROJECT_B);
   assert.equal((await as('authenticated',STRANGER,c=>c.query("select count(*)::int n from public.app_notes where workspace_id=$1",[WS_A]))).rows[0].n,0);
   // 새 표·함수는 API 역할로 닿지 않는다.
   await assert.rejects(q('select * from public.app_report_area_fills'),/permission denied/);
   await assert.rejects(q('select * from public.app_report_area_fill_runs'),/permission denied/);
   await assert.rejects(q("select private.app_report_area_guess($1,null,'정례 회의',null)",[WS_A]),/permission denied/);
  });

  await t.test('backfill is idempotent: a second run (whole or one workspace) fills nothing and leaves every report and note the same',async()=>{
   const snap=async()=>(await pool.query('select n.id,n.title,n.raw_text,n.doc,n.metadata,n.parent_note_id,n.record_props,m.business_area_id,m.round_no from public.app_notes n left join public.app_meetings m on m.id=n.record_ref where n.record_kind is not null order by n.id')).rows;
   const a=await snap();
   await pool.query('insert into public.app_report_area_fill_runs(workspace_id) values (null),($1)',[WS_A]);
   assert.deepEqual(await snap(),a);
   const runs=(await pool.query('select workspace_id,filled,left_empty,round_filled,round_left from public.app_report_area_fill_runs order by id')).rows;
   assert.deepEqual(runs.slice(1),[{workspace_id:null,filled:0,left_empty:7,round_filled:0,round_left:1},{workspace_id:WS_A,filled:0,left_empty:6,round_filled:0,round_left:1}]);
  });

  await t.test('every save path fills on the server: a new empty report gets the area; a chosen area, "no area" and other workspaces stay',async()=>{
   const N=k=>id(700+k);
   assert.equal(await report(N(1),{title:'정례 회의',series:'정례 회의',at:'2026-12-02 14:00+09',round:3}),PROJECT_A);
   assert.equal((await noteOf(N(1))).title,'261202_제3차_정례 회의');
   assert.equal((await noteOf(N(1))).folder,'가상 사업');
   assert.equal((await pool.query('select how,area_id from public.app_report_area_fills where meeting_id=$1',[N(1)])).rows[0].how,'save');
   assert.equal(await report(N(2),{title:'정례 회의',series:'정례 회의',at:'2026-12-09 14:00+09',none:true}),null);         // '없음'을 고름
   assert.equal(await report(N(3),{title:'정례 회의',series:'정례 회의',at:'2026-12-10 14:00+09',area:PROJECT_A3}),PROJECT_A3); // 사람이 고름
   assert.equal(await report(N(4),{title:'zzz 새 이름',at:'2026-12-10 15:00+09'}),null);                                      // 근거 없음
   // 같은 이름의 가장 최근 보고가 이제 '둘째 사업'(N3) → 다음 새 보고는 그 값(가장 최근이 이김).
   assert.equal(await report(N(5),{title:'정례 회의',series:'정례 회의',at:'2026-12-11 14:00+09'}),PROJECT_A3);
   // 차수: 차수 있는 묶음의 새 보고는 마지막 + 1(N2 → 4, N3 → 5, N5 → 6), 사람이 넣은 차수(N1 3)는 그대로, 더 이른 날짜로 끼어드는 보고는 비워 둠.
   assert.deepEqual([await roundOf(N(1)),await roundOf(N(2)),await roundOf(N(3)),await roundOf(N(5))],[3,4,5,6]);
   assert.equal((await pool.query('select how,round_no from public.app_report_round_fills where meeting_id=$1',[N(5)])).rows[0].how,'save');
   assert.equal((await noteOf(N(5))).title,'261211_제6차_정례 회의');
   await report(N(7),{title:'정례 회의',series:'정례 회의',at:'2026-11-25 14:00+09'});
   assert.equal(await roundOf(N(7)),null);
   assert.equal((await noteOf(N(7))).title,'261125_정례 회의');
   // 다른 작업공간의 같은 이름 묶음 차수는 쓰지 않는다.
   await report(N(8),{ws:WS_B,title:'정례 회의',series:'정례 회의',at:'2026-12-20 14:00+09',who:STRANGER});
   assert.equal(await roundOf(N(8)),null);
   // 다른 작업공간 사람이 같은 이름으로 저장해도 이 작업공간 보고를 근거로 쓰지 않는다.
   assert.equal(await report(N(6),{ws:WS_B,title:'정례 회의',series:'정례 회의',at:'2026-12-02 14:00+09',who:STRANGER}),null);
   // 이름을 고친 빈 보고는 새 이름으로 채워진다. 사람이 꼬리표를 빼면(이름은 그대로) 다시 채우지 않는다.
   await q("update public.app_meetings set title='단독 간담회' where id=$1",[N(4)]);
   assert.equal(await areaOf(N(4)),PROJECT_A3);
   await q('update public.app_meetings set business_area_id=null where id=$1',[N(4)]);
   assert.equal(await areaOf(N(4)),null);
   await q("update public.app_meetings set next_plan='다음 할 일' where id=$1",[N(4)]);
   assert.equal(await areaOf(N(4)),null);
   // 사람이 고른 값이 있는 보고의 이름을 고쳐도 그대로.
   await q("update public.app_meetings set title='단독 간담회', series_name=null where id=$1",[N(3)]);
   assert.equal(await areaOf(N(3)),PROJECT_A3);
  });

  await t.test('note save keeps the series name line in raw_text; props edits re-title the round note',async()=>{
   const n=await noteOf(R[2]);
   const content=[...n.doc.doc.content,{type:'paragraph',content:[{type:'text',text:'내 메모'}]}];
   const r=await as('authenticated',OWNER,c=>c.query('select public.app_record_note_save($1,$2,$3,$4) r',[n.id,{v:'ed1',doc:{type:'doc',content}},n.updated_at,{round:5}])).then(x=>x.rows[0].r);
   assert.equal(r.ok,true);
   const m=await noteOf(R[2]);
   assert.equal(m.title,'261111_제5차_정례 회의');
   assert.match(m.raw_text,/^정례 회의\n/);
   assert.match(m.raw_text,/내 메모$/);
  });

  await t.test('rollback (SQL Editor) empties only untouched auto fills, restores both functions and the old titles; apply again is the same',async()=>{
   await q('update public.app_meetings set business_area_id=$2 where id=$1',[R[7],PROJECT_A]); // 사람이 자동 값을 바꿈 → 되돌리기에서 그대로
   await pool.query(F.rollback);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   yes((await pool.query(F.postcheck)).rows);
   for(const k of [2,3,5,14,15,17,19])assert.equal(await areaOf(R[k]),null,'r'+k);
   // 자동 차수 그대로인 보고만 비우고, 사람이 넣은 차수(R1 1·R2 5·N1 3)는 그대로.
   for(const k of [3,8,9,11,12,14,15])assert.equal(await roundOf(R[k]),null,'round r'+k);
   assert.deepEqual([await roundOf(R[1]),await roundOf(R[2]),await roundOf(id(707)),await roundOf(id(701))],[1,5,null,3]);
   assert.equal(await areaOf(R[7]),PROJECT_A);
   assert.equal(await areaOf(R[1]),PROJECT_A2);
   const n2=await noteOf(R[2]);
   assert.deepEqual([n2.title,n2.folder],['정례 회의','사업 보고']);
   assert.equal((await noteOf(R[5])).title,'단독  간담회');
   assert.doesNotMatch(n2.raw_text,/^정례 회의\n/);
   assert.match(n2.raw_text,/내 메모/); // 사람 글은 그대로
   // 새 보고는 더 이상 채워지지 않는다.
   assert.equal(await report(id(800),{title:'정례 회의',series:'정례 회의',at:'2026-12-12 14:00+09'}),null);
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
   // 되돌리기가 자동 값(N1·N5)을 비웠으니 같은 이름의 가장 최근 정한 보고는 '없음'(N2) → 비워 둠.
   assert.equal(await areaOf(R[2]),null);
   assert.equal((await noteOf(R[2])).title,'261111_제5차_정례 회의');
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
