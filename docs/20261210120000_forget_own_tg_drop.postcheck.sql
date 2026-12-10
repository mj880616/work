-- SELECT only. Run after apply. 개수만 나온다.
-- 적용 뒤 기대: 기록 예, 남은 옮길 수 0, 옮긴 수 = 사전 확인의 수.
-- expect: migration recorded = 예
-- expect: news lines moved = 기록
-- expect: ask lines moved = 기록
-- expect: news lines left = 0
-- expect: ask lines left = 0
select 'migration recorded' as item,case when exists(select 1 from supabase_migrations.schema_migrations where version='20261210120000' and name='forget_own_tg_drop') then '예' else '아니오' end as value
union all select 'news lines moved',(select count(*)::text from public.app_journal_memorable where decided_at=timestamptz '2026-12-10 12:00:00+09' and status='dropped')
union all select 'ask lines moved',(select count(*)::text from public.app_todo_candidates where decided_at=timestamptz '2026-12-10 12:00:00+09' and status='dismissed')
union all select 'news lines left',(with lab as (
    select m.id,f.workspace_id,f.room_key,f.day,x.l[1] as label from public.app_journal_memorable m
      join public.app_feed_items f on f.id=m.feed_item_id and f.workspace_id=m.workspace_id and f.source='telegram'
      cross join lateral regexp_matches(coalesce(f.raw_text,''),'^\d{2}:\d{2} ([A-Z]{1,3})(?: \(전달\))?:','gn') as x(l)
     where m.status='suggested' and m.source='telegram')
  select count(*)::text from (select lab.id,bool_and(exists(select 1 from public.app_tg_day_senders d join public.app_tg_senders s on s.id=d.sender_id and s.workspace_id=d.workspace_id and s.is_self
     where d.workspace_id=lab.workspace_id and d.room_key=lab.room_key and d.day=lab.day and d.label=lab.label)) as all_mine from lab group by lab.id) j where j.all_mine)
union all select 'ask lines left',(select count(*)::text from public.app_todo_candidates c where c.status='open' and c.source_kind='telegram' and c.ask_from is not null
  and exists(select 1 from public.app_tg_senders s where s.workspace_id=c.workspace_id and s.is_self and s.sender_key=c.ask_from));
