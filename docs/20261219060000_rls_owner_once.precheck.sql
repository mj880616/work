-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 모두 예. recent migrations는 기록만. policy … 줄은 운영의 지금 정책 식이 저장소가 아는 식과 글자까지 같은지다.
-- expect: recent migrations = 기록
select 'new migration absent' as item, case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261219060000') then '예' else '아니오' end as value
union all select 'new helpers absent', case when not exists (select 1 from pg_proc where pronamespace = 'private'::regnamespace and proname in ('app_my_owner_workspaces', 'app_my_feature_workspaces')) then '예' else '아니오' end
union all select 'old helpers unchanged', case when (select count(*) from pg_proc where prosecdef and provolatile = 's' and (
         oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and md5(prosrc) = 'a46d5763112597f5fec472473a225ec0'
         or oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and md5(prosrc) = '8b3e9f624615470cc648fc4e9c8a286a')) = 2 then '예' else '아니오' end
union all select 'RLS on for 12 tables', case when (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity and relname in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')) = 12 then '예' else '아니오' end
union all select 'no other policy on these tables', case when (select count(*) from pg_policies where schemaname = 'public' and tablename in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')) = 16 then '예' else '아니오' end
union all select 'policy '||e.t||' '||e.n, case when exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = e.t and p.policyname = e.n and p.cmd = e.c and p.permissive = e.k
           and p.roles = array['authenticated']::name[] and md5(p.qual) = e.q and coalesce(md5(p.with_check), 'none') = e.w) then '예' else '아니오' end
  from (values
    ('app_tg_day_senders','tg_day_senders_owner_read','SELECT','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','none'),
    ('app_tg_day_senders','op_feature_read','SELECT','RESTRICTIVE','ac9cc21fd5e85467a72d04f16c0c5e37','none'),
    ('app_tg_senders','tg_senders_owner_read','SELECT','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','none'),
    ('app_tg_senders','op_feature_read','SELECT','RESTRICTIVE','ac9cc21fd5e85467a72d04f16c0c5e37','none'),
    ('app_feed_items','feed_items_owner_all','ALL','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','4f8aa758499fb5427fde61dec83cd0d1'),
    ('app_feed_items','op_feature_read','SELECT','RESTRICTIVE','5332ba803a8764e8b94a7dc0b95c8ba1','none'),
    ('app_feed_room_days','feed_room_days_owner_read','SELECT','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','none'),
    ('app_feed_room_days','op_feature_read','SELECT','RESTRICTIVE','ac9cc21fd5e85467a72d04f16c0c5e37','none'),
    ('app_feed_bodies','feed_bodies_owner_select','SELECT','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','none'),
    ('app_news_items','news_items_owner_all','ALL','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','4f8aa758499fb5427fde61dec83cd0d1'),
    ('app_cloud_items','cloud_items_owner_read','SELECT','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','none'),
    ('app_photo_words','photo_words_owner_all','ALL','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','4f8aa758499fb5427fde61dec83cd0d1'),
    ('app_photo_alikes','photo_alikes_owner_all','ALL','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','4f8aa758499fb5427fde61dec83cd0d1'),
    ('app_photo_looks','photo_looks_owner_all','ALL','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','4f8aa758499fb5427fde61dec83cd0d1'),
    ('app_outside_posts','outside_posts_owner_select','SELECT','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','none'),
    ('app_outside_sentences','outside_sentences_owner_select','SELECT','PERMISSIVE','4f8aa758499fb5427fde61dec83cd0d1','none')) as e(t, n, c, k, q, w)
union all select 'recent migrations', (select string_agg(version||':'||name, ' / ' order by version desc) from (select version, name from supabase_migrations.schema_migrations order by version desc limit 3) r);
