-- SELECT only. Save before apply. pg_catalog와 migration 기록만 읽고 행 값은 읽지 않는다.
select 'policy' as kind, p.tablename||'.'||p.policyname as name, p.permissive||' '||p.cmd||' '||array_to_string(p.roles, ',')||' using '||coalesce(p.qual, 'none')||' check '||coalesce(p.with_check, 'none') as definition
  from pg_policies p where p.schemaname = 'public' and p.tablename in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')
union all select 'table ACL', c.relname::text, c.relrowsecurity::text||':'||c.relforcerowsecurity::text||':'||coalesce(c.relacl::text, 'none')
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')
union all select 'function', p.proname::text, md5(p.prosrc)||':'||p.prosecdef::text||':'||p.provolatile::text||':'||coalesce(array_to_string(p.proconfig, ','), 'none')||':'||coalesce(p.proacl::text, 'none')
  from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('app_is_workspace_owner', 'app_workspace_has_feature', 'app_my_owner_workspaces', 'app_my_feature_workspaces')
union all select 'history', version, name from supabase_migrations.schema_migrations where version = '20261219060000'
order by 1, 2;
