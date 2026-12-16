-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog·migration 기록과 폴더·허용 행 개수만 읽는다(이름·제목·내용·id 값은 보이지 않음).
-- 대상 작업공간 = 운영자 허용 표에서 통화(calls)가 허용된 하나. 폴더 이름은 '01. 업무메모'/'01. 업무 메모'와 같은지만 센다(이름 글자를 꺼내지 않음).
-- 적용 전 기대: 예/아니오는 모두 예, matching top folders 1, work root folders 0, work mirror folders 0, mirror pending 0.
-- library folders to mirror = 켤 때 생길 거울 폴더 수(기록, 사후 확인이 이 수와 같음을 본다). recent migrations는 기록만.
-- expect: new migration absent = 예
-- expect: work notes mirror applied = 예
-- expect: mirror triggers on = 예
-- expect: single calls workspace = 예
-- expect: matching top folders = 1
-- expect: work root folders = 0
-- expect: work mirror folders = 0
-- expect: mirror pending = 0
-- expect: library folders to mirror = 기록
-- expect: recent migrations = 기록
with w as (select o.workspace_id as ws from public.app_operator_features o where o.feature = 'calls')
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261214170000') then '예' else '아니오' end as value
union all select 'work notes mirror applied',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261214090000' and name='work_notes_mirror')
  and to_regprocedure('public.app_note_work_root_set(uuid,boolean)') is not null and to_regclass('public.app_work_note_pending') is not null then '예' else '아니오' end
union all select 'mirror triggers on',case when (select count(*) from pg_trigger where tgenabled='O' and ((tgrelid=to_regclass('public.app_note_folders')
  and tgname in ('app_work_note_root','app_record_note_folder_guard','app_work_note_folder_insert_guard'))
  or (tgrelid=to_regclass('public.app_library_folders') and tgname in ('app_work_note_library_ins','app_work_note_library_upd','app_work_note_library_del'))))=6 then '예' else '아니오' end
union all select 'single calls workspace',case when (select count(*) from w)=1 then '예' else '아니오' end
union all select 'matching top folders',(select count(*) from public.app_note_folders f where f.workspace_id in (select ws from w)
  and f.parent_id is null and f.name in ('01. 업무메모','01. 업무 메모') and (f.record_role is null or f.record_role='work_root'))::text
union all select 'work root folders',(select count(*) from public.app_note_folders f where f.workspace_id in (select ws from w) and f.record_role='work_root')::text
union all select 'work mirror folders',(select count(*) from public.app_note_folders f where f.workspace_id in (select ws from w) and f.record_role='work')::text
union all select 'mirror pending',(select count(*) from public.app_work_note_pending p where p.workspace_id in (select ws from w))::text
union all select 'library folders to mirror',(with recursive t(id,lvl,path) as (
    select l.id,1,array[l.id] from public.app_library_folders l where l.workspace_id in (select ws from w) and l.deleted_at is null and l.parent_id is null
    union all
    select c.id,t.lvl+1,t.path||c.id from public.app_library_folders c join t on c.parent_id=t.id where c.deleted_at is null and c.id <> all (t.path) and t.lvl<99
  ) select count(*) from t)::text
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
