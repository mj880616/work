-- SELECT only. 적용 뒤 기대: 모두 예. 되돌린 뒤 기대: migration recorded·new helpers·policy … 줄은 아니오, 나머지는 예.
select 'migration recorded' as item, case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261219060000' and name = 'rls_owner_once') then '예' else '아니오' end as value
union all select 'new helpers as written', case when (select count(*) from pg_proc where prosecdef and provolatile = 's' and proretset and proconfig = array['search_path=""'] and (
         oid = to_regprocedure('private.app_my_owner_workspaces()') and md5(prosrc) = 'e3864a38fb0de57cb2dccd1ec6069095'
         or oid = to_regprocedure('private.app_my_feature_workspaces(text)') and md5(prosrc) = '6413f981d34593986898f8941d495b69')) = 2 then '예' else '아니오' end
union all select 'new helpers run like the old ones', case when coalesce(has_function_privilege('authenticated', to_regprocedure('private.app_my_owner_workspaces()'), 'execute')
  and has_function_privilege('authenticated', to_regprocedure('private.app_my_feature_workspaces(text)'), 'execute')
  and has_function_privilege('service_role', to_regprocedure('private.app_my_owner_workspaces()'), 'execute')
  and not has_function_privilege('service_role', to_regprocedure('private.app_my_feature_workspaces(text)'), 'execute')
  and not has_function_privilege('anon', to_regprocedure('private.app_my_owner_workspaces()'), 'execute')
  and not has_function_privilege('anon', to_regprocedure('private.app_my_feature_workspaces(text)'), 'execute'), false) then '예' else '아니오' end
union all select 'old helpers unchanged', case when (select count(*) from pg_proc where prosecdef and provolatile = 's' and (
         oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and md5(prosrc) = 'a46d5763112597f5fec472473a225ec0'
         or oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and md5(prosrc) = '8b3e9f624615470cc648fc4e9c8a286a')) = 2 then '예' else '아니오' end
union all select 'RLS on for 12 tables', case when (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity and relname in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')) = 12 then '예' else '아니오' end
union all select 'no other policy on these tables', case when (select count(*) from pg_policies where schemaname = 'public' and tablename in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')) = 16 then '예' else '아니오' end
union all select 'policy '||e.t||' '||e.n, case when exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = e.t and p.policyname = e.n and p.cmd = e.c and p.permissive = e.k
           and p.roles = array['authenticated']::name[] and md5(p.qual) = e.q and coalesce(md5(p.with_check), 'none') = e.w) then '예' else '아니오' end
  from (values
    ('app_tg_day_senders','tg_day_senders_owner_read','SELECT','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','none'),
    ('app_tg_day_senders','op_feature_read','SELECT','RESTRICTIVE','e9e313d93d3f8beae9472f5f69e67c80','none'),
    ('app_tg_senders','tg_senders_owner_read','SELECT','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','none'),
    ('app_tg_senders','op_feature_read','SELECT','RESTRICTIVE','e9e313d93d3f8beae9472f5f69e67c80','none'),
    ('app_feed_items','feed_items_owner_all','ALL','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','7bf134c22cbbe0a416559e9351327575'),
    ('app_feed_items','op_feature_read','SELECT','RESTRICTIVE','f431a383fde77eb284d0348b68f78fff','none'),
    ('app_feed_room_days','feed_room_days_owner_read','SELECT','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','none'),
    ('app_feed_room_days','op_feature_read','SELECT','RESTRICTIVE','e9e313d93d3f8beae9472f5f69e67c80','none'),
    ('app_feed_bodies','feed_bodies_owner_select','SELECT','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','none'),
    ('app_news_items','news_items_owner_all','ALL','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','7bf134c22cbbe0a416559e9351327575'),
    ('app_cloud_items','cloud_items_owner_read','SELECT','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','none'),
    ('app_photo_words','photo_words_owner_all','ALL','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','7bf134c22cbbe0a416559e9351327575'),
    ('app_photo_alikes','photo_alikes_owner_all','ALL','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','7bf134c22cbbe0a416559e9351327575'),
    ('app_photo_looks','photo_looks_owner_all','ALL','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','7bf134c22cbbe0a416559e9351327575'),
    ('app_outside_posts','outside_posts_owner_select','SELECT','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','none'),
    ('app_outside_sentences','outside_sentences_owner_select','SELECT','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','none')) as e(t, n, c, k, q, w);
