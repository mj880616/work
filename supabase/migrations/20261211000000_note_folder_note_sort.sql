begin;
-- NOR1 노트 폴더마다 정렬 기억(2026-12-10 사용자 요청: 폴더 안 노트를 끌어 순서를 바꾸고 싶다).
-- 폴더 안에서 노트를 끌어 놓으면 그 폴더만 '내가 정한 순서'로 보인다. 지금 서버 화면 설정 note_sort는 작업공간 하나뿐이라
-- 폴더마다 기억할 칸 하나를 노트 폴더 줄에 둔다(폰·PC 같음, 기기 저장 없음). 순서 값 자체는 지금처럼 노트 행 metadata.order(정수).
-- 무엇:
--  1) public.app_note_folders에 칸 1개: note_sort text null, 검사 app_note_folders_note_sort_check = null 또는 'changed'·'manual'.
--     null = 안 고른 폴더(작업공간 설정 note_sort를 따른다 — 지금 모양 그대로). 기존 줄은 null로 시작한다.
--  2) 새 함수 1개(SECURITY DEFINER, 빈 search_path, PUBLIC·anon·service_role 실행권 없음, authenticated만):
--     public.app_note_folder_set_sort(p_id uuid, p_sort text) -> jsonb {ok, id, note_sort}
--     - 그 폴더의 작업공간을 서버가 폴더 줄에서 읽고 private.app_is_workspace_owner(그 작업공간)이 참일 때만 note_sort 한 칸을 바꾼다.
--     - 폴더가 없거나 내 것이 아니면 거절(NOTE_FOLDER_SORT_FORBIDDEN, 둘을 구분해 알려 주지 않음). 값이 null·'changed'·'manual' 밖이면 거절(NOTE_FOLDER_SORT_ARGS).
--     - 기록 폴더(record_role이 있는 폴더)도 같다: 기록 폴더 지킴이(app_record_note_folder_guard)는 이름·위치·표시·지우기만 서버 몫으로 막고 이 칸은 막지 않는다.
-- 안 하는 것: 기존 정책·표 권한·트리거·함수 변경, 기존 줄 내용 변경, anon·PUBLIC 권한, RLS 약화, rtw_* 객체.
-- 읽기: 표 단위 select(authenticated)가 이미 있어 새 칸도 owner 정책으로만 읽힌다.
-- 짝: docs/20261211000000_note_folder_note_sort.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211000000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261028170000' and name = 'note_folders') <> 1
     or to_regclass('public.app_note_folders') is null
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_note_folders') and attname = 'note_sort' and not attisdropped)
     or to_regprocedure('public.app_note_folder_set_sort(uuid,text)') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or not exists (select 1 from pg_class where oid = to_regclass('public.app_note_folders') and relrowsecurity)
     or exists (select 1 from pg_class where oid = to_regclass('public.app_note_folders') and relacl::text ~ '(^|[{,])(anon)?=') then
    raise exception 'NOTE_FOLDER_SORT_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_note_folders add column note_sort text;
alter table public.app_note_folders add constraint app_note_folders_note_sort_check check (note_sort is null or note_sort in ('changed', 'manual'));

create function public.app_note_folder_set_sort(p_id uuid, p_sort text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid;
begin
  if p_id is null or (p_sort is not null and p_sort not in ('changed', 'manual')) then
    raise exception using errcode = '22023', message = 'NOTE_FOLDER_SORT_ARGS';
  end if;
  select f.workspace_id into ws from public.app_note_folders f where f.id = p_id;
  if ws is null or not private.app_is_workspace_owner(ws) then
    raise exception using errcode = '42501', message = 'NOTE_FOLDER_SORT_FORBIDDEN';
  end if;
  update public.app_note_folders f set note_sort = p_sort where f.id = p_id and f.workspace_id = ws;
  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'note_sort', p_sort);
end
$$;

revoke all on function public.app_note_folder_set_sort(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.app_note_folder_set_sort(uuid, text) to authenticated;

do $$
begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.app_note_folders'::regclass and attname = 'note_sort' and not attisdropped
                   and atttypid = 'text'::regtype and not attnotnull)
     or (select count(*) from pg_constraint where conrelid = 'public.app_note_folders'::regclass and conname = 'app_note_folders_note_sort_check' and contype = 'c' and convalidated) <> 1
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_note_folder_set_sort(uuid,text)')
         and prosecdef and proconfig = array['search_path=""'] and coalesce(proacl::text, '') !~ '(^|[{,])=')
     or not has_function_privilege('authenticated', 'public.app_note_folder_set_sort(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.app_note_folder_set_sort(uuid,text)', 'execute')
     or has_function_privilege('service_role', 'public.app_note_folder_set_sort(uuid,text)', 'execute')
     or has_any_column_privilege('anon', 'public.app_note_folders'::regclass, 'select,insert,update,references')
     or has_column_privilege('authenticated', 'public.app_note_folders'::regclass, 'note_sort', 'insert,update') then
    raise exception 'NOTE_FOLDER_SORT_POSTCONDITION_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211000000', 'note_folder_note_sort', array['NOR1 per-folder note sort: app_note_folders adds nullable text note_sort (null, changed or manual; check app_note_folders_note_sort_check); SECURITY DEFINER function app_note_folder_set_sort(uuid,text) (empty search_path, authenticated execute only, owner of the folder workspace only, changes note_sort only); no policy, table grant, trigger or RLS change']);
commit;
