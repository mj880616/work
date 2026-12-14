begin;
-- 20261214170000_work_root_enable의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow rollback 모드는 자료 행 쓰기를 받지 않는다).
-- 하는 일 = public.app_note_work_root_set(폴더, false)의 끄기 길과 같다(그 함수는 로그인한 주인만 부를 수 있어 같은 문장을 여기서 직접 쓴다):
--   대상 작업공간(통화 허용 작업공간 하나)의 work_root·work 표시를 풀고, 노트의 work_from·work_trashed 표시를 지우고, 다시 맞출 일을 지운 뒤 기록 1행을 지운다.
-- 폴더·노트는 지우지 않는다: '업무 메모' 폴더와 거울로 생긴 폴더는 보통 노트 폴더로 남고, 그 안 노트도 그 자리 그대로다(설계 5절 '알려진 한계').
-- 함수·트리거·표·권한·정책은 바꾸지 않는다. 다른 작업공간은 건드리지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_operator_features, public.app_library_folders, public.app_note_folders, public.app_notes in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261214170000' and name = 'work_root_enable') <> 1
     or (select count(*) from public.app_operator_features where feature = 'calls') <> 1
     or to_regclass('public.app_record_note_sync_marks') is null then
    raise exception 'WORK_ROOT_ENABLE_ROLLBACK_BLOCKED: migration record or workspace differs';
  end if;
end
$$;

-- 서버 쓰기 표시(기록·업무 거울과 같은 표): 노트 폴더 지킴이가 표시 풀기를 받아들인다. 이 거래 끝에서 지운다.
insert into public.app_record_note_sync_marks (tx) values (pg_catalog.txid_current()) on conflict (tx) do nothing;

update public.app_note_folders f
   set record_role = null, record_ref = null
 where f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls')
   and f.record_role in ('work_root', 'work');

update public.app_notes n
   set metadata = n.metadata - 'work_from' - 'work_trashed'
 where n.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls')
   and n.kind = 'note' and (n.metadata ? 'work_from' or n.metadata ? 'work_trashed');

delete from public.app_work_note_pending
 where workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'calls');

delete from public.app_record_note_sync_marks where tx = pg_catalog.txid_current();

delete from supabase_migrations.schema_migrations
  where version = '20261214170000' and name = 'work_root_enable';
commit;
