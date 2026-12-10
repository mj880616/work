begin;
-- 20261210090000_library_folder_tidy의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 자료 UPDATE·INSERT·DELETE·표 지우기를 막는다).
-- 1) 자료 연결 줄: 백업 표의 자료(merge·cat*)를 원래 폴더로(지금도 적용이 옮긴 자리에 있을 때만 — 그 뒤 사용자가 옮긴 자료는 그대로).
-- 2) 빠졌던 폴더(away1·away2)를 휴지통에서 꺼내고(적용이 넣은 그대로일 때만), 백업 폴더 줄의 부모·이름·차례·조직 연결·회의 짝을 원래대로.
--    조직 연결·회의 짝은 부분 unique index가 있어 먼저 남는 폴더(keep) 쪽 값을 원래대로 돌린 뒤 빠졌던 폴더 쪽을 돌린다.
-- 3) 새 주제 폴더 6개(cat1·2·3·5·6·7)는 비어 있을 때만 영구 삭제(휴지통 표시 뒤 delete — 트리거가 휴지통 폴더는 실제로 지운다).
--    그 뒤 사용자가 넣은 자료가 있으면 그 폴더는 남긴다(자료를 잃지 않게).
-- 4) 백업 표와 이번 기록 1행을 지운다. 다른 표·칸·권한·정책·함수·트리거는 건드리지 않는다.
-- 드라이브: 되돌린 뒤 자료실을 열면 서버가 드라이브 짝 폴더 이름·자리를 다시 앱에 맞춘다. 새 주제 폴더의 드라이브 짝 폴더는 빈 채 남는다(드라이브는 지우지 않음).
-- 실행 전 확인: 첫 줄 begin; · 마지막 줄 commit; · 대상 프로젝트. 실행 뒤 짝 precheck의 'backup table absent'·'new migration absent'가 예인지 본다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_library_folders, public.app_library_folder_items in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261210090000' and name = 'library_folder_tidy') <> 1
     or to_regclass('public.app_cleanup_libx1') is null then
    raise exception 'LIBRARY_FOLDER_TIDY_ROLLBACK_BLOCKED: migration record or backup table differs';
  end if;
end
$$;

-- 1) 자료 연결 줄
update public.app_library_folder_items i
   set folder_id = (it.row_data->>'folder_id')::uuid
  from public.app_cleanup_libx1 it
  join public.app_cleanup_libx1 a on a.kind = 'folder' and a.id = (it.row_data->>'folder_id')::uuid
  left join public.app_cleanup_libx1 k on k.kind = 'folder' and k.role = 'keep' || right(a.role, 1)
  left join public.app_cleanup_libx1 c on c.kind = 'folder' and c.role = it.role
 where it.kind = 'item' and it.role <> 'stay'
   and i.document_id = it.id
   and i.folder_id = coalesce(c.id, k.id);

-- 2) 폴더: 빠졌던 폴더 휴지통에서 꺼내기, 남는 폴더 연결 먼저 되돌리기, 그다음 백업 줄 모양대로.
update public.app_library_folders f
   set deleted_at = null, deleted_root_id = null
  from public.app_cleanup_libx1 b
 where b.kind = 'folder' and b.role in ('away1', 'away2') and f.id = b.id
   and f.deleted_root_id = f.id and f.deleted_at >= b.saved_at;

update public.app_library_folders f
   set organization_id = (b.row_data->>'organization_id')::uuid, meeting_key = b.row_data->>'meeting_key'
  from public.app_cleanup_libx1 b
 where b.kind = 'folder' and b.role in ('keep1', 'keep2') and f.id = b.id;

update public.app_library_folders f
   set parent_id = (b.row_data->>'parent_id')::uuid,
       name = b.row_data->>'name',
       sort_order = (b.row_data->>'sort_order')::int,
       organization_id = (b.row_data->>'organization_id')::uuid,
       meeting_key = b.row_data->>'meeting_key'
  from public.app_cleanup_libx1 b
 where b.kind = 'folder' and b.role not like 'cat_' and f.id = b.id;

-- 3) 빈 새 주제 폴더 영구 삭제(공공교통 cat4는 원래 있던 폴더라 그대로).
update public.app_library_folders f
   set deleted_at = now(), deleted_root_id = f.id
  from public.app_cleanup_libx1 b
 where b.kind = 'folder' and b.role in ('cat1', 'cat2', 'cat3', 'cat5', 'cat6', 'cat7') and f.id = b.id
   and f.deleted_at is null
   and not exists (select 1 from public.app_library_folder_items i where i.folder_id = f.id)
   and not exists (select 1 from public.app_library_folders c where c.parent_id = f.id);
delete from public.app_library_folders f
 using public.app_cleanup_libx1 b
 where b.kind = 'folder' and b.role in ('cat1', 'cat2', 'cat3', 'cat5', 'cat6', 'cat7') and f.id = b.id
   and f.deleted_at is not null and f.deleted_root_id = f.id;

-- 4) 백업 표·기록 1행
drop table public.app_cleanup_libx1;
delete from supabase_migrations.schema_migrations where version = '20261210090000' and name = 'library_folder_tidy';
commit;
