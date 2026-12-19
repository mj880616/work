begin;
-- 큰 표 읽기 빠르게(RLS-주인확인한번): 정책이 '내 작업공간인가'·'기능 허용인가'를 줄마다 부르던 것을 질의마다 한 번만 확인하게 바꾼다.
--   - 새 함수 둘(private, 읽기만): 지금 로그인한 사람이 owner인 작업공간들 / 그중 그 기능이 허용된 작업공간들. 조건은 기존 확인 함수 둘과 같다.
--   - 표 12개의 정책 16개: 이름·명령·대상 역할·permissive/restrictive 그대로, 식만 같은 뜻으로 교체한다.
--     workspace_id = any (array(select private.<함수>())) — 바깥 칸을 참조하지 않아 질의마다 한 번(InitPlan)만 돌고, 작업공간 색인도 쓸 수 있다.
--   - app_feed_items의 op_feature_read: source가 call이면 calls, telegram이면 telegram 허용이 있어야 보이고 그 밖의 source는 안 보인다(앞과 같음).
-- 안 하는 것: 기존 함수 둘·표·칸·색인·표 권한·RLS 켜짐·자료 변경, anon·PUBLIC 권한, 다른 표의 정책, rtw_* 객체.
-- 운영의 지금 정책 식·함수 본문이 아래 해시와 하나라도 다르면 아무것도 바꾸지 않고 멈춘다.
-- 짝: docs/20261219060000_rls_owner_once.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261219060000')
     or exists (select 1 from pg_proc where pronamespace = 'private'::regnamespace and proname in ('app_my_owner_workspaces', 'app_my_feature_workspaces'))
     or (select count(*) from pg_proc where prosecdef and provolatile = 's' and (
         oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and md5(prosrc) = 'a46d5763112597f5fec472473a225ec0'
         or oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and md5(prosrc) = '8b3e9f624615470cc648fc4e9c8a286a')) <> 2
     or (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity and relname in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')) <> 12
     or (select count(*) from pg_policies where schemaname = 'public' and tablename in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')) <> 16
     or (select count(*) from (values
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
    raise exception 'RLS_OWNER_ONCE_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create function private.app_my_owner_workspaces()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select wm.workspace_id
    from public.app_workspace_members wm
   where wm.user_id = (select auth.uid())
     and wm.role = 'owner'
$$;

create function private.app_my_feature_workspaces(p_feature text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select f.workspace_id
    from public.app_operator_features f
   where f.feature = p_feature
     and f.workspace_id in (select private.app_my_owner_workspaces())
$$;

-- 실행권은 기존 짝 함수와 같게: 앞 함수 = app_is_workspace_owner(authenticated·service_role), 뒤 함수 = app_workspace_has_feature(authenticated만).
revoke all on function private.app_my_owner_workspaces() from public, anon, authenticated, service_role;
revoke all on function private.app_my_feature_workspaces(text) from public, anon, authenticated, service_role;
grant execute on function private.app_my_owner_workspaces() to authenticated, service_role;
grant execute on function private.app_my_feature_workspaces(text) to authenticated;

drop policy tg_day_senders_owner_read on public.app_tg_day_senders;
create policy tg_day_senders_owner_read on public.app_tg_day_senders for select to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy op_feature_read on public.app_tg_day_senders;
create policy op_feature_read on public.app_tg_day_senders as restrictive for select to authenticated
  using (workspace_id = any (array(select private.app_my_feature_workspaces('telegram'))));
drop policy tg_senders_owner_read on public.app_tg_senders;
create policy tg_senders_owner_read on public.app_tg_senders for select to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy op_feature_read on public.app_tg_senders;
create policy op_feature_read on public.app_tg_senders as restrictive for select to authenticated
  using (workspace_id = any (array(select private.app_my_feature_workspaces('telegram'))));
drop policy feed_items_owner_all on public.app_feed_items;
create policy feed_items_owner_all on public.app_feed_items for all to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())))
  with check (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy op_feature_read on public.app_feed_items;
create policy op_feature_read on public.app_feed_items as restrictive for select to authenticated
  using ((source = 'call' and workspace_id = any (array(select private.app_my_feature_workspaces('calls'))))
    or (source = 'telegram' and workspace_id = any (array(select private.app_my_feature_workspaces('telegram')))));
drop policy feed_room_days_owner_read on public.app_feed_room_days;
create policy feed_room_days_owner_read on public.app_feed_room_days for select to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy op_feature_read on public.app_feed_room_days;
create policy op_feature_read on public.app_feed_room_days as restrictive for select to authenticated
  using (workspace_id = any (array(select private.app_my_feature_workspaces('telegram'))));
drop policy feed_bodies_owner_select on public.app_feed_bodies;
create policy feed_bodies_owner_select on public.app_feed_bodies for select to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy news_items_owner_all on public.app_news_items;
create policy news_items_owner_all on public.app_news_items for all to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())))
  with check (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy cloud_items_owner_read on public.app_cloud_items;
create policy cloud_items_owner_read on public.app_cloud_items for select to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy photo_words_owner_all on public.app_photo_words;
create policy photo_words_owner_all on public.app_photo_words for all to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())))
  with check (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy photo_alikes_owner_all on public.app_photo_alikes;
create policy photo_alikes_owner_all on public.app_photo_alikes for all to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())))
  with check (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy photo_looks_owner_all on public.app_photo_looks;
create policy photo_looks_owner_all on public.app_photo_looks for all to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())))
  with check (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy outside_posts_owner_select on public.app_outside_posts;
create policy outside_posts_owner_select on public.app_outside_posts for select to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())));
drop policy outside_sentences_owner_select on public.app_outside_sentences;
create policy outside_sentences_owner_select on public.app_outside_sentences for select to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())));

