-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록, 기록·노트의 개수만 읽는다(행 값 없음, 설계 6절 건수 SQL).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수·recent migrations는 기록만.
-- expect: org notes to make = 기록
-- expect: org lines = 기록
-- expect: linked update lines = 기록
-- expect: report notes to make = 기록
-- expect: series notes upper bound = 기록
-- expect: record notes now = 기록
-- expect: pending now = 기록
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261210210000') then '예' else '아니오' end as value
union all select 'linked record mirror recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261210200000' and name='record_notes_linked') then '예' else '아니오' end
union all select 'backfill table, function and trigger absent',case when to_regclass('public.app_record_note_backfill_runs') is null
  and to_regprocedure('private.app_record_note_backfill()') is null and not exists(select 1 from pg_trigger where tgname='app_record_note_backfill_run') then '예' else '아니오' end
union all select 'mirror function and pending table present',case when to_regprocedure('private.app_record_note_sync(text,uuid)') is not null
  and to_regclass('public.app_record_note_pending') is not null then '예' else '아니오' end
union all select 'mirror and guard triggers on',case when (select count(*) from pg_trigger where tgname in ('app_record_note_updates_ins','app_record_note_updates_upd','app_record_note_meeting',
  'app_record_note_links_ins','app_record_note_linked_note','app_record_note_guard') and tgenabled='O')=6 then '예' else '아니오' end
union all select 'five tables RLS on',case when (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.app_notes'),to_regclass('public.app_suborganization_updates'),
  to_regclass('public.app_suborganizations'),to_regclass('public.app_meetings'),to_regclass('public.app_record_links')))=5 then '예' else '아니오' end
union all select 'org notes to make',(select count(*)::text from public.app_suborganizations o where o.deleted_at is null
  and (exists(select 1 from public.app_suborganization_updates u where u.organization_id=o.id and u.deleted_at is null)
    or exists(select 1 from public.app_record_links l join public.app_notes b on b.id=l.note_id where l.organization_id=o.id and l.status='confirmed'
      and l.google_task_id is null and b.kind='basket' and b.deleted_at is null)))
union all select 'org lines',(select count(*)::text from public.app_suborganization_updates u where u.deleted_at is null)
union all select 'linked update lines',(select count(*)::text from public.app_record_links l join public.app_notes b on b.id=l.note_id
  where l.organization_id is not null and l.status='confirmed' and l.google_task_id is null and b.kind='basket' and b.deleted_at is null)
union all select 'report notes to make',(select count(*)::text from public.app_meetings m where m.deleted_at is null)
union all select 'series notes upper bound',(select count(distinct (m.workspace_id,m.series_name))::text from public.app_meetings m where m.deleted_at is null and nullif(btrim(m.series_name),'') is not null)
union all select 'record notes now',(select count(*)::text from public.app_notes n where n.record_kind is not null)
union all select 'pending now',(select count(*)::text from public.app_record_note_pending)
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
