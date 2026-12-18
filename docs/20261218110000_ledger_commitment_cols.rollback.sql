begin;
-- 되돌리기(SQL Editor 새 창 전용, 자동 실행 없음). 함수 단계(20261218110100)를 먼저 되돌린 뒤에만 된다.
-- 새 칸·새 값·할 일 줄을 하나라도 쓴 줄이 있으면 멈춘다(자료를 지워 통과시키지 않는다). 기존 칸·자료·정책은 건드리지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261218110000' and name = 'ledger_commitment_cols') <> 1
     or exists (select 1 from supabase_migrations.schema_migrations where version = '20261218110100') then
    raise exception 'LEDGER_COMMITMENT_COLS_ROLLBACK_BLOCKED: wrong order';
  end if;
  if exists (select 1 from public.app_ledger_records where follow_up_basis is not null or event_turn is not null)
     or exists (select 1 from public.app_ledger_record_sources where num_nonnulls(said_on, said_by, said_where) > 0)
     or exists (select 1 from public.app_ledger_auto_runs where run_kind <> 'record' or counts <> '{}'::jsonb)
     or exists (select 1 from public.app_ledger_record_changes where action in ('classified', 'restored'))
     or exists (select 1 from public.app_operator_features where feature in ('ledger_tidy_dry', 'ledger_tidy'))
     or exists (select 1 from public.app_ledger_task_outbox) then
    raise exception 'LEDGER_COMMITMENT_COLS_ROLLBACK_BLOCKED: new columns or values are in use';
  end if;
end
$$;
drop table public.app_ledger_task_outbox;
alter table public.app_operator_features drop constraint app_operator_features_feature_check;
alter table public.app_operator_features add constraint app_operator_features_feature_check
  check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people', 'bargaining', 'tg_send'));
alter table public.app_ledger_record_changes drop constraint app_ledger_record_changes_action_check;
alter table public.app_ledger_record_changes add constraint app_ledger_record_changes_action_check
  check (action in ('created', 'source_added', 'needs_check', 'replaced', 'retired'));
alter table public.app_ledger_auto_runs drop constraint app_ledger_auto_runs_kind_check, drop constraint app_ledger_auto_runs_counts_json_check,
  drop column run_kind, drop column counts;
alter table public.app_ledger_record_sources drop constraint app_ledger_record_sources_said_check,
  drop column said_on, drop column said_by, drop column said_where;
alter table public.app_ledger_records drop constraint app_ledger_records_follow_up_basis_check, drop constraint app_ledger_records_event_turn_check,
  drop column follow_up_basis, drop column event_turn;
delete from supabase_migrations.schema_migrations where version = '20261218110000' and name = 'ledger_commitment_cols';
commit;
