begin;
-- 20261212100000_trash_auto_purge의 짝 되돌리기. SQL Editor(폰 경로 C) 전용(cron 문이 있어 승인형 workflow rollback 모드가 받지 않는다).
-- 하는 것: 예약 'web2_trash_auto_purge' 하나 지움 → 함수 private.app_trash_auto_purge() 지움 → 기록 1행 지움. 두 번 실행해도 된다(없으면 건너뜀).
-- 안 하는 것: 다른 예약·함수·트리거·표, 이미 영구 삭제된 휴지통 행 되살리기(되돌릴 수 없다 — 필요하면 그날 백업이 아니라 각 화면의 원본으로 다시 만든다).
-- 되돌린 뒤 휴지통은 예전처럼 사람이 [영구 삭제]·[휴지통 비우기]를 누를 때만 비워진다(화면의 '30일 지나면 저절로 지워져요' 줄은 앱 PR로 함께 되돌린다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
begin
  if to_regclass('cron.job') is not null and exists (select 1 from cron.job where jobname = 'web2_trash_auto_purge') then
    perform cron.unschedule('web2_trash_auto_purge');
  end if;
end
$$;
drop function if exists private.app_trash_auto_purge();
delete from supabase_migrations.schema_migrations where version = '20261212100000' and name = 'trash_auto_purge';
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212100000')
     or to_regprocedure('private.app_trash_auto_purge()') is not null
     or (to_regclass('cron.job') is not null and exists (select 1 from cron.job where jobname = 'web2_trash_auto_purge')) then
    raise exception 'TRASH_AUTO_PURGE_ROLLBACK_INCOMPLETE; stop';
  end if;
end
$$;
commit;
