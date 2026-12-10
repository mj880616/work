begin;
-- NTR4 ②(요청: 다른 조직은 새로 썼는데 노트가 안 만들어짐). 설계 docs/design/note-records-stage2.md 6절 '4단계 소급(④)'.
-- 원인: DB-1(20261210100000) 거울은 적용 뒤 새로 쓰거나 고친 조직 기록·사업 보고만 노트로 만든다(옛 기록 소급은 설계상 다음 단계).
-- 이 파일이 하는 일: 모든 작업공간의 옛 기록에 노트·폴더를 만든다. 새 모양을 만들지 않고 DB-1 거울 함수(private.app_record_note_sync)를 그대로 부른다.
--   - 휴지통 밖 조직마다(휴지통 밖 조직 기록이나 휴지통 밖 연결 기록 — 사진만 있는 기록 포함 — 이 하나라도 있으면) → 조직 노트(날짜 줄 전부).
--   - 휴지통 밖 사업 보고마다 → 보고 노트(사업 보고 › 사업 영역 폴더 › 같은 회의 이름 묶음 노트 › 회차 노트, 한 번뿐인 보고는 영역 폴더 바로 아래).
--   - '다시 맞출 일'(app_record_note_pending)에 남은 조직·보고도 다시 맞춘다(성공하면 그 줄이 빠지고, 또 실패하면 개수로 남음).
--   이미 노트가 있는 조직·보고는 같은 함수가 지금 기록과 같게 맞춘다(사람이 넣은 글·사진은 그대로) — 두 번 돌려도 결과가 같다.
--   기존 기록 행(조직 기록·사업 보고·연결·업데이트)은 한 줄도 바꾸지 않는다. 기록 내용은 읽어서 그 사람 노트에만 쓰고, 결과는 건수만 남긴다.
-- 방식: 승인형 DB workflow는 쓰기 DO 블록을 받지 않으므로, 실행 표 public.app_record_note_backfill_runs(RLS 켜짐·정책 없음·API 역할 권한 없음)에
--   한 줄을 넣으면 그 표의 BEFORE INSERT 트리거가 소급을 돌고 그 줄에 건수만 적는다(조직 수·보고 수·남은 다시 맞출 일 수). 사람·화면은 이 표를 쓸 수 없다.
--   workspace_id 칸을 채운 줄은 그 작업공간만 돈다 — 한 번에 너무 크면(lock·statement_timeout) 다음 파일에서 작업공간별로 나눠 다시 넣는다(같은 결과).
-- 잠금: 돌리는 동안 기록·노트·연결 쓰기만 잠근다(읽기는 그대로). 시간 상한 5분.
-- 선행: 20261210200000_record_notes_linked(연결 기록·사진 기록 거울) 적용 뒤.
-- 짝: docs/20261210210000_record_notes_backfill.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '300s';
lock table public.app_notes, public.app_note_folders, public.app_suborganization_updates, public.app_suborganizations,
  public.app_meetings, public.app_spaces, public.app_record_links in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210210000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261210200000' and name = 'record_notes_linked') <> 1
     or to_regprocedure('private.app_record_note_sync(text,uuid)') is null
     or to_regclass('public.app_record_note_pending') is null
     or to_regclass('public.app_record_note_backfill_runs') is not null
     or to_regprocedure('private.app_record_note_backfill()') is not null
     or exists (select 1 from pg_trigger where tgname = 'app_record_note_backfill_run')
     -- 거울 트리거가 켜져 있어야 한다(소급이 만든 노트를 다음 저장이 이어서 맞춤).
     or (select count(*) from pg_trigger where tgname in ('app_record_note_updates_ins', 'app_record_note_updates_upd', 'app_record_note_meeting',
           'app_record_note_links_ins', 'app_record_note_linked_note', 'app_record_note_guard') and tgenabled = 'O') <> 6
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'), to_regclass('public.app_suborganization_updates'),
           to_regclass('public.app_suborganizations'), to_regclass('public.app_meetings'), to_regclass('public.app_record_links'))) <> 5
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_notes')) <> 1 then
    raise exception 'RECORD_NOTES_BACKFILL_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 실행 표: 줄마다 한 번의 소급. 값은 범위(작업공간 id 또는 비움 = 전체)와 건수뿐(기록 내용 없음).
create table public.app_record_note_backfill_runs (
  id bigint generated always as identity primary key,
  workspace_id uuid,
  at timestamptz not null default now(),
  orgs integer not null default 0,
  reports integer not null default 0,
  pending_tried integer not null default 0,
  pending_left integer not null default 0
);
alter table public.app_record_note_backfill_runs enable row level security;
revoke all on table public.app_record_note_backfill_runs from public, anon, authenticated, service_role;

