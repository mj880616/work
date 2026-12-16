// Fresh local PostgreSQL only. No Supabase, Google or production credentials. All data synthetic('가상 사업'·'가상지부'·'가상지회').
// NTK1(요청 #4081): 20261211070000_report_kind_group — 사업 보고 영역 폴더 안 종류 묶음의 자동 분류(DB).
//   ① 같은 회의 이름 2회 이상 = 정기 회의 ② 제목·회의 이름 낱말(사람마다 낱말 표) ③ 사람이 바꾼 분류 보조 신호 ④ 못 정하면 null(서버 AI 몫).
//   사람이 고른 값은 저장·소급·회의 이름 바뀜 어느 것도 덮지 않는다. 고치기 전(칸 없음)을 첫 시험이 재현한다.
// 운영 표 모양 합성은 report-series-one-note-db.test.mjs와 같다.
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
const MIG={version:'20261211070000',name:'report_kind_group'};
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


test('NTK1: reports get an automatic kind for the area folder groups; a kind a person chose is never overwritten',async t=>{
 let cluster,pool;
 const directory=await mkdtemp(join(tmpdir(),'report-kind-pg-')),sock=createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
 const password=randomBytes(24).toString('hex');
 cluster=new EmbeddedPostgres({databaseDir:directory,user:'postgres',password,port,persistent:false,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1']});
 await cluster.initialise();await cluster.start();
 try{
  pool=trackPool(new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false}));
  await pool.query(fixture);await pool.query(shape);await pool.query(shape5);
  for(const f of ['20261203120000_note_parent','20261209170000_note_subnote_depth3','20261210100000_record_notes_mirror','20261210110000_record_notes_writeback',
    '20261210200000_record_notes_linked','20261210210000_record_notes_backfill','20261210230000_report_area_round_titles','20261211020000_report_series_one_note'])
    await pool.query(await read('supabase/migrations/'+f+'.sql'));
  const files=async m=>({migration:await read('supabase/migrations/'+stemOf(m)+'.sql'),rollback:await read('docs/'+stemOf(m)+'.rollback.sql'),
    snapshot:await read('docs/'+stemOf(m)+'.snapshot.sql'),precheck:await read('docs/'+stemOf(m)+'.precheck.sql'),postcheck:await read('docs/'+stemOf(m)+'.postcheck.sql'),
    summary:await read('docs/'+stemOf(m)+'.summary.md')});
  const F=await files(MIG);
  const v=rows=>Object.fromEntries(rows.map(r=>[r.item,r.value]));
  const yes=rows=>{for(const [k,x] of Object.entries(v(rows)).filter(([,x])=>x==='예'||x==='아니오'))assert.equal(x,'예',k);};
  const history=async()=>(await pool.query('select count(*)::int n from supabase_migrations.schema_migrations where version=$1 and name=$2',[MIG.version,MIG.name])).rows[0].n;
  async function as(role,sub,fn){const c=await pool.connect();try{await c.query('begin');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[sub||'']);await c.query('set local role '+role);const r=await fn(c);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}}
  const q=(sql,args=[],who=OWNER)=>as('authenticated',who,c=>c.query(sql,args));
  const report=(id_,{ws=WS_A,title,series=null,at='2026-11-03 10:00+09',kind=null,who=OWNER})=>
    q(`insert into public.app_meetings(id,workspace_id,title,series_name,meeting_at,activity_kind) values ($1,$2,$3,$4,$5,coalesce($6,'meeting'))`,[id_,ws,title,series,at,kind],who);
  const kindOf=async m=>{const r=(await pool.query('select report_group g,report_group_by b,report_group_also a,report_group_why w from public.app_meetings where id=$1',[m])).rows[0];
    return [r.g,r.b,r.a,r.w];};
  const R={};for(let i=1;i<=20;i++)R[i]=id(700+i);

  await t.test('before the fix: reports have no kind column to group by',async()=>{
   await report(R[1],{title:'가상지부 운영위원회',series:'가상지부 운영위원회',at:'2026-11-03 10:00+09'});
   await report(R[2],{title:'가상지부 운영위원회',series:'가상지부 운영위원회',at:'2026-11-10 10:00+09'});
   await report(R[3],{title:'가상 결의대회 및 지회 간담회',at:'2026-11-04 10:00+09'});
   await report(R[4],{title:'가상부처 장관 면담',at:'2026-11-05 10:00+09'});
   await report(R[5],{title:'가상 위원회 의견 정리 모임',at:'2026-11-06 10:00+09'});
   await report(R[6],{title:'가상 모임',kind:'struggle',at:'2026-11-07 10:00+09'});
   await report(R[7],{title:'가상 모임 둘',at:'2026-11-07 11:00+09'});
   await report(R[8],{title:'가상지부 운영위원회',series:'가상지부 운영위원회',at:'2026-11-01 10:00+09'});
   await q('update public.app_meetings set deleted_at=now() where id=$1',[R[8]]);
   await assert.rejects(pool.query('select report_group from public.app_meetings'),/column "report_group" does not exist/);
  });

  let before,check;
  await t.test('pair files pass the workflow parser (expanded flow); precheck all 예; no grants or policy changes; summary three lines',async()=>{
   before=(await pool.query(F.snapshot)).rows;check=(await pool.query(F.precheck)).rows;
   for(const sql of [F.precheck,F.postcheck,F.snapshot])assert.equal(checkSQL(sql).baselineNull,false);
   assert.equal(prepareMigration({mode:'apply',version:MIG.version,runId:'1',root}).rules,'expanded');
   assert.equal(prepareMigration({mode:'dry-run',version:MIG.version,runId:'1',root}).rules,'expanded');
   assert.deepEqual(F.summary.trim().split('\n').map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
   const code=F.migration.replace(/--.*$/gm,'');
   assert.doesNotMatch(code,/\bto (anon|public|service_role)\b|rtw_|disable row level|(create|alter|drop) policy|set_config|execute format|\bgrant\b/i);
   yes(check);
   assert.equal(v(check)['live reports'],'9');   // 합성 기본 자료의 보고 2건 포함
   assert.equal(v(check)['live reports with a series name used twice or more'],'2');
  });

  await t.test('dry-run leaves no trace; apply backfills every live report by the rules and prints counts only',async()=>{
   await pool.query(F.migration.replace(/commit;\s*$/,'rollback;'));
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   const notices=[];const c=await pool.connect();c.on('notice',n=>notices.push(n.message));
   try{await c.query(F.migration);}finally{c.release();}
   assert.equal(await history(),1);
   assert.deepEqual(notices.filter(n=>n.startsWith('REPORT_KIND_GROUP')),['REPORT_KIND_GROUP_BACKFILL action=2 negotiation=1 pending=4 regular=2']);
   const post=(await pool.query(F.postcheck)).rows;yes(post);
   assert.equal(v(post)['live reports by kind'],'action=2 negotiation=1 pending=4 regular=2');
   assert.deepEqual(await kindOf(R[1]),['regular','series',['branch'],null]);           // 낱말 '지부' → 태그
   assert.deepEqual(await kindOf(R[2]),['regular','series',['branch'],null]);
   assert.deepEqual(await kindOf(R[3]),['action','word',['branch'],null]);              // 결의대회(투쟁·행동)가 위 줄, 간담회·지회는 태그
   assert.deepEqual(await kindOf(R[4]),['negotiation','word',null,null]);               // 장관·면담
   assert.deepEqual(await kindOf(R[5]),[null,null,null,null]);                          // 서버 AI 몫
   assert.deepEqual(await kindOf(R[6]),['action','word',null,null]);                    // 사람이 바꾼 분류(투쟁) 보조 신호
   assert.deepEqual(await kindOf(R[7]),[null,null,null,null]);
   assert.deepEqual(await kindOf(R[8]),[null,null,null,null]);                          // 휴지통은 소급 안 함
   await assert.rejects(q("select private.app_report_group_decide($1,null,'집회',null,null)",[WS_A]),/permission denied/);
  });

  await t.test('saving fills the kind; a second round makes both rounds regular; trash or rename takes it back',async()=>{
   await report(R[9],{title:'가상지회 정기총회',series:'가상지회 정기총회',at:'2026-11-20 10:00+09'});
   assert.deepEqual(await kindOf(R[9]),['branch','word',null,null]);
   await report(R[10],{title:'가상지회 정기총회',series:' 가상지회 정기총회 ',at:'2026-12-01 10:00+09'});  // 같은 이름(앞뒤 빈칸 무시)
   assert.deepEqual(await kindOf(R[10]),['regular','series',['branch'],null]);
   assert.deepEqual(await kindOf(R[9]),['regular','series',['branch'],null]);           // 첫 회차도 함께
   await q('update public.app_meetings set deleted_at=now() where id=$1',[R[10]]);
   assert.deepEqual(await kindOf(R[9]),['branch','word',null,null]);                    // 한 회만 남으면 정기 회의 아님
   await q('update public.app_meetings set deleted_at=null where id=$1',[R[10]]);
   assert.deepEqual(await kindOf(R[9]),['regular','series',['branch'],null]);
   await q("update public.app_meetings set series_name='가상지회 임시총회', title='가상지회 임시총회' where id=$1",[R[10]]);
   assert.deepEqual(await kindOf(R[9]),['branch','word',null,null]);
   assert.deepEqual(await kindOf(R[10]),['branch','word',null,null]);
   await q("update public.app_meetings set title='가상 법안 토론회' where id=$1",[R[7]]);
   assert.deepEqual(await kindOf(R[7]),['policy','word',null,null]);
  });

  await t.test('a kind a person chose stays through saves, rounds and rename; "back to automatic" recomputes',async()=>{
   await q("update public.app_meetings set report_group='policy',report_group_by='user' where id=$1",[R[1]]);
   assert.deepEqual(await kindOf(R[1]),['policy','user',['branch'],null]);
   await q("update public.app_meetings set title='가상지부 운영위원회 집회' where id=$1",[R[1]]);
   await report(R[11],{title:'가상지부 운영위원회',series:'가상지부 운영위원회',at:'2026-12-02 10:00+09'});
   await q('update public.app_meetings set deleted_at=now() where id=$1',[R[2]]);
   assert.deepEqual(await kindOf(R[1]),['policy','user',['branch'],null]);
   await q("update public.app_meetings set report_group='branch',report_group_by='user' where id=$1",[R[1]]);
   assert.deepEqual(await kindOf(R[1]),['branch','user',null,null]);                    // 고른 종류는 태그에서 빠짐
   await q("update public.app_meetings set report_group=null,report_group_by=null where id=$1",[R[1]]);
   assert.deepEqual(await kindOf(R[1]),['regular','series',['action','branch'],null]);  // 자동으로 되돌리기
   await assert.rejects(q("update public.app_meetings set report_group='nope',report_group_by='user' where id=$1",[R[1]]),/app_meetings_report_group_check/);
   await assert.rejects(q("update public.app_meetings set report_group=null,report_group_by='user' where id=$1",[R[1]]),/app_meetings_report_group_check/);
  });

  await t.test('the server AI fills only what the rules left; a value it wrote stays until the title changes',async()=>{
   // ai-assist가 사용자 로그인(owner RLS)으로 쓰는 모양: 아직 못 정한 것만.
   const r=await q("update public.app_meetings set report_group='policy',report_group_by='ai',report_group_why='법안 의견을 모으는 자리',report_group_also=array['branch'] where id=$1 and report_group_by is null",[R[5]]);
   assert.equal(r.rowCount,1);
   assert.deepEqual(await kindOf(R[5]),['policy','ai',['branch'],'법안 의견을 모으는 자리']);
   await q("update public.app_meetings set activity_kind='meeting' where id=$1",[R[5]]);
   assert.deepEqual(await kindOf(R[5]),['policy','ai',['branch'],'법안 의견을 모으는 자리']);
   await q("update public.app_meetings set title='가상 위원회 의견 정리 모임 2' where id=$1",[R[5]]);
   assert.deepEqual(await kindOf(R[5]),[null,null,null,null]);                          // 제목이 바뀌면 다시 AI 몫
   await assert.rejects(q("update public.app_meetings set report_group='policy',report_group_by='ai',report_group_why=$2 where id=$1",[R[5],'가'.repeat(81)]),/app_meetings_report_group_check/);
  });

  await t.test('each person can change the word table on their own profile; other workspaces never mix',async()=>{
   await pool.query(`update public.app_profiles set report_group_words='{"policy":["의견 정리"],"action":[]}' where user_id=$1`,[OWNER]);
   await q("update public.app_meetings set title='가상 위원회 의견 정리 모임' where id=$1",[R[5]]);
   assert.deepEqual(await kindOf(R[5]),['policy','word',null,null]);
   await q("update public.app_meetings set title='가상 결의대회' where id=$1",[R[3]]);
   assert.deepEqual(await kindOf(R[3]),[null,null,null,null]);                          // 투쟁·행동 낱말을 비웠다
   for(const bad of ['{"other":["가"]}','{"policy":"가"}','{"policy":[""]}','{"policy":[1]}',JSON.stringify({policy:['가'.repeat(21)]}),
     JSON.stringify({policy:Array.from({length:31},(_,i)=>'낱말'+i)}),'{"policy":["<b>"]}','[]'])
     await assert.rejects(pool.query('update public.app_profiles set report_group_words=$2 where user_id=$1',[OWNER,bad]),/app_profiles_report_group_words_check/,bad);
   // 다른 작업공간: 같은 회의 이름이 있어도 정기 회의로 세지 않고, 그 사람 낱말 표는 기본 표.
   await report(R[12],{ws:WS_B,title:'가상지부 운영위원회 결의대회',series:'가상지부 운영위원회',who:STRANGER});
   assert.deepEqual(await kindOf(R[12]),['action','word',['branch'],null]);
   assert.equal((await as('authenticated',STRANGER,c=>c.query('select count(*)::int n from public.app_meetings where workspace_id=$1',[WS_A]))).rows[0].n,0);
  });

  await t.test('rollback (SQL Editor) removes the columns, functions and triggers; apply again backfills again',async()=>{
   await pool.query(F.rollback);
   assert.equal(await history(),0);assert.deepEqual((await pool.query(F.snapshot)).rows,before);
   yes((await pool.query(F.postcheck)).rows);
   await assert.rejects(pool.query('select report_group from public.app_meetings'),/does not exist/);
   await pool.query(F.migration);assert.equal(await history(),1);
   yes((await pool.query(F.postcheck)).rows);
   assert.deepEqual(await kindOf(R[1]),['regular','series',['action','branch'],null]);
  });
 }finally{
  if(pool)await closePool(pool);
  await cluster.stop();
 }
});
