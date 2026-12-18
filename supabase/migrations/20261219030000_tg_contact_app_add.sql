begin;
-- TGSEND2 주소록 [+ 사람](요청 #4636, 설계 docs/design/tg-send-2.md 3.5절): WORK ON+ 화면에서 텔레그램 사람을 찾아 주소록에 넣는 길.
--   1) public.app_tg_app_find_open(uuid)          — Edge(서버 키)만. 일반 로그인을 확인한 사용자의 작업공간·연결 세션. 1시간 60번까지.
--   2) public.app_tg_app_candidates_put(uuid,jsonb) — Edge(서버 키)만. 찾은 사람 10명까지를 기존 후보 표(60분 뒤 지움)에 넣음.
--   3) public.app_tg_contact_app_add(text)        — 일반 로그인 주인만(위임 열쇠 거절). 60분 안 후보에서 고른 사람 하나를 주소록에. 사람이 화면에서 직접 고른 줄이라 24시간 '새 줄'이 아니다(설계 2.3).
-- 안 하는 것: 표·칸·정책·RLS·표 권한·트리거·자료 변경, 기존 함수 교체, anon·PUBLIC 권한, Claude(위임 열쇠) 길의 24시간 규칙, rtw_* 객체.
-- 짝: docs/20261219030000_tg_contact_app_add.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261219030000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261217140000' and name = 'tg_send_2_db') <> 1
     or to_regclass('public.app_tg_contacts') is null or to_regclass('public.app_tg_send_candidates') is null or to_regclass('public.app_tg_send_sessions') is null
     or to_regprocedure('private.app_tg_send_user_ws(uuid)') is null or to_regprocedure('private.app_tg_send_my_ws()') is null
     or to_regprocedure('private.app_tg_send_ready(uuid,boolean)') is null
     or to_regprocedure('public.app_tg_app_find_open(uuid)') is not null or to_regprocedure('public.app_tg_app_candidates_put(uuid,jsonb)') is not null
     or to_regprocedure('public.app_tg_contact_app_add(text)') is not null then
    raise exception 'TG_CONTACT_APP_ADD_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create function public.app_tg_app_find_open(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_user_ws(p_user);
  v_ct text;
begin
  if v_ws is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  select s.session_ct into v_ct from public.app_tg_send_sessions s where s.workspace_id = v_ws and s.status = 'connected';
  if v_ct is null then
    raise exception using errcode = 'PT403', message = 'TG_NOT_CONNECTED';
  end if;
  if (select pg_catalog.count(distinct c.find_id) from public.app_tg_send_candidates c
       where c.workspace_id = v_ws and c.found_at > pg_catalog.now() - interval '60 minutes') >= 60 then
    raise exception using errcode = 'PT429', message = 'RATE_LIMITED';
  end if;
  return pg_catalog.jsonb_build_object('workspace_id', v_ws, 'session_ct', v_ct);
end
$$;
revoke all on function public.app_tg_app_find_open(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_app_find_open(uuid) to service_role;

-- 후보 모양 검사는 app_tg_send_candidates_put과 같다(표 검사가 한 번 더 본다).
create function public.app_tg_app_candidates_put(p_user uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid := private.app_tg_send_user_ws(p_user);
  v_find uuid := pg_catalog.gen_random_uuid();
  v_n integer;
begin
  if v_ws is null then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  if pg_catalog.jsonb_typeof(p_rows) is distinct from 'array' or pg_catalog.jsonb_array_length(p_rows) > 10
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_rows) e
                 where pg_catalog.jsonb_typeof(e) <> 'object'
                    or exists (select 1 from pg_catalog.jsonb_object_keys(e) k where k not in ('user_id', 'access_hash', 'name', 'username', 'last_chat_on', 'is_contact'))
                    or pg_catalog.jsonb_typeof(e -> 'user_id') is distinct from 'string' or (e ->> 'user_id') !~ '^[1-9][0-9]{0,15}$'
                    or (e ? 'access_hash' and pg_catalog.jsonb_typeof(e -> 'access_hash') <> 'null'
                        and (pg_catalog.jsonb_typeof(e -> 'access_hash') <> 'string' or (e ->> 'access_hash') !~ '^-?[0-9]{1,19}$'))
                    or pg_catalog.jsonb_typeof(e -> 'name') is distinct from 'string'
                    or (e ? 'username' and pg_catalog.jsonb_typeof(e -> 'username') not in ('string', 'null'))
                    or (e ? 'last_chat_on' and pg_catalog.jsonb_typeof(e -> 'last_chat_on') <> 'null'
                        and (pg_catalog.jsonb_typeof(e -> 'last_chat_on') <> 'string' or (e ->> 'last_chat_on') !~ '^\d{4}-\d{2}-\d{2}$'))
                    or (e ? 'is_contact' and pg_catalog.jsonb_typeof(e -> 'is_contact') <> 'boolean')) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  delete from public.app_tg_send_candidates c where c.workspace_id = v_ws and c.found_at < pg_catalog.now() - interval '60 minutes';
  begin
    insert into public.app_tg_send_candidates(workspace_id, find_id, tg_user_id, access_hash, name, username, last_chat_on, is_contact)
    select v_ws, v_find, (e ->> 'user_id')::bigint, (e ->> 'access_hash')::numeric::bigint, pg_catalog.btrim(e ->> 'name'),
           nullif(e ->> 'username', ''), (e ->> 'last_chat_on')::date, coalesce((e ->> 'is_contact')::boolean, false)
      from pg_catalog.jsonb_array_elements(p_rows) e;
  exception when check_violation or unique_violation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end;
  get diagnostics v_n = row_count;
  return pg_catalog.jsonb_build_object('ok', true, 'count', v_n);