-- 소급: 실행 표 BEFORE INSERT 트리거로만 불린다(실행권 없음). 같은 거울 함수를 조직·보고마다 한 번씩 부르고 건수만 그 줄에 적는다.
create function private.app_record_note_backfill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  p record;
begin
  new.orgs := 0;
  new.reports := 0;
  new.pending_tried := 0;
  -- 휴지통 밖 조직 중 휴지통 밖 조직 기록 또는 휴지통 밖 연결 기록(잊지 말기 업데이트)이 있는 곳.
  for v_id in
    select o.id from public.app_suborganizations o
     where o.deleted_at is null and (new.workspace_id is null or o.workspace_id = new.workspace_id)
       and (exists (select 1 from public.app_suborganization_updates u where u.organization_id = o.id and u.deleted_at is null)
            or exists (select 1 from public.app_record_links l join public.app_notes b on b.id = l.note_id
                        where l.organization_id = o.id and l.workspace_id = o.workspace_id and l.status = 'confirmed' and l.google_task_id is null
                          and b.workspace_id = o.workspace_id and b.kind = 'basket' and b.deleted_at is null and b.record_kind is null))
     order by o.workspace_id, o.id
  loop
    perform private.app_record_note_sync('org', v_id);
    new.orgs := new.orgs + 1;
  end loop;
  -- 휴지통 밖 사업 보고(날짜 순 — 묶음 노트가 먼저 회차부터 생김, 결과는 순서와 무관).
  for v_id in
    select m.id from public.app_meetings m
     where m.deleted_at is null and (new.workspace_id is null or m.workspace_id = new.workspace_id)
     order by m.workspace_id, m.meeting_at nulls last, m.id
  loop
    perform private.app_record_note_sync('report', v_id);
    new.reports := new.reports + 1;
  end loop;
  -- 다시 맞출 일에 남은 것(위에서 이미 성공한 것은 빠져 있음).
  for p in
    select x.kind, x.ref from public.app_record_note_pending x
     where new.workspace_id is null or x.workspace_id = new.workspace_id
     order by x.kind, x.ref
  loop
    perform private.app_record_note_sync(p.kind, p.ref);
    new.pending_tried := new.pending_tried + 1;
  end loop;
  new.pending_left := (select pg_catalog.count(*)::integer from public.app_record_note_pending x
                        where new.workspace_id is null or x.workspace_id = new.workspace_id);
  new.at := pg_catalog.now();
  return new;
end
$$;

revoke all on function private.app_record_note_backfill() from public, anon, authenticated, service_role;

create trigger app_record_note_backfill_run before insert on public.app_record_note_backfill_runs
  for each row execute function private.app_record_note_backfill();

-- 소급 한 번(모든 작업공간).
insert into public.app_record_note_backfill_runs (workspace_id) values (null);

-- 사후 확인: 함수 DEFINER·search_path 고정·실행권 없음, 실행 표 RLS 켜짐·정책·API 권한 없음, 소급 한 줄, 거울 표시 줄 남지 않음.
-- 휴지통 밖 기록이 있는 휴지통 밖 조직마다·휴지통 밖 보고마다 노트가 있어야 한다(맞추기에 실패해 다시 맞출 일에 남은 것만 빼고). 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname = 'app_record_note_backfill' and p.prosecdef and p.proconfig = array['search_path=""']
         and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) <> 1
     or not (select relrowsecurity from pg_class where oid = to_regclass('public.app_record_note_backfill_runs'))
     or exists (select 1 from pg_policy where polrelid = to_regclass('public.app_record_note_backfill_runs'))
     or has_table_privilege('anon', 'public.app_record_note_backfill_runs', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.app_record_note_backfill_runs', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.app_record_note_backfill_runs', 'select,insert,update,delete')
     or (select count(*) from public.app_record_note_backfill_runs) <> 1
     or exists (select 1 from public.app_record_note_sync_marks)
     or exists (select 1 from public.app_suborganizations o
                 where o.deleted_at is null
                   and exists (select 1 from public.app_suborganization_updates u where u.organization_id = o.id and u.deleted_at is null)
                   and not exists (select 1 from public.app_notes n where n.workspace_id = o.workspace_id and n.record_kind = 'org' and n.record_ref = o.id)
                   and not exists (select 1 from public.app_record_note_pending x where x.kind = 'org' and x.ref = o.id))
     or exists (select 1 from public.app_meetings m
                 where m.deleted_at is null
                   and not exists (select 1 from public.app_notes n where n.workspace_id = m.workspace_id and n.record_kind = 'report' and n.record_ref = m.id)
                   and not exists (select 1 from public.app_record_note_pending x where x.kind = 'report' and x.ref = m.id)) then
    raise exception 'RECORD_NOTES_BACKFILL_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261210210000', 'record_notes_backfill', array['NTR4: backfill of record notes for old records in every workspace through the same mirror function (org notes for every live organization with live records or linked updates, report notes for every live business report, pending resyncs retried); a run table (RLS on, no policy, no API grant) whose before-insert trigger runs it and keeps only counts; existing record rows unchanged']);
commit;
