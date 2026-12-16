begin;
-- PHO5 ⑤(요청 #4092 ④): 생김새가 비슷한 사진에 내가 단 찾는 말을 '추천'으로 번지게. 설계 docs/design/photo-similar-words.md(8절 사용자 결정 12/11 21:06).
-- 폰 앱이 사진마다 만드는 '사진 뜻 숫자 묶음'을 서버에도 남기고(폰을 바꾸거나 앱을 다시 깔아도 이어지게 — 결정 3 (나)),
-- 폰이 계산한 '닮은 사진' 줄(사진마다 최대 10장, 점수)을 적는다. 화면은 닮은 사진 줄을 읽어 ③과 같은 '추천' 칩 재료에 더한다.
--  1) public.app_photo_looks(작업공간, 출처, 사진 열쇠, 모델 판, 숫자 묶음 bytea(float16 작은 끝 먼저, 2~8192바이트·짝수)) 한 줄.
--  2) public.app_photo_alikes(작업공간, 출처, 사진 열쇠, 닮음 종류 look/face, 닮은 사진 출처·열쇠, 점수 0~1, 모델 판) 한 줄.
-- 거리 계산은 폰에서만 한다(서버 확장 pgvector 안 씀 — 확장 추가 없이 bytea). 출처·열쇠 모양은 app_photo_words와 같다.
-- 권한: 새 표 2개, app_photo_words·app_photo_word_skips와 같은 모양. authenticated: 작업공간 소유자(private.app_is_workspace_owner)만, 표마다 정책 하나.
--   읽기·지우기, 칸 넣기만. 고치기 없음(다시 계산하면 지우고 넣음). anon·PUBLIC·service_role: 없음. 공유(app_collab_*)·운영자 화면·AI로 열리지 않는다.
-- 안 하는 것: 함수·트리거·확장·기존 표·기존 자료 변경. 숫자 묶음·열쇠는 로그·확인 SQL에 나오지 않는다(사후 확인은 카탈로그만).
-- 짝 파일: docs/20261211230000_photo_looks.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211230000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261130150000' and name = 'photo_words') <> 1
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_photo_looks') is not null
     or to_regclass('public.app_photo_alikes') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'PHOTO_LOOKS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create table public.app_photo_looks (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  source text not null,
  item_key text not null,
  model_ver text not null,
  vec bytea not null,
  created_at timestamptz not null default now(),
  constraint app_photo_looks_pkey primary key (workspace_id, source, item_key, model_ver),
  constraint app_photo_looks_source_check check (source in ('phone', 'onedrive', 'gdrive')),
  constraint app_photo_looks_key_check check (char_length(item_key) between 1 and 300),
  constraint app_photo_looks_ver_check check (model_ver ~ '^[a-z0-9]{1,12}(:[a-z0-9._-]{1,20}){0,2}$'),
  constraint app_photo_looks_vec_check check (octet_length(vec) between 2 and 8192 and octet_length(vec) % 2 = 0)
);

create table public.app_photo_alikes (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  source text not null,
  item_key text not null,
  kind text not null,
  other_source text not null,
  other_key text not null,
  score real not null,
  model_ver text not null,
  created_at timestamptz not null default now(),
  constraint app_photo_alikes_pkey primary key (workspace_id, source, item_key, kind, other_source, other_key),
  constraint app_photo_alikes_source_check check (source in ('phone', 'onedrive', 'gdrive') and other_source in ('phone', 'onedrive', 'gdrive')),
  constraint app_photo_alikes_key_check check (char_length(item_key) between 1 and 300 and char_length(other_key) between 1 and 300),
  constraint app_photo_alikes_self_check check (not (source = other_source and item_key = other_key)),
  constraint app_photo_alikes_kind_check check (kind in ('look', 'face')),
  constraint app_photo_alikes_score_check check (score >= 0 and score <= 1),
  constraint app_photo_alikes_ver_check check (model_ver ~ '^[a-z0-9]{1,12}(:[a-z0-9._-]{1,20}){0,2}$')
);

alter table public.app_photo_looks enable row level security;
alter table public.app_photo_alikes enable row level security;
revoke all on table public.app_photo_looks from public, anon, authenticated, service_role;
revoke all on table public.app_photo_alikes from public, anon, authenticated, service_role;

grant select, delete on table public.app_photo_looks to authenticated;
grant insert (workspace_id, source, item_key, model_ver, vec) on table public.app_photo_looks to authenticated;
grant select, delete on table public.app_photo_alikes to authenticated;
grant insert (workspace_id, source, item_key, kind, other_source, other_key, score, model_ver) on table public.app_photo_alikes to authenticated;

create policy photo_looks_owner_all on public.app_photo_looks for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));
create policy photo_alikes_owner_all on public.app_photo_alikes for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

do $$
declare
  t regclass;
  last_col text;
begin
  foreach t in array array['public.app_photo_looks'::regclass, 'public.app_photo_alikes'::regclass] loop
    last_col := case when t = 'public.app_photo_looks'::regclass then 'vec' else 'score' end;
    if not (select relrowsecurity from pg_class where oid = t)
       or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('anon', t, 'select,insert,update,references')
       or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('service_role', t, 'select,insert,update,references')
       or not has_table_privilege('authenticated', t, 'select,delete')
       or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
       or has_any_column_privilege('authenticated', t, 'update')
       or not has_column_privilege('authenticated', t, last_col, 'insert')
       or has_column_privilege('authenticated', t, 'created_at', 'insert')
       or (select count(*) from pg_policy where polrelid = t) <> 1
       or exists (select 1 from pg_policy where polrelid = t and not (polroles = array[to_regrole('authenticated')::oid])) then
      raise exception 'PHOTO_LOOKS_POSTCHECK_FAILED; stop';
    end if;
  end loop;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211230000', 'photo_looks', array['PHO5 5: app_photo_looks (photo look vectors, bytea) + app_photo_alikes (phone-computed similar photos) — owner RLS, insert/select/delete only, no anon/PUBLIC/service_role, no extension']);
commit;
