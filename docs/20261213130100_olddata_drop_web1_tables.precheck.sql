-- SELECT only. SQL Editor에서 적용 전에 실행해 캡처한다. 카탈로그·cron 예약 표·migration 기록·표 크기·줄 수만 읽는다(줄 내용은 읽지 않음).
-- 대상: public.main_project_archive_state, public.main_upcoming_events (표마다 아래 항목이 한 벌씩 나온다)
-- expect: new migration absent = 예
-- expect: blockers (rows = dependents) = 0 (표마다)
-- expect: backup name free = 예 (표마다)
-- 표 자신의 정책·트리거·색인은 '의존'으로 세지 않는다(허용 정책만 세는 함정 #4361 — 표 자신의 정책 수에 기대지 않음). 세는 것: 다른 표의 외래 키·뷰·다른 표 정책·함수 본문·cron 명령·상속·발행·표의 트리거.
select 'new migration absent' as item, 'all' as target, case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261213130100') then '예' else '아니오' end as value
union all
select k.item, t.t, k.value from (values ('main_project_archive_state'), ('main_upcoming_events')) as t(t)
cross join lateral (
  select to_regclass('public.' || t.t) as oid
) c
cross join lateral (values
  ('table present', case when c.oid is not null then '예' else '아니오(없으면 건너뜀)' end),
  ('rows', case when c.oid is not null then (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t.t), false, true, '')))[1]::text else '-' end),
  ('size', case when c.oid is not null then pg_size_pretty(pg_total_relation_size(c.oid)) else '-' end),
  ('own policies (not counted)', case when c.oid is not null then (select count(*) from pg_policy where polrelid = c.oid)::text else '-' end),
  ('blockers fk', case when c.oid is not null then (select count(*) from pg_constraint k where k.confrelid = c.oid)::text else '-' end),
  ('blockers views', case when c.oid is not null then (select count(*) from pg_depend d join pg_rewrite r on r.oid = d.objid
      where d.classid = 'pg_rewrite'::regclass and d.refobjid = c.oid and r.ev_class <> c.oid)::text else '-' end),
  ('blockers other-table policies', case when c.oid is not null then (select count(*) from pg_depend d join pg_policy p on p.oid = d.objid
      where d.classid = 'pg_policy'::regclass and d.refobjid = c.oid and p.polrelid <> c.oid)::text else '-' end),
  ('blockers function bodies', case when c.oid is not null then (select count(*) from pg_proc f join pg_namespace n on n.oid = f.pronamespace
      where n.nspname !~ '^(pg_|information_schema$)' and f.prokind in ('f', 'p') and f.prosrc like '%' || t.t || '%')::text else '-' end),
  ('blockers inherit', case when c.oid is not null then (select count(*) from pg_inherits i where i.inhparent = c.oid or i.inhrelid = c.oid)::text else '-' end),
  ('blockers publication', case when c.oid is not null then (select count(*) from pg_publication_rel pr where pr.prrelid = c.oid)::text else '-' end),
  ('blockers triggers', case when c.oid is not null then (select count(*) from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal)::text else '-' end),
  ('blockers cron commands', case when to_regclass('cron.job') is not null then (select count(*) from cron.job j where j.command like '%' || t.t || '%')::text else '-' end),
  ('backup name free', case when to_regclass('ops_backup."20261213130100_' || t.t || '_1"') is null then '예' else '아니오' end)
) as k(item, value);