-- 사후 확인(하나라도 다르면 전체 취소)
do $$
begin
  if (select count(*) from pg_proc where prosecdef and provolatile = 's' and (
         oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and md5(prosrc) = 'a46d5763112597f5fec472473a225ec0'
         or oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and md5(prosrc) = '8b3e9f624615470cc648fc4e9c8a286a')) <> 2
     or (select count(*) from pg_proc where prosecdef and provolatile = 's' and proretset and proconfig = array['search_path=""'] and (
         oid = to_regprocedure('private.app_my_owner_workspaces()') and md5(prosrc) = 'e3864a38fb0de57cb2dccd1ec6069095'
         or oid = to_regprocedure('private.app_my_feature_workspaces(text)') and md5(prosrc) = '6413f981d34593986898f8941d495b69')) <> 2
     or not (has_function_privilege('authenticated', to_regprocedure('private.app_my_owner_workspaces()'), 'execute')
  and has_function_privilege('authenticated', to_regprocedure('private.app_my_feature_workspaces(text)'), 'execute')
  and has_function_privilege('service_role', to_regprocedure('private.app_my_owner_workspaces()'), 'execute')
  and not has_function_privilege('service_role', to_regprocedure('private.app_my_feature_workspaces(text)'), 'execute')
  and not has_function_privilege('anon', to_regprocedure('private.app_my_owner_workspaces()'), 'execute')
  and not has_function_privilege('anon', to_regprocedure('private.app_my_feature_workspaces(text)'), 'execute'))
     or (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity and relname in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')) <> 12
     or (select count(*) from pg_policies where schemaname = 'public' and tablename in ('app_tg_day_senders','app_tg_senders','app_feed_items','app_feed_room_days','app_feed_bodies','app_news_items','app_cloud_items','app_photo_words','app_photo_alikes','app_photo_looks','app_outside_posts','app_outside_sentences')) <> 16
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
    raise exception 'RLS_OWNER_ONCE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261219060000', 'rls_owner_once', array['two private read-only helpers (owner workspaces of the caller, those with a feature) and 16 policies on 12 tables recreated with the same name, command, role and kind so the owner or feature check runs once per query; no table, column, table grant, RLS switch or row change']);
commit;
