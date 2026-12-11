begin;
-- PHOTO-사람 ②(요청 #3652 ③): 사진 '사람' 묶기 저장 표. 설계 docs/design/photo-people.md 4-2절·7절(결정 ① 본인 작업공간만 ② 이름 없는 묶음 포함 모든 얼굴 숫자값을 서버 본인 칸에 ③ 개인 사용).
-- 12/11 사용자 결정(photo-similar-words.md 8절): 얼굴 정보는 '비슷한 사진'과 같은 부품 — 얼굴끼리 닮은 사진 줄은 이미 있는 app_photo_alikes(kind 'face')를 쓰고 여기서 만들지 않는다.
--   얼굴 정보 따로 스위치·끄면 지우기·주의 문구는 만들지 않는다.
--  1) 운영자 기능 키에 'photo_people'을 더한다(검사 지우고 같은 이름으로 다시 만듦 — 앞 단계 20261128130000_brief_plus_feature의 키 열은 그대로).
--     허용 행은 넣지 않는다(켜는 SQL은 CC가 따로, 본인 작업공간 한 곳).
--  2) public.app_photo_people(사람 = 사용자가 이름을 붙인 묶음. 이름의 유일한 원본).
--  3) public.app_photo_clusters(이름 없는 묶음 번호만 — 이름·숫자값 없음).
--  4) public.app_photo_faces(사진 한 장 안 얼굴 하나: 사진 열쇠·순번·상자·숫자값 bytea·모델 판·상태·사람/묶음 연결).
-- 같은 목적 구조 검토: app_photo_looks는 '사진 한 장 = 숫자 묶음 하나'(얼굴 순번·상자·상태·사람 연결이 없음), app_photo_alikes는 '사진 ↔ 닮은 사진' 줄이라
--   얼굴 줄을 담지 못한다 → 새 표. 진행 기록 표(app_photo_people_progress)는 만들지 않는다: 폰 사진 열쇠(ms:<번호>)가 폰마다 달라 새 폰에서 이어받을 수 없고,
--   얼굴이 있는 사진은 얼굴 줄 자체가 '본 것'이다 → 진행 위치는 찾는 말과 같이 앱 전용 기록.
-- 권한(보안 규칙 3절): 새 표 3개 모두 RLS 켬, 표마다 정책 하나(authenticated):
--   읽기·지우기 = 작업공간 주인(기능을 꺼도 자기 얼굴 정보를 보고 지울 수 있게),
--   넣기·고치기 = 작업공간 주인 + 서버 허용 표 기능 photo_people(private.app_workspace_has_feature) — 허용 표에 없는 사람은 서버가 거절(이름 없는 묶음 포함).
--   다른 작업공간의 사람·묶음을 가리키지 못하게 연결은 (workspace_id, id) 겹 열쇠로 묶는다. anon·PUBLIC·service_role 권한 없음(운영자도 DB 주인 외에는 못 엶).
--   공유(app_collab_*)·운영자 화면·AI·원장 자동 기록은 이 표들을 읽지 않는다. 함수·트리거·확장 없음(거리 계산은 폰에서만, pgvector 안 씀).
-- 안 하는 것: 기존 표·기존 자료·기존 허용 행·함수·정책 변경, rtw_* 객체. 숫자값·이름은 로그·확인 SQL에 나오지 않는다(사후 확인은 카탈로그·개수만).
-- 짝 파일: docs/20261212040000_photo_people.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_operator_features in access exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212040000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261128130000' and name = 'brief_plus_feature') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261211230000' and name = 'photo_looks') <> 1
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_operator_features') is null
     or to_regclass('public.app_photo_people') is not null
     or to_regclass('public.app_photo_clusters') is not null
     or to_regclass('public.app_photo_faces') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef)
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_workspace_has_feature(uuid,text)') and prosecdef)
     or (select count(*) from pg_constraint where conrelid = 'public.app_operator_features'::regclass
         and conname = 'app_operator_features_feature_check' and contype = 'c' and convalidated
         and pg_get_constraintdef(oid) ~ '''brief_plus''' and pg_get_constraintdef(oid) !~ '''photo_people''') <> 1
     or exists (select 1 from public.app_operator_features
                 where feature not in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus')) then
    raise exception 'PHOTO_PEOPLE_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_operator_features drop constraint app_operator_features_feature_check;
alter table public.app_operator_features add constraint app_operator_features_feature_check
  check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people'));

create table public.app_photo_people (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint app_photo_people_pkey primary key (id),
  constraint app_photo_people_ws_id_key unique (workspace_id, id),
  constraint app_photo_people_name_check check (char_length(name) between 1 and 30 and name = btrim(name) and name !~ '[[:cntrl:]]')
);

create table public.app_photo_clusters (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint app_photo_clusters_pkey primary key (id),
  constraint app_photo_clusters_ws_id_key unique (workspace_id, id)
);

create table public.app_photo_faces (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  source text not null,
  item_key text not null,
  face_no smallint not null,
  box smallint[] not null,
  embedding bytea,
  model_ver text not null,
  quality real,
  state text not null,
  person_id uuid,
  cluster_id uuid,
  cand_person_id uuid,
  taken_day date,
  created_at timestamptz not null default now(),
  constraint app_photo_faces_pkey primary key (id),
  constraint app_photo_faces_one_key unique (workspace_id, source, item_key, face_no, model_ver),
  constraint app_photo_faces_person_fkey foreign key (workspace_id, person_id) references public.app_photo_people (workspace_id, id) on delete cascade,
  constraint app_photo_faces_cluster_fkey foreign key (workspace_id, cluster_id) references public.app_photo_clusters (workspace_id, id) on delete cascade,
  constraint app_photo_faces_cand_fkey foreign key (workspace_id, cand_person_id) references public.app_photo_people (workspace_id, id) on delete cascade,
  constraint app_photo_faces_source_check check (source in ('phone', 'onedrive', 'gdrive')),
  constraint app_photo_faces_key_check check (char_length(item_key) between 1 and 300),
  constraint app_photo_faces_no_check check (face_no between 0 and 31),
  constraint app_photo_faces_box_check check (array_ndims(box) = 1 and cardinality(box) = 4 and array_position(box, null) is null and 0 <= all (box) and 1000 >= all (box)),
  constraint app_photo_faces_embedding_check check (embedding is null or octet_length(embedding) between 64 and 2048),
  constraint app_photo_faces_ver_check check (model_ver ~ '^[a-z0-9]{1,12}(:[a-z0-9._-]{1,20}){0,2}$'),
  constraint app_photo_faces_quality_check check (quality is null or (quality >= 0 and quality <= 1)),
  constraint app_photo_faces_state_check check (
    (state = 'cluster' and cluster_id is not null and person_id is null and cand_person_id is null)
    or (state in ('auto', 'me') and person_id is not null and cluster_id is null and cand_person_id is null)
    or (state = 'pending' and cand_person_id is not null and person_id is null and cluster_id is null)
    or (state = 'rejected' and cand_person_id is not null and person_id is null and cluster_id is null)
    or (state = 'ignored' and person_id is null and cluster_id is null and cand_person_id is null and embedding is null))
);

create index app_photo_faces_person_idx on public.app_photo_faces (workspace_id, person_id) where state in ('auto', 'me');
create index app_photo_faces_cluster_idx on public.app_photo_faces (workspace_id, cluster_id) where state = 'cluster';
create index app_photo_faces_cand_idx on public.app_photo_faces (workspace_id, cand_person_id) where cand_person_id is not null;
create index app_photo_faces_item_idx on public.app_photo_faces (workspace_id, source, item_key);

alter table public.app_photo_people enable row level security;
alter table public.app_photo_clusters enable row level security;
alter table public.app_photo_faces enable row level security;
revoke all on table public.app_photo_people from public, anon, authenticated, service_role;
revoke all on table public.app_photo_clusters from public, anon, authenticated, service_role;
revoke all on table public.app_photo_faces from public, anon, authenticated, service_role;

grant select, delete on table public.app_photo_people to authenticated;
grant insert (id, workspace_id, name) on table public.app_photo_people to authenticated;
grant update (name) on table public.app_photo_people to authenticated;
grant select, delete on table public.app_photo_clusters to authenticated;
grant insert (id, workspace_id) on table public.app_photo_clusters to authenticated;
grant select, delete on table public.app_photo_faces to authenticated;
grant insert (id, workspace_id, source, item_key, face_no, box, embedding, model_ver, quality, state, person_id, cluster_id, cand_person_id, taken_day)
  on table public.app_photo_faces to authenticated;
grant update (embedding, state, person_id, cluster_id, cand_person_id) on table public.app_photo_faces to authenticated;

create policy photo_people_owner_all on public.app_photo_people for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id) and private.app_workspace_has_feature(workspace_id, 'photo_people'));
create policy photo_clusters_owner_all on public.app_photo_clusters for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id) and private.app_workspace_has_feature(workspace_id, 'photo_people'));
create policy photo_faces_owner_all on public.app_photo_faces for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id) and private.app_workspace_has_feature(workspace_id, 'photo_people'));

