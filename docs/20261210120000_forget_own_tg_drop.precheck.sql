-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). 글·이름은 읽어 보이지 않고 개수만 나온다.
-- 적용 전 기대: 앞 세 줄 예, 옮길 수는 숫자(0이면 '나' 표시가 아직 없다는 뜻 — 수집기 '나' 표시가 들어온 뒤 적용).
-- expect: news lines to drop = 기록
-- expect: ask lines to dismiss = 기록
-- expect: self-marked people = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261210120000') then '예' else '아니오' end as value
union all select 'tables present',case when to_regclass('public.app_journal_memorable') is not null and to_regclass('public.app_todo_candidates') is not null
  and to_regclass('public.app_tg_day_senders') is not null and to_regclass('public.app_tg_senders') is not null then '예' else '아니오' end
union all select 'mark time unused',case when not exists(select 1 from public.app_journal_memorable where decided_at=timestamptz '2026-12-10 12:00:00+09')
  and not exists(select 1 from public.app_todo_candidates where decided_at=timestamptz '2026-12-10 12:00:00+09') then '예' else '아니오' end
union all select 'news lines to drop',(with lab as (
    select m.id,f.workspace_id,f.room_key,f.day,x.l[1] as label from public.app_journal_memorable m
      join public.app_feed_items f on f.id=m.feed_item_id and f.workspace_id=m.workspace_id and f.source='telegram'
      cross join lateral regexp_matches(coalesce(f.raw_text,''),'^\d{2}:\d{2} ([A-Z]{1,3})(?: \(전달\))?:','gn') as x(l)
     where m.status='suggested' and m.source='telegram')
  select count(*)::text from (select lab.id,bool_and(exists(select 1 from public.app_tg_day_senders d join public.app_tg_senders s on s.id=d.sender_id and s.workspace_id=d.workspace_id and s.is_self
     where d.workspace_id=lab.workspace_id and d.room_key=lab.room_key and d.day=lab.day and d.label=lab.label)) as all_mine from lab group by lab.id) j where j.all_mine)
union all select 'ask lines to dismiss',(select count(*)::text from public.app_todo_candidates c where c.status='open' and c.source_kind='telegram' and c.ask_from is not null
  and exists(select 1 from public.app_tg_senders s where s.workspace_id=c.workspace_id and s.is_self and s.sender_key=c.ask_from))
union all select 'self-marked people',(select count(*)::text from public.app_tg_senders where is_self);
