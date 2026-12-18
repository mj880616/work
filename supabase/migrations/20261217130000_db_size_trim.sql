begin;
-- DBSIZE124(요청 #3646 'DB 용량 정리', 사용자 결정 12/17 "1 일 번을 하고"): 무료 한도(500MB)를 넘은 DB(약 630MB)에서 안전한 것만 줄인다.
-- 조사: docs/qa/db-size-20261217.md(크기·색인 사용 횟수는 카탈로그·통계만, 기록 내용은 열지 않음).
-- 하는 것:
--  1) 한 번도 쓰이지 않은 색인 2개 지우기(통계 초기화 2026-08-25 뒤 사용 0회, 유일성·제약·외래 키·정책이 기대지 않음):
--     public.app_cloud_items_modified_idx(약 19MB — 20261104120000이 출처별 색인으로 바꾸며 '나중에 지움'으로 남긴 옛 색인)
--     public.app_news_articles_list_idx(약 0.7MB — 공용 기사 목록을 이 식으로 정렬하는 질의가 앱·Edge·DB 함수에 없음)
--  2) 매일 정리 private.app_retention_daily()의 백업 사본(ops_backup) 보관을 14일 → 7일로(그 migration 기록이 있는 것만 — 그대로).
--     본문은 docs/ops/news-body-trim-daily.apply.sql 판(운영 본문 md5 4fb863fc…와 같음을 아래에서 확인)에서 '14 days' 한 곳만 '7 days'로 바꾼다.
--  3) 지금 한 번: 같은 7일 규칙에 걸리는 백업 사본을 지운다(약 18~20MB, 적용 날에 따라 조금 늘어남).
-- 안 하는 것: 예약 실행 기록(cron.job_run_details)은 이미 3일 정리 예약이 있어 바꾸지 않음. 표·칸·자료·정책·RLS·권한·다른 함수·예약 변경 없음, rtw 객체 없음.
--   이름 규칙 밖 백업(ops_backup.onedrive_photos_taken_fix_20261029, 기록 없음)은 사람이 정한다(조사 문서 3절) — 여기서 지우지 않음.
-- ★ SQL Editor(폰 경로 C) 전용 ★ drop index·동적 실행(백업 표 drop)·cron 쪽 함수 교체가 있어 승인형 DB workflow가 거절한다(docs/ops-db-workflow.md 차단 목록).
-- 사용법: precheck 캡처 → 새 쿼리 창(+)에 begin;~commit; 붙여 넣기 → 첫 줄·마지막 줄(commit;)·대상 프로젝트 확인 → 실행 → postcheck 캡처.
-- 무료 한도 초과로 읽기 전용이면 같은 창 맨 위에 set session characteristics as transaction read write; 한 줄을 더한다.
-- ★ 되돌릴 수 없는 부분 ★ 지운 백업 사본은 되살릴 수 없다(그 백업의 migration은 모두 적용·확인이 끝난 것). 색인·보관 기간은 짝 rollback으로 되돌린다.
-- 짝: docs/20261217130000_db_size_trim.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217130000')
     or to_regclass('public.app_cloud_items_modified_idx') is null
     or to_regclass('public.app_news_articles_list_idx') is null
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_modified_idx'))
        <> 'CREATE INDEX app_cloud_items_modified_idx ON public.app_cloud_items USING btree (workspace_id, modified_at DESC) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_news_articles_list_idx'))
        <> 'CREATE INDEX app_news_articles_list_idx ON public.app_news_articles USING btree (COALESCE(published_at, scrapped_at, created_at) DESC)'
     or exists (select 1 from pg_catalog.pg_index i where i.indexrelid in (to_regclass('public.app_cloud_items_modified_idx'), to_regclass('public.app_news_articles_list_idx'))
                  and (i.indisunique or i.indisprimary or i.indisexclusion))
     or exists (select 1 from pg_catalog.pg_constraint c where c.conindid in (to_regclass('public.app_cloud_items_modified_idx'), to_regclass('public.app_news_articles_list_idx')))
     or exists (select 1 from pg_catalog.pg_stat_user_indexes s where s.indexrelid in (to_regclass('public.app_cloud_items_modified_idx'), to_regclass('public.app_news_articles_list_idx'))
                  and s.idx_scan <> 0)
     or to_regprocedure('private.app_retention_daily()') is null
     or (select pg_catalog.md5(p.prosrc) from pg_catalog.pg_proc p where p.oid = to_regprocedure('private.app_retention_daily()')) <> '4fb863fc9fabc60cd7899fe59308ac0e'
     or to_regclass('private.app_ops_backup_seen') is null then
    raise exception 'DB_SIZE_TRIM_PREREQUISITE_CHANGED: already applied, index changed or used, or retention function differs; stop';
  end if;
end
$$;

drop index public.app_cloud_items_modified_idx;
drop index public.app_news_articles_list_idx;

create or replace function private.app_retention_daily()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $retention$
declare
  v_news integer := 0;
  v_outside integer := 0;
  v_bodies integer := 0;
  v_cron integer := 0;
  v_backups integer := 0;
  v_n integer;
  r record;
