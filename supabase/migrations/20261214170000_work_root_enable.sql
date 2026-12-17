begin;
-- WNROOT(요청 #4393, docs/design/work-notes-library.md 6절 1번): 운영자 작업공간 한 곳의 노트 '업무 메모' 맨 위 폴더를 한 번 켠다(work_root 표시 + 거울 만들기).
-- 앞 단계: 20261214090000_work_notes_mirror(표시 값·거울 트리거·켜기 함수, 이미 운영 적용). 이 파일은 새 함수·표·권한을 만들지 않고 그 거울 길을 그대로 쓴다.
-- 대상 작업공간: 운영자 허용 표에서 통화(calls)가 허용된 작업공간이 정확히 하나일 때 그 작업공간(교섭 건 켜기 20261214110000과 같은 고르기). 이름·메일·고정 id 없음.
-- 대상 폴더: 그 작업공간의 맨 위(위 폴더 없음) 노트 폴더 중 이름이 '01. 업무메모' 또는 '01. 업무 메모'(띄어쓰기만 다름)이고 표시가 없거나 이미 work_root인 것이 정확히 하나일 때만.
--   0개·2개 이상이면 아무것도 쓰지 않고 멈춘다. 이미 그 폴더가 켜져 있으면 표시는 그대로 두고 확인만 한다(다른 폴더가 켜져 있으면 멈춤).
-- 어떻게: 표시 칸(record_role)만 'work_root'로 바꾼다 → 기존 트리거 app_work_note_root가 같은 거래에서 private.app_work_note_sync로 거울을 만든다
--   (public.app_note_work_root_set(…, true)이 하는 일과 같은 길. 그 함수는 로그인한 주인만 부를 수 있어 여기서는 같은 표시 쓰기를 직접 한다).
--   거울 맞추기는 실패하면 app_work_note_pending에 남기고 넘어가므로, 사후 확인이 '다시 맞출 일 없음 + 거울 수 = 업무 자료 폴더 수'를 보고 다르면 전체 취소한다.
-- 바뀌는 행: 노트 폴더 1행(표시) + 새 거울 폴더(업무 자료 폴더 수만큼, 99단까지). 옛 '업무 메모' 하위 폴더·노트는 그대로(6절 2~5단계에서 따로).
--   거울 맞추기 ⑤(폴더 이름 글자 맞추기)가 '업무 메모' 바로 안 노트 중 metadata.folder 글자가 폴더 이름과 다른 노트의 그 글자만 맞출 수 있다(자리·내용 그대로).
-- 안 하는 것: 권한·정책·RLS·함수·트리거·표·검사 변경, anon·PUBLIC 권한, 다른 작업공간, 노트 내용·제목 읽기, rtw 객체.
-- 짝: docs/20261214170000_work_root_enable.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_operator_features, public.app_library_folders, public.app_note_folders, public.app_notes in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261214170000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261214090000' and name = 'work_notes_mirror') <> 1
     or to_regclass('public.app_work_note_pending') is null
     or to_regclass('public.app_record_note_sync_marks') is null
     or to_regclass('public.app_note_folders_work_root_unique') is null
     or to_regprocedure('public.app_note_work_root_set(uuid,boolean)') is null
     or to_regprocedure('private.app_work_note_sync(uuid)') is null
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_note_folders') and tgenabled = 'O'
         and tgname in ('app_work_note_root', 'app_record_note_folder_guard', 'app_work_note_folder_insert_guard')) <> 3
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_library_folders') and tgenabled = 'O'
         and tgname in ('app_work_note_library_ins', 'app_work_note_library_upd', 'app_work_note_library_del')) <> 3 then
    raise exception 'WORK_ROOT_ENABLE_PREREQUISITE_CHANGED; stop';
  end if;
  if (select count(*) from public.app_operator_features where feature = 'calls') <> 1 then
    raise exception 'WORK_ROOT_ENABLE_WORKSPACE_NOT_SINGLE; stop';
  end if;
  if (select count(*) from public.app_note_folders f
       where f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls')
         and f.parent_id is null and f.name in ('01. 업무메모', '01. 업무 메모')
         and (f.record_role is null or f.record_role = 'work_root')) <> 1 then
    raise exception 'WORK_ROOT_ENABLE_FOLDER_NOT_SINGLE; stop';
  end if;
  if exists (select 1 from public.app_note_folders f
       where f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls')
         and f.record_role = 'work_root' and not (f.parent_id is null and f.name in ('01. 업무메모', '01. 업무 메모'))) then
    raise exception 'WORK_ROOT_ENABLE_OTHER_FOLDER_ON; stop';
  end if;
end
$$;

-- 켜기: 표시만 쓴다(이미 켜져 있으면 바뀌는 행 없음). 거울은 트리거가 같은 거래에서 만든다.
update public.app_note_folders f
   set record_role = 'work_root', record_ref = null
 where f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls')
   and f.parent_id is null and f.name in ('01. 업무메모', '01. 업무 메모') and f.record_role is null;

-- 사후 확인: 그 작업공간에 work_root가 그 폴더 하나, 다시 맞출 일 없음, 거울 수 = 휴지통 밖 업무 자료 폴더 수(99단까지),
-- 모든 거울이 같은 작업공간의 휴지통 밖 업무 자료 폴더를 가리킴, 표 권한·RLS 그대로(다른 작업공간은 보지도 바꾸지도 않음). 다르면 전체 취소.
do $$
begin
  if (select count(*) from public.app_note_folders f
       where f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls')
         and f.record_role = 'work_root' and f.parent_id is null and f.name in ('01. 업무메모', '01. 업무 메모')) <> 1
     or exists (select 1 from public.app_work_note_pending w where w.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls'))
     or exists (select 1 from public.app_note_folders f where f.record_role = 'work' and f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls')
         and not exists (select 1 from public.app_library_folders l
                          where l.id = f.record_ref and l.workspace_id = f.workspace_id and l.deleted_at is null))
     or (select count(*) from public.app_note_folders f where f.record_role = 'work' and f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls'))
        <> (with recursive t(id, lvl, path) as (
              select l.id, 1, array[l.id] from public.app_library_folders l
               where l.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls')
                 and l.deleted_at is null and l.parent_id is null
              union all
              select c.id, t.lvl + 1, t.path || c.id from public.app_library_folders c join t on c.parent_id = t.id
               where c.deleted_at is null and c.id <> all (t.path) and t.lvl < 99
            ) select count(*) from t)
     or (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_library_folders'),
         to_regclass('public.app_note_folders'), to_regclass('public.app_notes'), to_regclass('public.app_operator_features'))) <> 4
     or has_table_privilege('anon', 'public.app_note_folders', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.app_library_folders', 'select,insert,update,delete')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'record_role', 'insert,update')
     or has_column_privilege('authenticated', 'public.app_note_folders', 'record_ref', 'insert,update') then
    raise exception 'WORK_ROOT_ENABLE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261214170000', 'work_root_enable', array['WNROOT: one-time enable of the work notes folder in the single calls workspace; marks the one top note folder named 01. work memo (two spellings) as work_root so the existing work_notes_mirror trigger builds the library folder mirror in the same transaction; stops on zero or several matching folders; no function, table, trigger, policy, grant or RLS change']);
commit;
