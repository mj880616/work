begin;
-- FOLDSORT2(2026-12-15 사용자 결정: 업무 자료 폴더 '이름 순으로 정리'에 파일·노트도 넣는다 — 정리 = 순서를 저장하는 쪽).
-- 무엇:
--  1) public.app_library_folders에 칸 1개: item_sort text null, 검사 app_library_folders_item_sort_check = null 또는 'manual'.
--     null = 그 폴더 바로 안 파일·노트를 지금처럼 날짜 최신순으로 보인다(기존 줄은 모두 null로 시작 — 화면이 갑자기 바뀌지 않음).
--     'manual' = 저장한 순서(아래 2)대로 보인다. 순서 값이 없는 줄(정리한 뒤 새로 들어온 것)은 맨 위에 날짜 최신순.
--  2) public.app_library_folder_items에 칸 1개: sort_order bigint null(그 폴더 안 파일 순서 값, 작을수록 위). 기존 줄은 null.
--     노트의 순서 값은 지금처럼 노트 행 metadata.order(노트 화면 '내가 정한 순서'와 같은 칸, DB 변경 없음)다.
--  3) 트리거 1개(SECURITY INVOKER, 빈 search_path, 실행권 전부 회수): 연결 줄을 넣거나 폴더(folder_id)가 바뀌면 sort_order를 비운다
--     (다른 폴더의 순서 값을 들고 가지 않게 — 새로 들어온 파일은 '값 없음' = 맨 위).
--  4) 새 함수 1개(SECURITY DEFINER, 빈 search_path, PUBLIC·anon·service_role 실행권 없음, authenticated만):
--     public.app_library_folder_order(p_id uuid, p_manual boolean, p_items jsonb) -> jsonb {ok, id, item_sort, updated}
--     - 그 폴더의 작업공간을 서버가 폴더 줄에서 읽고(휴지통 폴더 제외) private.app_is_workspace_owner(그 작업공간)이 참일 때만 쓴다.
--       폴더가 없거나 내 것이 아니면 거절(LIBRARY_FOLDER_ORDER_FORBIDDEN, 둘을 구분해 알려 주지 않음).
--     - item_sort를 p_manual에 맞추고(참 = 'manual', 거짓 = null), p_items [{document_id, sort_order(정수 또는 null)}] 중
--       '지금 그 폴더에 든' 연결 줄의 sort_order만 바꾼다(다른 폴더·다른 작업공간 줄은 건드리지 않음). 5000줄까지, 같은 자료 두 번 금지,
--       순서 값은 절댓값 1e12 이하 정수(노트 순서 값과 같은 범위). 모양이 다르면 거절(LIBRARY_FOLDER_ORDER_ARGS).
-- 안 하는 것: 기존 정책·표 권한·기존 트리거·함수 변경, 기존 줄 내용 변경, anon·PUBLIC 권한, RLS 약화, rtw_* 객체.
-- 새 칸 쓰기 권한은 주지 않는다(위 함수로만 바뀜). 읽기는 표 단위 select(authenticated)가 이미 있어 owner 정책으로만 읽힌다.
-- 짝: docs/20261215010000_library_folder_item_order.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261215010000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261126150000' and name = 'library_item_moved_at') <> 1
     or to_regclass('public.app_library_folders') is null
     or to_regclass('public.app_library_folder_items') is null
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_library_folders') and attname = 'item_sort' and not attisdropped)
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_library_folder_items') and attname = 'sort_order' and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_library_folders') and attname = 'deleted_at' and not attisdropped)
     or to_regprocedure('public.app_library_folder_order(uuid,boolean,jsonb)') is not null
     or to_regprocedure('private.app_library_folder_items_order_reset()') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_library_folders') and relrowsecurity)
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_library_folder_items') and relrowsecurity)
     or exists (select 1 from pg_class where oid in (to_regclass('public.app_library_folders'), to_regclass('public.app_library_folder_items'))
           and relacl::text ~ '(^|[{,])(anon)?=') then
    raise exception 'LIBRARY_FOLDER_ITEM_ORDER_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_library_folders add column item_sort text;
alter table public.app_library_folders add constraint app_library_folders_item_sort_check check (item_sort is null or item_sort = 'manual');
alter table public.app_library_folder_items add column sort_order bigint;

create function private.app_library_folder_items_order_reset()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $reset$
begin
  if tg_op = 'INSERT' or new.folder_id is distinct from old.folder_id then
    new.sort_order := null;
  end if;
  return new;
end
$reset$;
revoke all on function private.app_library_folder_items_order_reset() from public, anon, authenticated, service_role;

create trigger app_library_folder_items_order_reset
before insert or update of folder_id on public.app_library_folder_items
for each row execute function private.app_library_folder_items_order_reset();

