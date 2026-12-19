begin;
-- 20261219060000_rls_owner_once 되돌리기(SQL Editor 새 창에서 통째로). 정책 16개를 원래 식으로 되살리고 새 함수 둘을 지운다. 자료·표·권한은 건드리지 않는다.
-- 뒤에 만든 다른 정책이 새 함수를 쓰고 있으면 함수 지우기에서 멈추고 전부 취소된다(그 정책부터 되돌린다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261219060000' and name = 'rls_owner_once') <> 1
     or (select count(*) from pg_proc where prosecdef and provolatile = 's' and (
         oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and md5(prosrc) = 'a46d5763112597f5fec472473a225ec0'
         or oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and md5(prosrc) = '8b3e9f624615470cc648fc4e9c8a286a')) <> 2
     or (select count(*) from (values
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
         ('app_outside_sentences','outside_sentences_owner_select','SELECT','PERMISSIVE','7bf134c22cbbe0a416559e9351327575','none')) as e(t, n, c, k, q, w)
       join pg_policies p on p.schemaname = 'public' and p.tablename = e.t and p.policyname = e.n and p.cmd = e.c and p.permissive = e.k
           and p.roles = array['authenticated']::name[] and md5(p.qual) = e.q and coalesce(md5(p.with_check), 'none') = e.w) <> 16 then
    raise exception 'RLS_OWNER_ONCE_ROLLBACK_BLOCKED; stop';
  end if;
end
$$;

drop policy tg_day_senders_owner_read on public.app_tg_day_senders;
create policy tg_day_senders_owner_read on public.app_tg_day_senders for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
drop policy op_feature_read on public.app_tg_day_senders;
create policy op_feature_read on public.app_tg_day_senders as restrictive for select to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'telegram'));
drop policy tg_senders_owner_read on public.app_tg_senders;
create policy tg_senders_owner_read on public.app_tg_senders for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
drop policy op_feature_read on public.app_tg_senders;
create policy op_feature_read on public.app_tg_senders as restrictive for select to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'telegram'));
drop policy feed_items_owner_all on public.app_feed_items;
create policy feed_items_owner_all on public.app_feed_items for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
drop policy op_feature_read on public.app_feed_items;
create policy op_feature_read on public.app_feed_items as restrictive for select to authenticated
  using (private.app_workspace_has_feature(workspace_id,
    case source when 'call' then 'calls' when 'telegram' then 'telegram' else null end));
drop policy feed_room_days_owner_read on public.app_feed_room_days;
create policy feed_room_days_owner_read on public.app_feed_room_days for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
drop policy op_feature_read on public.app_feed_room_days;
create policy op_feature_read on public.app_feed_room_days as restrictive for select to authenticated
  using (private.app_workspace_has_feature(workspace_id, 'telegram'));
drop policy feed_bodies_owner_select on public.app_feed_bodies;
create policy feed_bodies_owner_select on public.app_feed_bodies for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
drop policy news_items_owner_all on public.app_news_items;
create policy news_items_owner_all on public.app_news_items for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
drop policy cloud_items_owner_read on public.app_cloud_items;
create policy cloud_items_owner_read on public.app_cloud_items for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
drop policy photo_words_owner_all on public.app_photo_words;
create policy photo_words_owner_all on public.app_photo_words for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
drop policy photo_alikes_owner_all on public.app_photo_alikes;
create policy photo_alikes_owner_all on public.app_photo_alikes for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
drop policy photo_looks_owner_all on public.app_photo_looks;
create policy photo_looks_owner_all on public.app_photo_looks for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
drop policy outside_posts_owner_select on public.app_outside_posts;
create policy outside_posts_owner_select on public.app_outside_posts for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));
drop policy outside_sentences_owner_select on public.app_outside_sentences;
create policy outside_sentences_owner_select on public.app_outside_sentences for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));

drop function private.app_my_feature_workspaces(text);
drop function private.app_my_owner_workspaces();

do $$
begin
  if (select count(*) from (values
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
       join pg_policies p on p.schemaname = 'public' and p.tablename = e.t and p.policyname = e.n and p.cmd = e.c and p.permissive = e.k
           and p.roles = array['authenticated']::name[] and md5(p.qual) = e.q and coalesce(md5(p.with_check), 'none') = e.w) <> 16 then
    raise exception 'RLS_OWNER_ONCE_ROLLBACK_CHECK_FAILED; stop';
  end if;
end
$$;

delete from supabase_migrations.schema_migrations where version = '20261219060000' and name = 'rls_owner_once';
commit;