end
$$;
revoke all on function public.app_tg_app_candidates_put(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_app_candidates_put(uuid, jsonb) to service_role;

-- 화면 [+ 사람] 고르기: 찾은 지 60분 안의 후보만(아이디를 지어내면 거절). 휴지통에 있던 같은 사람은 되살린다(적어 둔 별칭·직책 그대로).
create function public.app_tg_contact_app_add(p_candidate text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_user bigint;
  v_cand public.app_tg_send_candidates%rowtype;
  v_old public.app_tg_contacts%rowtype;
  v_id uuid;
begin
  if (select auth.uid()) is null or coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ws := private.app_tg_send_my_ws();
  if v_ws is null or private.app_tg_send_ready(v_ws, false) <> 'ok' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  if p_candidate is null or p_candidate !~ '^[1-9][0-9]{0,15}$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_user := p_candidate::bigint;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_tg_contact_app_add:' || v_ws::text, 0));
  select c.* into v_cand from public.app_tg_send_candidates c
   where c.workspace_id = v_ws and c.tg_user_id = v_user and c.found_at > pg_catalog.now() - interval '60 minutes'
   order by c.found_at desc limit 1;
  if v_cand.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  select c.* into v_old from public.app_tg_contacts c where c.workspace_id = v_ws and c.peer_kind = 'user' and c.peer_id = v_user for update;
  if v_old.id is not null and v_old.deleted_at is null then
    raise exception using errcode = 'PT409', message = 'EXISTS';
  end if;
  if (select pg_catalog.count(*) from public.app_tg_contacts c where c.workspace_id = v_ws and c.deleted_at is null) >= 500 then
    raise exception using errcode = 'PT429', message = 'TOO_MANY';
  end if;
  if v_old.id is not null then
    update public.app_tg_contacts c
       set deleted_at = null, access_hash = v_cand.access_hash, tg_name = v_cand.name, tg_username = v_cand.username
     where c.id = v_old.id and c.workspace_id = v_ws
    returning c.id into v_id;
  else
    insert into public.app_tg_contacts(workspace_id, kind, name, peer_kind, peer_id, access_hash, tg_name, tg_username, created_via, trusted_at)
    values (v_ws, 'person', pg_catalog.btrim(pg_catalog.left(v_cand.name, 64)), 'user', v_user, v_cand.access_hash, v_cand.name, v_cand.username, 'app', pg_catalog.now())
    returning id into v_id;
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id);
end
$$;
revoke all on function public.app_tg_contact_app_add(text) from public, anon, service_role;
grant execute on function public.app_tg_contact_app_add(text) to authenticated;

-- 사후 확인: 어긋나면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc where oid in (to_regprocedure('public.app_tg_app_find_open(uuid)'), to_regprocedure('public.app_tg_app_candidates_put(uuid,jsonb)'), to_regprocedure('public.app_tg_contact_app_add(text)'))
        and prosecdef and proconfig = array['search_path=""']) <> 3
     or has_function_privilege('anon', 'public.app_tg_app_find_open(uuid)', 'execute') or has_function_privilege('authenticated', 'public.app_tg_app_find_open(uuid)', 'execute')
     or has_function_privilege('anon', 'public.app_tg_app_candidates_put(uuid,jsonb)', 'execute') or has_function_privilege('authenticated', 'public.app_tg_app_candidates_put(uuid,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.app_tg_contact_app_add(text)', 'execute') or has_function_privilege('service_role', 'public.app_tg_contact_app_add(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.app_tg_contact_app_add(text)', 'execute') then
    raise exception 'TG_CONTACT_APP_ADD_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261219030000', 'tg_contact_app_add', array['TGSEND2 address book add from the app screen: three new functions (find open and candidates put for service_role only, contact add for the signed-in owner only, delegated tokens refused); no table, column, policy, grant on tables, trigger or row change']);
commit;
