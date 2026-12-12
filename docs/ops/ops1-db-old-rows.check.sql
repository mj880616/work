-- OPS1(#3646) ② DB 용량: 옛 기록 '숫자만' 확인(SELECT 한 문장, 아무것도 바꾸지 않는다). SQL Editor 새 쿼리 창(+)에서 실행한다.
-- 짝: docs/ops/ops1-db-size.check.sql(큰 표 크기). 정리 계획: docs/design/ops-cleanup-3646.md ②-4절.
-- 읽는 것: 표마다 전체 줄 수와 30·90·180일보다 오래된 줄 수, 표 크기(MB)뿐. 글·이름·작업공간 값은 읽지 않는다(AGENTS.md 3절).
-- 표가 운영에 아직 없으면(미적용 migration) total 칸이 '표 없음', 시각 칸이 없으면 '칸 없음'으로 나오고 멈추지 않는다.
-- group: A = 같은 글이 두 벌(옛 뉴스 표), C = 쌓이기만 하는 기록 표(보관 기간 제안 대상), K = 사람이 쓴 기록·되돌리기 근거(지우지 않음, 크기만 봄).
with t(grp, tbl, col) as (values
  ('A', 'app_news_items',               'created_at'),
  ('A', 'app_feed_bodies',              'created_at'),
  ('A', 'app_news_articles',            'created_at'),
  ('A', 'app_news_article_bodies',      'created_at'),
  ('C', 'app_push_log',                 'day'),
  ('C', 'app_ai_usage_events',          'day'),
  ('C', 'app_library_move_log',         'created_at'),
  ('C', 'app_phone_trash_log',          'trashed_at'),
  ('C', 'app_mcp_read_log',             'called_at'),
  ('C', 'app_csp_reports',              'day'),
  ('C', 'app_feed_runs',                'slot_at'),
  ('C', 'app_journal_memorable_runs',   'day'),
  ('C', 'app_ledger_auto_runs',         'started_at'),
  ('C', 'app_account_delete_runs',      'created_at'),
  ('C', 'app_record_note_backfill_runs','at'),
  ('C', 'app_record_note_top_blank_runs','at'),
  ('C', 'app_report_area_fill_runs',    'at'),
  ('C', 'app_report_series_runs',       'at'),
  ('K', 'app_mcp_write_log',            'called_at'),
  ('K', 'app_call_edit_history',        'edited_at'),
  ('K', 'app_feed_summary_edit_history','edited_at'),
  ('K', 'app_collab_member_log',        'at')
)
select t.grp,
       t.tbl as table_name,
       case when to_regclass('public.' || t.tbl) is null then '표 없음' when q.x is null then '칸 없음' else (xpath('/row/total/text()', q.x))[1]::text end as total,
       (xpath('/row/d30/text()', q.x))[1]::text as older_30d,
       (xpath('/row/d90/text()', q.x))[1]::text as older_90d,
       (xpath('/row/d180/text()', q.x))[1]::text as older_180d,
       case when to_regclass('public.' || t.tbl) is null then null
            else round(pg_total_relation_size(to_regclass('public.' || t.tbl)) / 1048576.0, 1) end as total_mb
from t
cross join lateral (
  select case when exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.' || t.tbl) and a.attname = t.col and not a.attisdropped) then
    query_to_xml(format(
      'select count(*) as total,
              count(*) filter (where %1$I < now() - interval ''30 days'') as d30,
              count(*) filter (where %1$I < now() - interval ''90 days'') as d90,
              count(*) filter (where %1$I < now() - interval ''180 days'') as d180
         from public.%2$I', t.col, t.tbl), false, true, '')
  end as x
) q
order by t.grp, total_mb desc nulls last;