create function public.app_library_folder_order(p_id uuid, p_manual boolean, p_items jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid;
  n integer := 0;
begin
  if p_id is null or p_manual is null or p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) > 5000
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_items) e
         where pg_catalog.jsonb_typeof(e) <> 'object'
            or pg_catalog.jsonb_typeof(e -> 'document_id') is distinct from 'string'
            or (e ->> 'document_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            or pg_catalog.jsonb_typeof(e -> 'sort_order') is null
            or pg_catalog.jsonb_typeof(e -> 'sort_order') not in ('number', 'null')
            or (pg_catalog.jsonb_typeof(e -> 'sort_order') = 'number'
                and ((e ->> 'sort_order')::numeric <> pg_catalog.trunc((e ->> 'sort_order')::numeric)
                     or pg_catalog.abs((e ->> 'sort_order')::numeric) > 1000000000000)))
     or (select count(distinct pg_catalog.lower(e ->> 'document_id')) from pg_catalog.jsonb_array_elements(p_items) e)
        <> pg_catalog.jsonb_array_length(p_items) then
    raise exception using errcode = '22023', message = 'LIBRARY_FOLDER_ORDER_ARGS';
  end if;
  select f.workspace_id into ws from public.app_library_folders f where f.id = p_id and f.deleted_at is null;
  if ws is null or not private.app_is_workspace_owner(ws) then
    raise exception using errcode = '42501', message = 'LIBRARY_FOLDER_ORDER_FORBIDDEN';
  end if;
  update public.app_library_folders f set item_sort = case when p_manual then 'manual' end
    where f.id = p_id and f.workspace_id = ws and f.item_sort is distinct from (case when p_manual then 'manual' end);
  with x as (
    select (e ->> 'document_id')::uuid as document_id, (e ->> 'sort_order')::bigint as sort_order
    from pg_catalog.jsonb_array_elements(p_items) e
  )
  update public.app_library_folder_items i set sort_order = x.sort_order
    from x
    where i.document_id = x.document_id and i.folder_id = p_id and i.workspace_id = ws
      and i.sort_order is distinct from x.sort_order;
  get diagnostics n = row_count;
  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'item_sort', case when p_manual then 'manual' end, 'updated', n);
end
$$;

revoke all on function public.app_library_folder_order(uuid, boolean, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_library_folder_order(uuid, boolean, jsonb) to authenticated;

do $$
begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.app_library_folders'::regclass and attname = 'item_sort' and not attisdropped
                   and atttypid = 'text'::regtype and not attnotnull)
     or not exists (select 1 from pg_attribute where attrelid = 'public.app_library_folder_items'::regclass and attname = 'sort_order' and not attisdropped
                   and atttypid = 'int8'::regtype and not attnotnull)
     or (select count(*) from pg_constraint where conrelid = 'public.app_library_folders'::regclass and conname = 'app_library_folders_item_sort_check' and contype = 'c' and convalidated) <> 1
     or (select count(*) from pg_trigger where tgrelid = 'public.app_library_folder_items'::regclass and tgname = 'app_library_folder_items_order_reset' and tgenabled = 'O') <> 1
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_library_folder_items_order_reset()')
         and not prosecdef and proconfig = array['search_path=""'])
     or has_function_privilege('authenticated', 'private.app_library_folder_items_order_reset()', 'execute')
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_library_folder_order(uuid,boolean,jsonb)')
         and prosecdef and proconfig = array['search_path=""'] and coalesce(proacl::text, '') !~ '(^|[{,])=')
     or not has_function_privilege('authenticated', 'public.app_library_folder_order(uuid,boolean,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.app_library_folder_order(uuid,boolean,jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.app_library_folder_order(uuid,boolean,jsonb)', 'execute')
     or has_any_column_privilege('anon', 'public.app_library_folders'::regclass, 'select,insert,update,references')
     or has_any_column_privilege('anon', 'public.app_library_folder_items'::regclass, 'select,insert,update,references')
     or has_column_privilege('authenticated', 'public.app_library_folders'::regclass, 'item_sort', 'insert,update')
     or has_column_privilege('authenticated', 'public.app_library_folder_items'::regclass, 'sort_order', 'insert,update') then
    raise exception 'LIBRARY_FOLDER_ITEM_ORDER_POSTCONDITION_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261215010000', 'library_folder_item_order', array['FOLDSORT2 library folder item order: app_library_folders adds nullable text item_sort (null or manual; check app_library_folders_item_sort_check); app_library_folder_items adds nullable bigint sort_order; invoker trigger app_library_folder_items_order_reset clears sort_order on insert or folder change; SECURITY DEFINER function app_library_folder_order(uuid,boolean,jsonb) (empty search_path, authenticated execute only, owner of the folder workspace only, changes item_sort of that folder and sort_order of items in that folder only); no policy, table grant or RLS change']);
commit;
