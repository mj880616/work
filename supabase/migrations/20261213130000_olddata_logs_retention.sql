begin;
-- OLDDATA(요청 #3646 ②, 사용자 결정 12/13 '쌓이기만 하는 기록 = 180일 지나면 저절로 지움'): 쌓이기만 하고 지우는 규칙이 없던 기록 표 5개를 매일 한 번 정리한다.
-- 하는 것: ① 함수 private.app_old_logs_prune() 1개(SECURITY INVOKER, 실행권 없음, 예약만 부름)
--            · app_push_log            sent_at    180일  (폰 알림 보냄 기록)
--            · app_ai_usage_events     created_at 13개월 (AI 사용량 — 달별 비교·상한 계산에 쓰므로 1년 전 같은 달까지, 사용자 결정)
--            · app_library_move_log    created_at 180일  (자료실 정돈 옮긴 기록, 되돌리기는 30일까지만 쓰임)
--            · app_phone_trash_log     trashed_at 180일  (keep = true '폰 공간만 비우기로 목록에 남긴 사진'은 사람이 남긴 것이라 지우지 않음)
--            · app_mcp_read_log        called_at  180일  (Claude 읽기 호출 기록)
--          ② 예약 1개 'web2_old_logs_prune'(UTC '13 19 * * *' = 서울 04:13, 다른 예약 7·22·43분과 겹치지 않음) = select private.app_old_logs_prune()
--          ③ schema_migrations 기록 1행.
-- 안 하는 것: 옛 뉴스 표(앱·Edge가 아직 읽고 씀), CSP 보고 표(요청 #3938 몫, 표 적용 대기), 실행 기록 *_runs, app_mcp_write_log·고친 기록·공유 무리 기록(지우지 않기로 한 것),
--            다른 예약·표·정책·권한 변경, 확장 켜기·끄기, rtw 객체, cron.timezone 변경.
-- 백업: 이 파일은 줄을 지우지 않는다(함수·예약만 더함). 예약이 처음 돌 때 지울 줄이 하나라도 있으면 백업이 필요하므로, 적용 전 확인에서
--       '기간 지난 줄이 하나라도 있으면' 멈춘다(CC105 12/13 숫자: AI 사용량 90일 넘은 줄 0). 그러니 첫 정리는 빈손이고 지운 줄은 생기지 않는다.
-- 적용: 승인형 DB workflow(apply·dry-run)가 받는다(함수 1개 + cron 예약 1개, plan 확인 완료). 되돌리기(rollback)는 SQL Editor(폰 경로 C) — 승인형 rollback 모드는 cron 문을 받지 않는다.
-- SQL Editor로 직접 적용할 때의 사용법: precheck 캡처 → 새 쿼리 창(+)에 begin;~commit; 붙여 넣기 → 첫 줄·마지막 줄(commit;)·대상 프로젝트 확인 → 실행 → postcheck 캡처.
-- 무료 한도 초과로 읽기 전용이면 같은 창 맨 위에 set session characteristics as transaction read write; 한 줄을 더한다.
-- 짝: docs/20261213130000_olddata_logs_retention.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213130000')
     or to_regnamespace('private') is null
     or to_regprocedure('private.app_old_logs_prune()') is not null
     or to_regprocedure('cron.schedule(text,text,text)') is null
     or to_regclass('cron.job') is null
     or coalesce(current_setting('cron.timezone', true), '') not in ('GMT', 'UTC', 'Etc/UTC')
     or exists (select 1 from cron.job where jobname = 'web2_old_logs_prune')
     or to_regclass('public.app_push_log') is null
     or to_regclass('public.app_ai_usage_events') is null
     or to_regclass('public.app_library_move_log') is null
     or to_regclass('public.app_phone_trash_log') is null
     or to_regclass('public.app_mcp_read_log') is null
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_phone_trash_log') and attname = 'keep' and not attisdropped) <> 1 then
    raise exception 'OLDDATA_RETENTION_PREREQUISITE_CHANGED: already applied, function or job exists, pg_cron or a target table/column missing; stop';
  end if;
  if exists (select 1 from public.app_push_log where sent_at < now() - interval '180 days')
     or exists (select 1 from public.app_ai_usage_events where created_at < now() - interval '13 months')
     or exists (select 1 from public.app_library_move_log where created_at < now() - interval '180 days')
     or exists (select 1 from public.app_phone_trash_log where trashed_at < now() - interval '180 days' and not keep)
     or exists (select 1 from public.app_mcp_read_log where called_at < now() - interval '180 days') then
    raise exception 'OLDDATA_RETENTION_OLD_ROWS_PRESENT: rows already past the cutoff; take a backup snapshot first, then adjust; stop';
  end if;
end
$$;

create function private.app_old_logs_prune()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $prune$
declare
  v_push integer;
  v_ai integer;
  v_move integer;
  v_trash integer;
  v_mcp integer;
begin
  delete from public.app_push_log where sent_at < pg_catalog.now() - interval '180 days';
  get diagnostics v_push = row_count;
  delete from public.app_ai_usage_events where created_at < pg_catalog.now() - interval '13 months';
  get diagnostics v_ai = row_count;
  delete from public.app_library_move_log where created_at < pg_catalog.now() - interval '180 days';
  get diagnostics v_move = row_count;
  delete from public.app_phone_trash_log where trashed_at < pg_catalog.now() - interval '180 days' and not keep;
  get diagnostics v_trash = row_count;
  delete from public.app_mcp_read_log where called_at < pg_catalog.now() - interval '180 days';
  get diagnostics v_mcp = row_count;
  return pg_catalog.jsonb_build_object('push_log', v_push, 'ai_usage', v_ai, 'library_move', v_move, 'phone_trash', v_trash, 'mcp_read', v_mcp);
end
$prune$;
revoke all on function private.app_old_logs_prune() from public, anon, authenticated, service_role;

select cron.schedule('web2_old_logs_prune', '13 19 * * *', $cmd$select private.app_old_logs_prune()$cmd$);

do $$
begin
  if (select count(*) from cron.job where jobname = 'web2_old_logs_prune') <> 1
     or not exists (select 1 from cron.job where jobname = 'web2_old_logs_prune' and schedule = '13 19 * * *' and active
                      and command = $cmd$select private.app_old_logs_prune()$cmd$)
     or to_regprocedure('private.app_old_logs_prune()') is null
     or has_function_privilege('anon', 'private.app_old_logs_prune()', 'execute')
     or has_function_privilege('authenticated', 'private.app_old_logs_prune()', 'execute') then
    raise exception 'OLDDATA_RETENTION_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261213130000', 'olddata_logs_retention', array['OLDDATA #3646: create private.app_old_logs_prune() (security invoker, no API-role execute) deleting rows older than 180 days (AI usage 13 months; phone trash log keep=false only) from app_push_log, app_ai_usage_events, app_library_move_log, app_phone_trash_log, app_mcp_read_log; schedule pg_cron job web2_old_logs_prune daily 19:13 UTC; stops if any row is already past the cutoff; no table, policy, privilege or other job change']);
commit;
