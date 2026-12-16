-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록과 자료실 두 표의 개수만 읽는다(이름·본문·id 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수 항목은 LIBX2 문제 3(보이지 않는 폴더를 가리키는 자료 연결 줄) 확인용으로 값만 남긴다(기록, 판정 안 함).
--   items in trashed folder: 휴지통 폴더 안 자료 연결 줄(휴지통 묶음 — 되살리면 다시 보임, 정상)
--   items in hidden live folder: 휴지통이 아닌데 위 폴더가 휴지통이라 보이지 않는 폴더를 가리키는 줄(어긋남 — 0이어야 함)
--   live folders under trashed parent: 휴지통이 아닌데 위 폴더가 휴지통인 폴더(어긋남 — 0이어야 함)
--   items workspace mismatch: 폴더와 다른 작업공간을 가리키는 줄(어긋남 — 0이어야 함)
-- expect: new migration absent = 예
-- expect: drive pair applied = 예
-- expect: folder trash applied = 예
-- expect: new objects absent = 예
-- expect: needed columns present = 예
-- expect: owner check function present = 예
-- expect: RLS enabled on two tables = 예
-- expect: items in trashed folder = 기록
-- expect: items in hidden live folder = 기록
-- expect: live folders under trashed parent = 기록
-- expect: items workspace mismatch = 기록
-- expect: library tables grants hash = 기록
-- expect: library policies hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261211010000') then '예' else '아니오' end as value
union all select 'drive pair applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261124100000' and name='library_folder_drive')=1 then '예' else '아니오' end
union all select 'folder trash applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261025180000' and name='trash_library_folder_db')=1 then '예' else '아니오' end
union all select 'new objects absent',case when to_regclass('public.app_library_mirror_leases') is null and to_regprocedure('public.app_library_trashed_drive_folders(uuid)') is null and to_regprocedure('public.app_library_mirror_lock(uuid,uuid,boolean)') is null and to_regprocedure('private.app_library_trash_target_guard()') is null and not exists(select 1 from pg_trigger where tgname in ('app_library_folder_items_trash_target_guard','app_library_folders_trash_target_guard')) then '예' else '아니오' end
union all select 'needed columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_library_folders') and not attisdropped and attname in ('id','workspace_id','parent_id','deleted_at','drive_folder_id'))=5 and (select count(*) from pg_attribute where attrelid=to_regclass('public.app_library_folder_items') and not attisdropped and attname in ('document_id','folder_id','workspace_id'))=3 then '예' else '아니오' end
union all select 'owner check function present',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then '예' else '아니오' end
union all select 'RLS enabled on two tables',case when (select count(*) from pg_class where oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')) and relrowsecurity)=2 then '예' else '아니오' end
union all select 'items in trashed folder',(select count(*)::text from public.app_library_folder_items i join public.app_library_folders f on f.id=i.folder_id where f.deleted_at is not null)
union all select 'items in hidden live folder',(with recursive up(id,anc,depth) as (select f.id,f.parent_id,1 from public.app_library_folders f where f.deleted_at is null and f.parent_id is not null union all select up.id,p.parent_id,up.depth+1 from up join public.app_library_folders p on p.id=up.anc where p.deleted_at is null and p.parent_id is not null and up.depth<100), hidden as (select distinct up.id from up join public.app_library_folders p on p.id=up.anc where p.deleted_at is not null) select count(*)::text from public.app_library_folder_items i join hidden h on h.id=i.folder_id)
union all select 'live folders under trashed parent',(select count(*)::text from public.app_library_folders f join public.app_library_folders p on p.id=f.parent_id where f.deleted_at is null and p.deleted_at is not null)
union all select 'items workspace mismatch',(select count(*)::text from public.app_library_folder_items i join public.app_library_folders f on f.id=i.folder_id where f.workspace_id<>i.workspace_id)
union all select 'library tables grants hash',(select md5(string_agg(relname||':'||coalesce(relacl::text,'none'),'|' order by relname)) from pg_class where oid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')))
union all select 'library policies hash',(select md5(string_agg(polrelid::regclass::text||'.'||polname||':'||polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),''),'|' order by polrelid::regclass::text,polname)) from pg_policy where polrelid in (to_regclass('public.app_library_folders'),to_regclass('public.app_library_folder_items')));