-- 사후 확인: 새 표 3개 RLS 켬·정책 하나(authenticated, 읽기 주인 / 쓰기 주인+photo_people)·anon·service_role 없음·칸 단위 권한 그대로,
-- 운영자 표는 RLS 켬·정책 없음·API 역할 권한 없음 그대로, photo_people 허용 행 없음. 다르면 전체 취소.
do $$
declare
  t regclass;
begin
  foreach t in array array['public.app_photo_people'::regclass, 'public.app_photo_clusters'::regclass, 'public.app_photo_faces'::regclass] loop
    if not (select relrowsecurity from pg_class where oid = t)
       or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('anon', t, 'select,insert,update,references')
       or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege('service_role', t, 'select,insert,update,references')
       or not has_table_privilege('authenticated', t, 'select,delete')
       or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
       or not has_column_privilege('authenticated', t, 'workspace_id', 'insert')
       or has_column_privilege('authenticated', t, 'workspace_id', 'update')
       or has_column_privilege('authenticated', t, 'created_at', 'insert')
       or has_column_privilege('authenticated', t, 'created_at', 'update')
       or (select count(*) from pg_policy where polrelid = t) <> 1
       or exists (select 1 from pg_policy where polrelid = t and not (polroles = array[to_regrole('authenticated')::oid]
                  and pg_get_expr(polqual, polrelid) ~ 'app_is_workspace_owner' and pg_get_expr(polqual, polrelid) !~ 'app_workspace_has_feature'
                  and pg_get_expr(polwithcheck, polrelid) ~ 'app_workspace_has_feature\(workspace_id, ''photo_people''::text\)')) then
      raise exception 'PHOTO_PEOPLE_POSTCHECK_FAILED; stop';
    end if;
  end loop;
  if has_any_column_privilege('authenticated', 'public.app_photo_clusters', 'update')
     or has_column_privilege('authenticated', 'public.app_photo_faces', 'item_key', 'update')
     or has_column_privilege('authenticated', 'public.app_photo_faces', 'source', 'update')
     or not has_column_privilege('authenticated', 'public.app_photo_people', 'name', 'update')
     or not (select relrowsecurity from pg_class where oid = 'public.app_operator_features'::regclass)
     or exists (select 1 from pg_policy where polrelid = 'public.app_operator_features'::regclass)
     or has_table_privilege('authenticated', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('anon', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('service_role', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or exists (select 1 from public.app_operator_features where feature = 'photo_people') then
    raise exception 'PHOTO_PEOPLE_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212040000', 'photo_people', array['PHOTO-people 2: operator feature key photo_people (no allow row); app_photo_people (names), app_photo_clusters (unnamed groups), app_photo_faces (per-face box, bytea vector, state, person/cluster links via workspace-scoped composite keys) — owner read/delete, owner + photo_people write, no anon/PUBLIC/service_role, no functions/triggers/extensions']);
commit;
