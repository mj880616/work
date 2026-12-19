begin;
-- PHOTO-작은그림 ①(요청 #4756 뒤, 사용자 요청 2026-12-19 "작은 썸네일을 만들어 그걸 받게"): 투명 배경 옷 그림의 작은 사본 표.
-- 까닭: 구글은 배경이 투명한 그림을 줄여 주지 않아 목록이 한 장 약 900KB 원본을 받았다. 화면이 한 번 줄인 사본(약 25KB, WebP)을 여기 두고 목록은 한 번에 읽는다.
-- 원본은 드라이브 그대로다. 이 표는 언제든 지워도 다시 만들어지는 사본이다(원본이 바뀌면 화면이 그 줄을 지우고 새로 만든다).
-- 새 표 하나와 주인만 정책 하나만 더한다. 기존 표·정책·권한·함수는 그대로. anon·service_role 권한 없음. 고치기 권한 없음(지우고 새로 넣기).
-- 짝: docs/20261219120000_photo_thumbs.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261219120000')
     or to_regclass('public.app_photo_thumbs') is not null
     or to_regclass('public.app_workspaces') is null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_my_owner_workspaces()') and prosecdef) then
    raise exception 'PHOTO_THUMBS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create table public.app_photo_thumbs (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  file_id text not null,
  image text not null,
  created_at timestamptz not null default now(),
  constraint app_photo_thumbs_pkey primary key (workspace_id, file_id),
  constraint app_photo_thumbs_file_check check (file_id ~ '^[A-Za-z0-9_-]{10,128}$'),
  constraint app_photo_thumbs_image_check check (char_length(image) between 16 and 120000 and image ~ '^UklGR[A-Za-z0-9+/]+={0,2}$')
);

alter table public.app_photo_thumbs enable row level security;
revoke all on table public.app_photo_thumbs from public, anon, authenticated, service_role;
grant select on table public.app_photo_thumbs to authenticated;
grant insert (workspace_id, file_id, image) on table public.app_photo_thumbs to authenticated;
grant delete on table public.app_photo_thumbs to authenticated;

create policy photo_thumbs_owner_all on public.app_photo_thumbs for all to authenticated
  using (workspace_id = any (array(select private.app_my_owner_workspaces())))
  with check (workspace_id = any (array(select private.app_my_owner_workspaces())));

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.app_photo_thumbs'::regclass)
     or has_table_privilege('anon', 'public.app_photo_thumbs', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('service_role', 'public.app_photo_thumbs', 'select,insert,update,delete')
     or has_any_column_privilege('authenticated', 'public.app_photo_thumbs', 'update')
     or has_column_privilege('authenticated', 'public.app_photo_thumbs', 'created_at', 'insert') then
    raise exception 'PHOTO_THUMBS_POSTCONDITION_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261219120000', 'photo_thumbs', array['new owner-only table public.app_photo_thumbs: small WebP copies of transparent wardrobe pictures']);
commit;
