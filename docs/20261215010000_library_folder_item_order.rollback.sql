begin;
-- 20261215010000_library_folder_item_order의 짝 되돌리기(SQL Editor 새 쿼리 창에서 실행 — 폰 경로 C 가능, 확장 규칙이라 workflow rollback 모드 밖).
-- 함수 1개·트리거와 그 함수·두 칸(item_sort·sort_order)과 검사를 지우고 기록 1행을 지운다. 폴더·자료 연결(folder_id)·노트(metadata.order 포함)는 그대로다.
-- 저장해 둔 파일 순서와 '정한 순서' 표시만 사라진다(모든 폴더가 날짜 최신순으로 보인다). 멈추지 않는다. 개수는 아래로 먼저 볼 수 있다.
--   select count(*) from public.app_library_folders where item_sort is not null;
-- 먼저 이 변경을 쓰는 화면 PR을 되돌리거나, 되돌린 뒤 '이름 순으로 정리'가 하위 폴더만 정리하는 지금 모양으로 돌아가는 것을 알고 진행한다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261215010000' and name = 'library_folder_item_order') <> 1 then
    raise exception 'LIBRARY_FOLDER_ITEM_ORDER_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop function public.app_library_folder_order(uuid, boolean, jsonb);
drop trigger app_library_folder_items_order_reset on public.app_library_folder_items;
drop function private.app_library_folder_items_order_reset();
alter table public.app_library_folder_items drop column sort_order;
alter table public.app_library_folders drop constraint app_library_folders_item_sort_check;
alter table public.app_library_folders drop column item_sort;

delete from supabase_migrations.schema_migrations where version = '20261215010000' and name = 'library_folder_item_order';
commit;
