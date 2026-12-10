begin;
-- 20261210120000_forget_own_tg_drop의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 자료 update를 받지 않는다).
-- 이번 migration이 표시 시각(2026-12-10 12:00:00+09)으로 옮긴 줄만 처리 전으로 되돌리고 기록 1행을 지운다. 그 뒤 사용자가 바꾼 줄(시각이 다름)은 건드리지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261210120000' and name = 'forget_own_tg_drop') <> 1 then
    raise exception 'FORGET_OWN_TG_DROP_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

update public.app_journal_memorable set status = 'suggested', drop_reason = null, decided_at = null
 where decided_at = timestamptz '2026-12-10 12:00:00+09' and status = 'dropped' and source = 'telegram';
update public.app_todo_candidates set status = 'open', decided_at = null
 where decided_at = timestamptz '2026-12-10 12:00:00+09' and status = 'dismissed' and source_kind = 'telegram';

delete from supabase_migrations.schema_migrations where version = '20261210120000' and name = 'forget_own_tg_drop';
commit;
