// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('A 조직'·'가상 폴더').
// ORN1: 20261212150000_org_list_numbers — 조직 관리 순서대로 조직 폴더(자료실 폴더 중 담당조직 짝)·조직 노트 이름 앞 '01. ' 번호,
//   순서를 바꾸거나 조직을 더하거나 지우거나 이름을 바꾸면 따라간다. 사람이 고친 폴더 이름은 번호만 맞춘다. 짝 없는 폴더는 그대로·맨 뒤.
//   다른 작업공간은 건드리지 않는다. 첫 시험은 고치기 전(함수 없음·번호 없음)을 본다.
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
const MIG={version:'20261212150000',name:'org_list_numbers'};
const stemOf=m=>m.version+'_'+m.name;
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url).pathname;
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];
pg.types.setTypeParser(1184,x=>x);
const id=n=>`2f000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ORG_C=id(500),PROJECT_A3=id(510),PROJECT_T=id(511);
const ORG_D=id(520),ORG_E=id(521);
const PARENT=id(600),F_A=id(601),F_C=id(602),F_X=id(603),F_B=id(604),F_TOP=id(605);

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

// ORN1에서 더 쓰는 모양: 조직 '쓰는 중' 칸, 자료실 폴더 표(운영 모양 중 이 migration이 읽는 칸), 앞 단계 기록.
const shapeOrn=`
  alter table public.app_suborganizations add column active boolean not null default true;
  revoke all on public.app_suborganizations from anon;
  insert into supabase_migrations.schema_migrations(version,name) values ('20261028170000','note_folders'),('20261124160000','library_org_folder');
  create table public.app_library_folders(id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
    project_id uuid,parent_id uuid references public.app_library_folders(id) on delete cascade,name text not null,sort_order integer not null default 0,
    created_at timestamptz not null default now(),deleted_at timestamptz,drive_folder_id text,
    organization_id uuid references public.app_suborganizations(id) on delete set null,
    constraint app_library_folders_name_check check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'));
  create unique index app_library_folders_org_idx on public.app_library_folders (workspace_id, organization_id) where organization_id is not null;
  alter table public.app_library_folders enable row level security;
  revoke all on public.app_library_folders from public,anon,authenticated,service_role;
  grant select,delete on public.app_library_folders to authenticated;
  grant insert (workspace_id,project_id,parent_id,name,sort_order) on public.app_library_folders to authenticated;
  grant update (parent_id,name,sort_order) on public.app_library_folders to authenticated;
  create policy library_folders_owner_all on public.app_library_folders for all to authenticated
    using (private.app_is_workspace_owner(workspace_id)) with check (private.app_is_workspace_owner(workspace_id));
  create policy library_folders_trash_hidden on public.app_library_folders as restrictive for all to authenticated using (deleted_at is null) with check (deleted_at is null);`;

test('ORN1: organization folders and org notes carry the org-management order number and follow every change',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'org-numbers-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);await pool.query(shape5);await pool.query(shapeOrn);
  for(const f of ['20261203120000_note_parent','20261209170000_note_subnote_depth3','20261210100000_record_notes_mirror','20261210110000_record_notes_writeback',
    '20261210200000_record_notes_linked','20261210210000_record_notes_backfill','20261210230000_report_area_round_titles','20261211020000_report_series_one_note',
    '20261211030000_record_notes_top_blank','20261211000000_note_folder_note_sort'])await pool.query(await read('supabase/migrations/'+f+'.sql'));
  const F={migration:await read('supabase/migrations/'+stemOf(MIG)+'.sql'),rollback:await read('docs/'+stemOf(MIG)+'.rollback.sql'),
    snapshot:await read('docs/'+stemOf(MIG)+'.snapshot.sql'),precheck:await read('docs/'+stemOf(MIG)+'.precheck.sql'),postcheck:await read('docs/'+stemOf(MIG)+'.postcheck.sql'),
    summary:await read('docs/'+stemOf(MIG)+'.summary.md')};
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[MIG.version,MIG.name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const q=(sql,args=[],who=OWNER)=>as('authenticated',who,c=>c.query(sql,args));
  const apply=(orgs,{ws=WS_A,who=OWNER,renamed=null}={})=>q('select public.app_org_numbers_apply($1,$2::uuid[],$3) r',[ws,orgs,renamed],who).then(x=>x.rows[0].r);
  const orgRecord=(id_,org,text,at)=>q('insert into public.app_suborganization_updates(id,organization_id,raw_text,occurred_at) values ($1,$2,$3,$4)',[id_,org,text,at]);
  const folders=async(ws=WS_A)=>(await pool.query('select id,name,sort_order from public.app_library_folders where workspace_id=$1 and deleted_at is null and parent_id is not distinct from $2 order by sort_order,id',[ws,ws===WS_A?PARENT:null])).rows.map(r=>r.name);
  const folderName=async f=>(await pool.query('select name from public.app_library_folders where id=$1',[f])).rows[0].name;
  const title=async org=>(await pool.query("select title from public.app_notes where record_kind='org' and record_ref=$1",[org])).rows[0]?.title;
  const order=async org=>(await pool.query("select metadata->'order' o from public.app_notes where record_kind='org' and record_ref=$1",[org])).rows[0]?.o;
  const no=async org=>(await pool.query('select list_no from public.app_suborganizations where id=$1',[org])).rows[0].list_no;
  const rootSort=async()=>(await pool.query("select note_sort from public.app_note_folders where workspace_id=$1 and record_role='org_root'",[WS_A])).rows[0]?.note_sort;

  // 합성 자료: A 작업공간 조직 A·C·D, 조직 기록(A·C → 조직 노트), 자료실 '04. 조직' 아래 짝 폴더 A·C(사람이 고친 이름)·짝 없는 X. B 작업공간 조직 B와 짝 폴더.
  await pool.query(`insert into public.app_suborganizations(id,workspace_id,name) values ('${ORG_D}','${WS_A}','D 조직');
    insert into public.app_library_folders(id,workspace_id,parent_id,name,sort_order) values
      ('${PARENT}','${WS_A}',null,'04. 조직',4),
      ('${F_X}','${WS_A}','${PARENT}','X 기타',1),
      ('${F_A}','${WS_A}','${PARENT}','A 조직',2),
      ('${F_C}','${WS_A}','${PARENT}','C 조직 자료',3);
    update public.app_library_folders set organization_id='${ORG_A}' where id='${F_A}';
    update public.app_library_folders set organization_id='${ORG_C}' where id='${F_C}';
    insert into public.app_library_folders(id,workspace_id,parent_id,name,sort_order,organization_id) values ('${F_B}','${WS_B}',null,'B 조직',1,'${ORG_B}');`);
  await orgRecord(id(801),ORG_A,'A 기록','2026-11-02 10:00+09');
  await orgRecord(id(802),ORG_C,'C 기록','2026-11-03 10:00+09');
  await as('authenticated',STRANGER,c=>c.query('insert into public.app_suborganization_updates(id,organization_id,raw_text,occurred_at) values ($1,$2,$3,$4)',[id(803),ORG_B,'B 기록','2026-11-04 10:00+09']));

  await t.test('before the fix: no number function, no numbers on folders or org notes',async()=>{
   await assert.rejects(apply([ORG_C,ORG_A,ORG_D]),/app_org_numbers_apply.*does not exist|function .* does not exist/);
   assert.deepEqual(await folders(),['X 기타','A 조직','C 조직 자료']);
   assert.equal(await title(ORG_A),'A 조직');assert.equal(await title(ORG_C),'C 조직');
  });

  let before,check;
  await t.test('pair files pass the workflow parser (expanded flow); precheck all 예; no anon/PUBLIC grants; summary three lines',async()=>{
   before=(await pool.query(F.snapshot)).rows;check=(await pool.query(F.precheck)).rows;
   for(const sql of [F.precheck,F.postcheck,F.snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   assert.equal(prepareMigration({mode:'apply',version:MIG.version,runId:'1',root}).rules,'expanded');
   assert.equal(prepareMigration({mode:'dry-run',version:MIG.version,runId:'1',root}).rules,'expanded');
   assert.deepEqual(F.summary.trim().split('\n').map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=F.migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public|service_role)\b|rtw_|disable row level|(create|alter|drop) policy|set_config|execute format/i);
   assert.deepEqual(code.match(/^grant .*$/gim),['grant execute on function public.app_org_numbers_apply(uuid, uuid[], jsonb) to authenticated;'],'grant는 새 함수 실행권(authenticated) 하나');
   yes(check);
  });

  await t.test('dry-run leaves no trace; apply changes no name by itself',async()=>{
   await pool.query(F.migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
   const p=v((await pool.query(F.postcheck)).rows),c=v(check);
   for(const k of ['organizations rows','library folders paired with organizations','org notes','four tables grants policies triggers hash'])assert.equal(p[k],c[k],k);
   assert.deepEqual(await folders(),['X 기타','A 조직','C 조직 자료']);
   assert.equal(await title(ORG_A),'A 조직');
  });

  await t.test('numbers follow the given order; hand-edited folder name keeps its text; unpaired folder goes last unchanged; notes follow',async()=>{
   const r=await apply([ORG_C,ORG_A,ORG_D]);
   assert.deepEqual(r,{ok:true,numbered:3,orgs_changed:3,folders_renamed:2,folders_moved:3,notes_synced:2});
   assert.deepEqual(await folders(),['01. C 조직 자료','02. A 조직','X 기타']);
   assert.equal(await title(ORG_C),'01. C 조직');assert.equal(await title(ORG_A),'02. A 조직');
   assert.equal(await order(ORG_C),10);assert.equal(await order(ORG_A),20);
   assert.equal(await no(ORG_D),3);
   assert.equal(await rootSort(),'manual');
   // 같은 순서로 다시 부르면 아무것도 바꾸지 않는다.
   assert.deepEqual(await apply([ORG_C,ORG_A,ORG_D]),{ok:true,numbered:3,orgs_changed:0,folders_renamed:0,folders_moved:0,notes_synced:0});
   // 사람이 폴더 이름을 고쳐도(번호를 지움) 다음 맞추기에서 번호만 다시 붙는다.
   await q('update public.app_library_folders set name=$2 where id=$1',[F_A,'A 조직 모음']);
   assert.equal((await apply([ORG_C,ORG_A,ORG_D])).folders_renamed,1);
   assert.equal(await folderName(F_A),'02. A 조직 모음');
   // 사람이 고른 폴더 정렬은 덮지 않는다.
   await pool.query("update public.app_note_folders set note_sort='changed' where workspace_id=$1 and record_role='org_root'",[WS_A]);
   await apply([ORG_A,ORG_C,ORG_D]);assert.equal(await rootSort(),'changed');
  });

  await t.test('reordering moves numbers, folder order and note titles together',async()=>{
   assert.deepEqual(await folders(),['01. A 조직 모음','02. C 조직 자료','X 기타']);
   assert.equal(await title(ORG_A),'01. A 조직');assert.equal(await title(ORG_C),'02. C 조직');
   assert.equal(await order(ORG_A),10);assert.equal(await order(ORG_C),20);
  });

  await t.test('adding and removing organizations renumbers; a trashed organization folder loses its number',async()=>{
   await q('insert into public.app_suborganizations(id,workspace_id,name) values ($1,$2,$3)',[ORG_E,WS_A,'E 조직']);
   await apply([ORG_E,ORG_A,ORG_C,ORG_D]);
   assert.equal(await no(ORG_E),1);assert.deepEqual(await folders(),['02. A 조직 모음','03. C 조직 자료','X 기타']);
   assert.equal(await title(ORG_A),'02. A 조직');
   // 목록에 없는 내 조직은 이름순으로 뒤에 붙는다(번호가 비지 않음).
   await apply([ORG_A]);
   assert.deepEqual([await no(ORG_A),await no(ORG_C),await no(ORG_D),await no(ORG_E)],[1,2,3,4]);
   // C를 휴지통으로 → 나머지가 다시 매겨지고 C 폴더는 번호를 뗀다(맨 뒤, 짝 없는 폴더처럼).
   await q('update public.app_suborganizations set deleted_at=now() where id=$1',[ORG_C]);
   await apply([ORG_E,ORG_A,ORG_D]);
   assert.equal(await no(ORG_C),null);assert.deepEqual([await no(ORG_E),await no(ORG_A),await no(ORG_D)],[1,2,3]);
   assert.deepEqual(await folders(),['02. A 조직 모음','C 조직 자료','X 기타']);
   assert.equal(await title(ORG_A),'02. A 조직');
  });

  await t.test('renaming an organization: the note follows by itself, the folder follows only when its name was the old organization name',async()=>{
   await q('update public.app_library_folders set name=$2 where id=$1',[F_A,'02. A 조직']);
   await q('update public.app_suborganizations set name=$2 where id=$1',[ORG_A,'A 새이름']);
   assert.equal(await title(ORG_A),'02. A 새이름','노트 제목은 기존 이름 거울이 번호와 함께 맞춘다');
   await apply([ORG_E,ORG_A,ORG_D],{renamed:{[ORG_A]:'A 조직'}});
   assert.equal(await folderName(F_A),'02. A 새이름');
   // 사람이 고친 폴더 이름(옛 조직 이름과 다름)은 번호만 맞추고 그대로.
   await q('update public.app_library_folders set name=$2 where id=$1',[F_A,'내 A 폴더']);
   await q('update public.app_suborganizations set name=$2 where id=$1',[ORG_A,'A 셋째']);
   await apply([ORG_E,ORG_A,ORG_D],{renamed:{[ORG_A]:'A 새이름'}});
   assert.equal(await folderName(F_A),'02. 내 A 폴더');
  });

  await t.test('other workspaces are never touched; only the owner may call; bad arguments are refused',async()=>{
   await assert.rejects(apply([ORG_A],{who:STRANGER}),/ORG_NUMBERS_FORBIDDEN/);
   await assert.rejects(apply([ORG_B],{ws:WS_B,who:OWNER}),/ORG_NUMBERS_FORBIDDEN/);
   // 남의 조직 id를 섞어 보내도 무시된다.
   await apply([ORG_B,ORG_E,ORG_A,ORG_D]);
   assert.equal(await no(ORG_B),null);
   assert.equal(await folderName(F_B),'B 조직');assert.equal(await title(ORG_B),'B 조직');
   await assert.rejects(apply(null),/ORG_NUMBERS_ARGS/);
   await assert.rejects(q('select public.app_org_numbers_apply($1,$2::uuid[],$3)',[WS_A,[ORG_A],'[]']),/ORG_NUMBERS_ARGS/);
   await assert.rejects(as('anon','',c=>c.query('select public.app_org_numbers_apply($1,$2::uuid[],null)',[WS_A,[ORG_A]])),/permission denied/);
   await assert.rejects(q("select private.app_org_number_strip('01. x')"),/permission denied/);
   // 사람이 번호 칸을 직접 바꿔도 다음 맞추기에서 순서대로 돌아온다.
   await q('update public.app_suborganizations set list_no=9 where id=$1',[ORG_A]);
   await apply([ORG_E,ORG_A,ORG_D]);assert.equal(await no(ORG_A),2);
  });

  await t.test('rollback (SQL Editor) restores the old function and plain note titles; folder names stay',async()=>{
   await pool.query(F.rollback);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   assert.equal(await title(ORG_A),'A 셋째');
   assert.equal(await folderName(F_A),'02. 내 A 폴더');
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
