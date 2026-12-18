begin;
-- 20261217130000_db_size_trim의 짝 되돌리기. SQL Editor(폰 경로 C) 전용.
-- 하는 것: 색인 2개를 같은 정의로 다시 만들고(쓰기를 잠깐 막음 — 표가 크지 않아 수십 초 안), 매일 정리 함수를 14일 판으로 되돌리고, 기록 1행을 지운다.
-- 안 하는 것: 이미 지운 백업 사본 되살리기(되살릴 수 없음 — 그 migration들은 모두 적용·확인이 끝난 것), 다른 표·정책·권한.
-- 무료 한도 초과로 읽기 전용이면 같은 창 맨 위에 set session characteristics as transaction read write; 한 줄을 더한다.
set local lock_timeout = '5s';
set local statement_timeout = '300s';

do $$
begin
  if to_regprocedure('private.app_retention_daily()') is null
     or (select pg_catalog.md5(p.prosrc) from pg_catalog.pg_proc p where p.oid = to_regprocedure('private.app_retention_daily()'))
        not in ('942ed305dc70a22e1ede8851e0b93952', '4fb863fc9fabc60cd7899fe59308ac0e') then
    raise exception 'DB_SIZE_TRIM_ROLLBACK_FUNCTION_CHANGED: retention function is neither 7-day nor 14-day version; stop';
  end if;
end
$$;

create index if not exists app_cloud_items_modified_idx on public.app_cloud_items(workspace_id, modified_at desc) where not is_folder and not trashed;
create index if not exists app_news_articles_list_idx on public.app_news_articles(coalesce(published_at, scrapped_at, created_at) desc);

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
       where s.first_seen_at < pg_catalog.now() - interval '14 days'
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

revoke all on function private.app_retention_daily() from public, anon, authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20261217130000' and name = 'db_size_trim';

do $$
begin
  if to_regclass('public.app_cloud_items_modified_idx') is null
     or to_regclass('public.app_news_articles_list_idx') is null
     or (select pg_catalog.md5(p.prosrc) from pg_catalog.pg_proc p where p.oid = to_regprocedure('private.app_retention_daily()')) <> '4fb863fc9fabc60cd7899fe59308ac0e'
     or has_function_privilege('authenticated', 'private.app_retention_daily()', 'execute')
     or exists (select 1 from supabase_migrations.schema_migrations where version = '20261217130000') then
    raise exception 'DB_SIZE_TRIM_ROLLBACK_INCOMPLETE; stop';
  end if;
end
$$;
commit;
