-- SELECT only. pg_catalog·migration 기록과 폴더 개수만 읽는다(이름·제목·내용·id 값은 보이지 않음). 적용 뒤 모두 예, 되돌린 뒤·dry-run 뒤에도 모두 예.
-- 적용 뒤: 기록 1행 + 대상 작업공간 work_root 1개(맞는 이름의 맨 위 폴더) + 거울 수 = 휴지통 밖 업무 자료 폴더 수(99단까지) + 다시 맞출 일 0.
-- 되돌린 뒤(또는 적용 전): 기록 없음 + 대상 작업공간 work_root 0 + 거울 표시 0. 표 RLS·권한은 어느 쪽이든 그대로.
-- 만든 거울 폴더 수는 사전 확인의 'library folders to mirror' 값과 같다(여기서는 같은지만 예/아니오).
with w as (select o.workspace_id as ws from public.app_operator_features o where o.feature = 'calls'),
history as (select count(*) filter(where name='work_root_enable') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261214170000'),
roots as (select count(*) as n,count(*) filter(where f.parent_id is null and f.name in ('01. 업무메모','01. 업무 메모')) as matching
  from public.app_note_folders f where f.workspace_id in (select ws from w) and f.record_role='work_root'),
mirrors as (select count(*) as n,count(*) filter(where not exists(select 1 from public.app_library_folders l
    where l.id=f.record_ref and l.workspace_id=f.workspace_id and l.deleted_at is null)) as orphan
  from public.app_note_folders f where f.workspace_id in (select ws from w) and f.record_role='work'),
lib as (select count(*) as n from (with recursive t(id,lvl,path) as (
    select l.id,1,array[l.id] from public.app_library_folders l where l.workspace_id in (select ws from w) and l.deleted_at is null and l.parent_id is null
    union all
    select c.id,t.lvl+1,t.path||c.id from public.app_library_folders c join t on c.parent_id=t.id where c.deleted_at is null and c.id <> all (t.path) and t.lvl<99
  ) select id from t) x),
pending as (select count(*) as n from public.app_work_note_pending p where p.workspace_id in (select ws from w))
select 'history, work root and mirror agree' as item,case when (select count(*) from w)=1 and (
  (history.n=0 and roots.n=0 and mirrors.n=0)
  or (history.n=1 and history.named=1 and roots.n=1 and roots.matching=1 and mirrors.n=lib.n and mirrors.orphan=0 and pending.n=0))
  then '예' else '아니오' end as ok
  from history,roots,mirrors,lib,pending
union all select 'four tables: RLS on',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_library_folders'),
  to_regclass('public.app_note_folders'),to_regclass('public.app_notes'),to_regclass('public.app_operator_features')))=4 then '예' else '아니오' end
union all select 'no anon privileges, no API grant on folder marks',case when
  not has_table_privilege('anon',to_regclass('public.app_note_folders'),'select,insert,update,delete')
  and not has_table_privilege('anon',to_regclass('public.app_library_folders'),'select,insert,update,delete')
  and not has_table_privilege('anon',to_regclass('public.app_notes'),'select,insert,update,delete')
  and not has_column_privilege('authenticated',to_regclass('public.app_note_folders'),'record_role','insert,update')
  and not has_column_privilege('authenticated',to_regclass('public.app_note_folders'),'record_ref','insert,update')
  and not has_table_privilege('authenticated',to_regclass('public.app_operator_features'),'select,insert,update,delete') then '예' else '아니오' end;