begin
  for i in 1..20 loop
    v_n := public.app_news_prune(pg_catalog.now(), 5000);
    v_news := v_news + v_n;
    exit when v_n = 0;
  end loop;
  -- S73-01: 지우지 않고 남은 언론 기사 가운데 받은 지 24시간 지난 것의 본문만 비운다(남길 것 규칙은 함수 안).
  for i in 1..20 loop
    v_n := public.app_news_trim_bodies(pg_catalog.now(), 5000);
    v_bodies := v_bodies + v_n;
    exit when v_n = 0;
  end loop;
  for i in 1..20 loop
    v_n := public.app_outside_prune(pg_catalog.now(), 5000);
    v_outside := v_outside + v_n;
    exit when v_n = 0;
  end loop;

  delete from cron.job_run_details where coalesce(end_time, start_time) < pg_catalog.now() - interval '7 days';
  get diagnostics v_cron = row_count;

  if pg_catalog.to_regnamespace('ops_backup') is not null then
    insert into private.app_ops_backup_seen (name)
      select c.relname from pg_catalog.pg_class c
       where c.relnamespace = pg_catalog.to_regnamespace('ops_backup') and c.relkind = 'r'
         and c.relname ~ '^[0-9]{14}_[a-z0-9_]+_[0-9]+$' and pg_catalog.char_length(c.relname) <= 63
      on conflict do nothing;
    for r in
      select s.name from private.app_ops_backup_seen s
        join pg_catalog.pg_class c on c.relname = s.name and c.relnamespace = pg_catalog.to_regnamespace('ops_backup') and c.relkind = 'r'
       where s.first_seen_at < pg_catalog.now() - interval '7 days'
         and exists (select 1 from supabase_migrations.schema_migrations m where m.version = pg_catalog.left(s.name, 14))
       order by s.name
    loop
      execute pg_catalog.format('drop table ops_backup.%I', r.name);
      v_backups := v_backups + 1;
    end loop;
    delete from private.app_ops_backup_seen s
     where not exists (select 1 from pg_catalog.pg_class c where c.relname = s.name and c.relnamespace = pg_catalog.to_regnamespace('ops_backup'));
  end if;

  return pg_catalog.jsonb_build_object('news', v_news, 'news_bodies', v_bodies, 'outside', v_outside, 'cron_runs', v_cron, 'backups', v_backups);
end
$retention$;

-- 함수 교체 뒤에도 실행권은 그대로(소유자만): API 역할에 실행권이 생기지 않았는지 확인.
revoke all on function private.app_retention_daily() from public, anon, authenticated, service_role;

do $$
declare
  r record;
  v_dropped integer := 0;
begin
  if (select pg_catalog.md5(p.prosrc) from pg_catalog.pg_proc p where p.oid = to_regprocedure('private.app_retention_daily()')) <> '942ed305dc70a22e1ede8851e0b93952'
     or exists (select 1 from pg_catalog.pg_proc p where p.oid = to_regprocedure('private.app_retention_daily()') and p.prosecdef)
     or has_function_privilege('anon', 'private.app_retention_daily()', 'execute')
     or has_function_privilege('authenticated', 'private.app_retention_daily()', 'execute')
     or has_function_privilege('service_role', 'private.app_retention_daily()', 'execute')
     or to_regclass('public.app_cloud_items_modified_idx') is not null
     or to_regclass('public.app_news_articles_list_idx') is not null then
    raise exception 'DB_SIZE_TRIM_POSTCHECK_FAILED; stop';
  end if;

  -- 지금 한 번: 매일 정리와 같은 기준(이름 규칙에 맞고, 처음 본 지 7일 지났고, 그 migration 기록이 있는 백업 사본만).
  if pg_catalog.to_regnamespace('ops_backup') is not null then
    insert into private.app_ops_backup_seen (name)
      select c.relname from pg_catalog.pg_class c
       where c.relnamespace = pg_catalog.to_regnamespace('ops_backup') and c.relkind = 'r'
         and c.relname ~ '^[0-9]{14}_[a-z0-9_]+_[0-9]+$' and pg_catalog.char_length(c.relname) <= 63
      on conflict do nothing;
    for r in
      select s.name from private.app_ops_backup_seen s
        join pg_catalog.pg_class c on c.relname = s.name and c.relnamespace = pg_catalog.to_regnamespace('ops_backup') and c.relkind = 'r'
       where s.first_seen_at < pg_catalog.now() - interval '7 days'
         and s.name ~ '^[0-9]{14}_[a-z0-9_]+_[0-9]+$'
         and exists (select 1 from supabase_migrations.schema_migrations m where m.version = pg_catalog.left(s.name, 14))
       order by s.name
    loop
      execute pg_catalog.format('drop table ops_backup.%I', r.name);
      v_dropped := v_dropped + 1;
    end loop;
    delete from private.app_ops_backup_seen s
     where not exists (select 1 from pg_catalog.pg_class c where c.relname = s.name and c.relnamespace = pg_catalog.to_regnamespace('ops_backup'));
  end if;
  raise notice 'DB_SIZE_TRIM backups dropped: %', v_dropped;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261217130000', 'db_size_trim', array['DBSIZE124 #3646: drop never-used indexes public.app_cloud_items_modified_idx and public.app_news_articles_list_idx; private.app_retention_daily keeps ops_backup copies 7 days instead of 14 (recorded migrations only); drop backup copies past that rule once; no table, column, data, policy, RLS, privilege or schedule change']);
commit;
