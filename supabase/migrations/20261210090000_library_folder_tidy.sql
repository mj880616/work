begin;
-- LIBX1 자료실 폴더 정리(요청 이슈 #4000, 사용자 결정 2026-12-10): 운영자 작업공간 자료실 폴더 한 번 정리(AGENTS.md 4절: 화면 버튼 없이 승인형 DB workflow).
-- 폴더 이름은 공개 저장소에 쓰지 않는다: 이름은 md5 해시(앞 번호 'NN. '를 뗀 이름의 해시)로만 찾는다. 새로 만드는 교육 폴더 이름만 업무 일반어로 쓴다.
-- 무엇(모두 이 작업공간 안, 한 transaction):
--  1) 조직 폴더 정리(16 → 13): 같은 조직의 폴더 두 쌍을 한 폴더로 합친다. 빠지는 폴더(away)의 자료 연결 줄과 아래 폴더를 남는 폴더(keep)로 옮기고
--     (같은 이름 자료도 둘 다 남음 — 자료 줄은 지우지 않음), 빠지는 폴더의 조직 연결(organization_id)·회의 짝(meeting_key)은 남는 폴더에 없을 때만 넘긴다.
--     둘 다 다른 값이면 멈춘다. 비게 된 빠지는 폴더는 앱의 [삭제]와 같은 휴지통으로(DELETE → 트리거 app_library_folders_a_trash_before_delete가 휴지통 표시만).
--     조직이 아닌 폴더 하나(tf)는 조직 폴더 밖, 원래 위 폴더(top3) 바로 아래 맨 뒤로 옮긴다.
--  2) 조직 폴더(top4)를 top3 밖 맨 위로 빼고, 맨 위 9개 폴더 이름의 앞 번호를 '01. '~'09. '로 다시 매기고 sort_order 1~9로 둔다.
--  3) 교육 폴더(top6) 바로 아래 자료를 제목 낱말 규칙으로 주제 폴더에 나눈다(새 폴더 6개 + 이미 있는 빈 폴더 1개). 규칙에 안 맞는 자료는 그대로.
--     규칙(앞에서부터 첫 번째로 맞는 것): 산별전환 / 총인건비 / 재정·경영평가 / 철도·교통 / 부당노동·현장투쟁·쟁의·노동법 / AI·기술 / 병원.
-- 멈춤(아무것도 안 바뀜): 운영자 작업공간이 하나·주인 한 명이 아님, 맨 위 폴더 8개 이름이 기대와 다름, 조직 폴더 아래 폴더가 16개가 아님,
--   합칠 폴더·옮길 폴더를 정확히 하나씩 못 찾음, 교육 폴더 바로 아래 자료가 30개가 아님, 주제별 개수가 지시 목록보다 적음, 빈 폴더가 비어 있지 않음,
--   새 폴더 이름이 이미 있음, 빠지는 폴더를 내 프로필 설정(받는 폴더·조직 자료 폴더·주간보고 폴더·화면 설정)이 가리킴,
--   app_library_folders를 가리키는 외래 키 목록이 이 파일이 아는 8곳과 다름.
-- 드라이브: 폴더 이름·부모는 다음에 자료실을 열 때 서버(workspace-drive drive-mirror auto, 내 토큰)가 드라이브 짝 폴더를 앱에 맞춘다(_shared/library-mirror.mjs decideFolder).
--   자료 자리도 같은 길로 옮기지만, 앱에서 옮긴 지 30분(FOLLOW_QUIET_MS)이 지나도록 드라이브가 그대로면 드라이브 위치를 따라가 앱을 되돌린다(followTarget).
--   그래서 적용 뒤 30분 안에 자료실을 한 번 열어야 한다(요약 summary.md·PR 본문). 드라이브 파일·폴더는 지우지 않는다(빠지는 폴더의 드라이브 짝 폴더는 빈 채 남음).
-- 백업: 바꾸기 전 같은 transaction 안에서 건드리는 폴더 줄·자료 연결 줄 전체(jsonb)를 public.app_cleanup_libx1에 복사한다(RLS 켬·정책 없음·API 역할 권한 없음).
-- 다른 표·칸·권한·정책·함수·트리거는 바꾸지 않는다. 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"으로만 한다(이 브랜치는 적용 직전 정지).
-- 짝: docs/20261210090000_library_folder_tidy.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_library_folders, public.app_library_folder_items in share row exclusive mode;
lock table public.app_profiles, public.app_documents in share mode;

do $$
declare
  ws uuid;
  top_n int; top_ok int; t3 uuid; t6 uuid; t4 uuid;
  org_n int; k1 uuid; a1 uuid; k2 uuid; a2 uuid; tf uuid;
  tr uuid; edu_items int; bad int;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210090000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261126150000' and name = 'library_item_moved_at') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261124213000' and name = 'library_folder_meeting') <> 1
     or to_regclass('public.app_cleanup_libx1') is not null
     or not exists (select 1 from pg_class where oid = 'public.app_library_folders'::regclass and relrowsecurity)
     or not exists (select 1 from pg_class where oid = 'public.app_library_folder_items'::regclass and relrowsecurity)
     or (select count(*) from pg_trigger where tgrelid = 'public.app_library_folders'::regclass and tgname = 'app_library_folders_a_trash_before_delete' and tgenabled = 'O') <> 1
     or (select count(distinct f.workspace_id) from public.app_operator_features f where f.feature = 'telegram') <> 1
     or (select count(*) from public.app_workspace_members m
         where m.role = 'owner' and m.workspace_id in (select f.workspace_id from public.app_operator_features f where f.feature = 'telegram')) <> 1
     -- app_library_folders를 가리키는 외래 키가 정확히 이 8곳(표.칸).
     or (select count(*) from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
         where k.contype = 'f' and k.confrelid = 'public.app_library_folders'::regclass) <> 8
     or exists (select 1 from pg_constraint k join pg_class c on c.oid = k.conrelid
         join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
         where k.contype = 'f' and k.confrelid = 'public.app_library_folders'::regclass
           and (c.relnamespace <> 'public'::regnamespace or c.relname || '.' || a.attname <> all (array[
             'app_library_folders.parent_id', 'app_library_folder_items.folder_id',
             'app_library_move_log.from_folder_id', 'app_library_move_log.to_folder_id',
             'app_profiles.library_receive_folder', 'app_profiles.org_files_folder',
             'app_profiles.weekly_folder', 'app_profiles.weekly_team_folder']))) then
    raise exception 'LIBRARY_FOLDER_TIDY_PREREQUISITE_CHANGED; stop';
  end if;

  select f.workspace_id into ws from public.app_operator_features f where f.feature = 'telegram' limit 1;

  -- 맨 위 폴더: 정확히 8개, 앞 번호 'NN. ' 모양, 번호 뗀 이름 해시가 기대한 8개.
  select count(*),
         count(*) filter (where o.name ~ '^[0-9]{2}\. ' and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = any (array[
           '7b228f003022387c2b65e807eb0b2939', 'd4f8563e152a754d3e325e29e6dff2f4', 'cdc7e2cd40b8c3074d5dd141df7bdce5',
           '67781f4149240dfbf115becfe8e51eda', '3fb8e96c7b6664e539fa94410cdf2484', '1dbf56c8e4a44c81c6e806f769b0c3e3',
           '5eddb5544216ffa52f2a9e8c5a63d789', 'b00064e7f4270480fab94fce0c4d3e0f']))
    into top_n, top_ok
    from public.app_library_folders o
   where o.workspace_id = ws and o.parent_id is null and o.deleted_at is null and o.project_id is null;
  if top_n <> 8 or top_ok <> 8
     or (select count(distinct md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', ''))) from public.app_library_folders o
         where o.workspace_id = ws and o.parent_id is null and o.deleted_at is null and o.project_id is null) <> 8
     or exists (select 1 from public.app_library_folders o where o.workspace_id = ws and o.parent_id is null and o.deleted_at is null and o.project_id is not null) then
    raise exception 'LIBRARY_FOLDER_TIDY_TOP_DIFFERS; stop';
  end if;
  select o.id into t3 from public.app_library_folders o where o.workspace_id = ws and o.parent_id is null and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'cdc7e2cd40b8c3074d5dd141df7bdce5';
  select o.id into t6 from public.app_library_folders o where o.workspace_id = ws and o.parent_id is null and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = '3fb8e96c7b6664e539fa94410cdf2484';

  -- 조직 폴더: top3 바로 아래 하나.
  if (select count(*) from public.app_library_folders o where o.parent_id = t3 and o.deleted_at is null
        and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'b0b18ed579d0df434273a8caa012e726') <> 1 then
    raise exception 'LIBRARY_FOLDER_TIDY_ORG_FOLDER_DIFFERS; stop';
  end if;
  select o.id into t4 from public.app_library_folders o where o.parent_id = t3 and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'b0b18ed579d0df434273a8caa012e726';

  -- 조직 폴더 아래: 정확히 16개, 합칠 네 폴더·옮길 한 폴더가 하나씩.
  select count(*) into org_n from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null;
  if org_n <> 16
     or (select count(*) from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
           and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'cec5bc6b1137fb9ab01e00c69bd1f31c') <> 1
     or (select count(*) from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
           and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'daee82ea1b2383ac346f60a0f25f6b12') <> 1
     or (select count(*) from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
           and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'a021147b474fe691f5ba9f76cca5465d') <> 1
     or (select count(*) from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
           and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'fb9794f0b5ae88220783b7f55851e775') <> 1
     or (select count(*) from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
           and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = '9c442b91f45ce414c58db3714daa2355') <> 1 then
    raise exception 'LIBRARY_FOLDER_TIDY_ORG_CHILDREN_DIFFER; stop';
  end if;
  select o.id into k1 from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'cec5bc6b1137fb9ab01e00c69bd1f31c';
  select o.id into a1 from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'daee82ea1b2383ac346f60a0f25f6b12';
  select o.id into k2 from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'a021147b474fe691f5ba9f76cca5465d';
  select o.id into a2 from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'fb9794f0b5ae88220783b7f55851e775';
  select o.id into tf from public.app_library_folders o where o.parent_id = t4 and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = '9c442b91f45ce414c58db3714daa2355';

  -- 합치기: 조직 연결·회의 짝이 서로 다르면 멈춤. 빠지는 폴더를 프로필 설정(외래 키 칸·화면 설정 글자)이 가리키면 멈춤.
  if exists (select 1 from public.app_library_folders k join public.app_library_folders a on (k.id, a.id) in ((k1, a1), (k2, a2))
             where (k.organization_id is not null and a.organization_id is not null and k.organization_id <> a.organization_id)
                or (k.meeting_key is not null and a.meeting_key is not null and k.meeting_key <> a.meeting_key))
     or exists (select 1 from public.app_profiles p where p::text like '%' || a1::text || '%' or p::text like '%' || a2::text || '%') then
    raise exception 'LIBRARY_FOLDER_TIDY_MERGE_LINK_CONFLICT; stop';
  end if;

  -- 교육 폴더: 빈 공공교통 폴더 하나, 새 폴더 이름이 아직 없음, 바로 아래 자료 30개, 주제별 개수가 지시 목록 이상.
  if (select count(*) from public.app_library_folders o where o.parent_id = t6 and o.deleted_at is null
        and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = '701b1954d54c57f6062debe07c32fd3f') <> 1
     or (select count(*) from public.app_library_folders o where o.parent_id = t6 and o.deleted_at is null
        and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'c2e48453f934c784a880454228195a4e') <> 1
     or exists (select 1 from public.app_library_folders o where o.parent_id = t6 and o.deleted_at is null
        and o.name = any (array['산별전환 교육', '총인건비제 교육', '재정·경영평가 교육', '노동법·현장투쟁 교육', 'AI·기술 교육', '기타'])) then
    raise exception 'LIBRARY_FOLDER_TIDY_EDU_FOLDERS_DIFFER; stop';
  end if;
  select o.id into tr from public.app_library_folders o where o.parent_id = t6 and o.deleted_at is null
     and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = '701b1954d54c57f6062debe07c32fd3f';
  if exists (select 1 from public.app_library_folder_items i where i.folder_id = tr)
     or exists (select 1 from public.app_library_folders o where o.parent_id = tr) then
    raise exception 'LIBRARY_FOLDER_TIDY_TRANSIT_NOT_EMPTY; stop';
  end if;
  select count(*) into edu_items from public.app_library_folder_items i where i.folder_id = t6;
  if edu_items <> 30 then
    raise exception 'LIBRARY_FOLDER_TIDY_EDU_ITEMS_DIFFER; stop';
  end if;
  select count(*) into bad from (
    select c.cat, count(*) as n from (
      select case
        when d.title like '%산별전환%' then 1
        when d.title like '%총인건비%' then 2
        when d.title like '%재정%' or d.title like '%경영평가%' then 3
        when d.title like '%철도%' or d.title like '%교통%' then 4
        when d.title like '%부당노동%' or d.title like '%현장투쟁%' or d.title like '%쟁의%' or d.title like '%노동법%' then 5
        when d.title ~ '(^|[^A-Za-z])AI([^A-Za-z]|$)' or d.title like '%기술%' then 6
        when d.title like '%병원%' then 7 end as cat
        from public.app_library_folder_items i join public.app_documents d on d.id = i.document_id
       where i.folder_id = t6) c
     group by c.cat) g
   right join (values (1, 7), (2, 2), (3, 3), (4, 2), (5, 3), (6, 2), (7, 1)) v(cat, need) on v.cat = g.cat
   where coalesce(g.n, 0) < v.need;
  if bad <> 0 then
    raise exception 'LIBRARY_FOLDER_TIDY_EDU_RULES_SHORT; stop';
  end if;
end
$$;

-- 백업 표: 건드리는 폴더 줄·자료 연결 줄 사본. role = 그 줄의 역할(top1~top9 새 차례, keep1·away1·keep2·away2·tf·awaychild·cat1~cat7, 자료는 merge·cat1~cat7·stay).
-- 외래 키 없음(폴더가 나중에 영구 삭제돼도 사본은 남는다). RLS 켬·정책 없음·API 역할 권한 없음.
create table public.app_cleanup_libx1 (
  kind text not null,
  id uuid not null,
  role text not null,
  saved_at timestamptz not null default now(),
  row_data jsonb not null,
  primary key (kind, id)
);
alter table public.app_cleanup_libx1 enable row level security;
revoke all on table public.app_cleanup_libx1 from public, anon, authenticated, service_role;

-- 폴더 역할 정하기(위 확인과 같은 해시). 맨 위 새 차례: 노조1·공공팀2·top3·조직4·정책5·교육6·선전7·사업8·업무 사진9.
insert into public.app_cleanup_libx1 (kind, id, role, row_data)
select 'folder', o.id, r.role, to_jsonb(o)
  from public.app_library_folders o
  join (values
    ('7b228f003022387c2b65e807eb0b2939', 'top1', 'top'), ('d4f8563e152a754d3e325e29e6dff2f4', 'top2', 'top'),
    ('cdc7e2cd40b8c3074d5dd141df7bdce5', 'top3', 'top'), ('67781f4149240dfbf115becfe8e51eda', 'top5', 'top'),
    ('3fb8e96c7b6664e539fa94410cdf2484', 'top6', 'top'), ('1dbf56c8e4a44c81c6e806f769b0c3e3', 'top7', 'top'),
    ('5eddb5544216ffa52f2a9e8c5a63d789', 'top8', 'top'), ('b00064e7f4270480fab94fce0c4d3e0f', 'top9', 'top')
  ) r(h, role, lvl) on r.h = md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', ''))
 where o.workspace_id in (select f.workspace_id from public.app_operator_features f where f.feature = 'telegram')
   and o.parent_id is null and o.deleted_at is null and o.project_id is null;

insert into public.app_cleanup_libx1 (kind, id, role, row_data)
select 'folder', o.id, 'top4', to_jsonb(o)
  from public.app_library_folders o
 where o.parent_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role = 'top3')
   and o.deleted_at is null
   and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = 'b0b18ed579d0df434273a8caa012e726';

insert into public.app_cleanup_libx1 (kind, id, role, row_data)
select 'folder', o.id, r.role, to_jsonb(o)
  from public.app_library_folders o
  join (values
    ('cec5bc6b1137fb9ab01e00c69bd1f31c', 'keep1'), ('daee82ea1b2383ac346f60a0f25f6b12', 'away1'),
    ('a021147b474fe691f5ba9f76cca5465d', 'keep2'), ('fb9794f0b5ae88220783b7f55851e775', 'away2'),
    ('9c442b91f45ce414c58db3714daa2355', 'tf')
  ) r(h, role) on r.h = md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', ''))
 where o.parent_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role = 'top4')
   and o.deleted_at is null;

insert into public.app_cleanup_libx1 (kind, id, role, row_data)
select 'folder', o.id, 'awaychild', to_jsonb(o)
  from public.app_library_folders o
 where o.parent_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role in ('away1', 'away2'))
   and o.deleted_at is null;

insert into public.app_cleanup_libx1 (kind, id, role, row_data)
select 'folder', o.id, 'cat4', to_jsonb(o)
  from public.app_library_folders o
 where o.parent_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role = 'top6')
   and o.deleted_at is null
   and md5(regexp_replace(o.name, '^[0-9][0-9.)-]*[[:space:]]*', '')) = '701b1954d54c57f6062debe07c32fd3f';

-- 자료 연결 줄: 빠지는 폴더의 자료(merge), 교육 폴더 바로 아래 자료(주제 cat1~cat7 또는 stay).
insert into public.app_cleanup_libx1 (kind, id, role, row_data)
select 'item', i.document_id, 'merge', to_jsonb(i)
  from public.app_library_folder_items i
 where i.folder_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role in ('away1', 'away2'));

insert into public.app_cleanup_libx1 (kind, id, role, row_data)
select 'item', i.document_id,
       coalesce('cat' || case
         when d.title like '%산별전환%' then 1
         when d.title like '%총인건비%' then 2
         when d.title like '%재정%' or d.title like '%경영평가%' then 3
         when d.title like '%철도%' or d.title like '%교통%' then 4
         when d.title like '%부당노동%' or d.title like '%현장투쟁%' or d.title like '%쟁의%' or d.title like '%노동법%' then 5
         when d.title ~ '(^|[^A-Za-z])AI([^A-Za-z]|$)' or d.title like '%기술%' then 6
         when d.title like '%병원%' then 7 end, 'stay'),
       to_jsonb(i)
  from public.app_library_folder_items i
  join public.app_documents d on d.id = i.document_id
 where i.folder_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role = 'top6');

-- 1) 합치기: 자료·아래 폴더를 남는 폴더로, 조직 연결·회의 짝을 (남는 폴더에 없을 때만) 넘긴 뒤 빠지는 폴더를 휴지통으로.
update public.app_library_folder_items i
   set folder_id = k.id
  from public.app_cleanup_libx1 a
  join public.app_cleanup_libx1 k on k.kind = 'folder' and k.role = 'keep' || right(a.role, 1)
 where a.kind = 'folder' and a.role in ('away1', 'away2')
   and i.folder_id = a.id;

update public.app_library_folders c
   set parent_id = k.id
  from public.app_cleanup_libx1 a
  join public.app_cleanup_libx1 k on k.kind = 'folder' and k.role = 'keep' || right(a.role, 1)
 where a.kind = 'folder' and a.role in ('away1', 'away2')
   and c.parent_id = a.id and c.deleted_at is null;

update public.app_library_folders f
   set organization_id = null, meeting_key = null
 where f.id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role in ('away1', 'away2'))
   and (f.organization_id is not null or f.meeting_key is not null);

update public.app_library_folders f
   set organization_id = coalesce(f.organization_id, (a.row_data->>'organization_id')::uuid),
       meeting_key = coalesce(f.meeting_key, a.row_data->>'meeting_key')
  from public.app_cleanup_libx1 a
  join public.app_cleanup_libx1 k on k.kind = 'folder' and k.role = 'keep' || right(a.role, 1)
 where a.kind = 'folder' and a.role in ('away1', 'away2')
   and f.id = k.id
   and ((f.organization_id is null and a.row_data->>'organization_id' is not null)
        or (f.meeting_key is null and a.row_data->>'meeting_key' is not null));

delete from public.app_library_folders f
 where f.id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role in ('away1', 'away2'))
   and f.deleted_at is null;

-- 조직이 아닌 폴더(tf)는 top3 바로 아래 맨 뒤로.
update public.app_library_folders f
   set parent_id = g.id,
       sort_order = (select coalesce(max(c.sort_order), 0) + 1 from public.app_library_folders c where c.parent_id = g.id and c.deleted_at is null)
  from public.app_cleanup_libx1 t
  join public.app_cleanup_libx1 g on g.kind = 'folder' and g.role = 'top3'
 where t.kind = 'folder' and t.role = 'tf' and f.id = t.id;

-- 2) 조직 폴더를 맨 위로, 맨 위 9개 앞 번호·차례 다시 매기기.
update public.app_library_folders f
   set parent_id = null
 where f.id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role = 'top4');

update public.app_library_folders f
   set name = '0' || right(b.role, 1) || '. ' || regexp_replace(f.name, '^[0-9][0-9.)-]*[[:space:]]*', ''),
       sort_order = right(b.role, 1)::int
  from public.app_cleanup_libx1 b
 where b.kind = 'folder' and b.role like 'top_' and f.id = b.id;

-- 3) 교육 주제 폴더 6개 만들기(공공교통은 이미 있는 빈 폴더) → 백업 표에 역할 기록 → 자료 옮기기.
insert into public.app_library_folders (workspace_id, project_id, parent_id, name, sort_order)
select e.workspace_id, e.project_id, e.id, v.name,
       (select coalesce(max(c.sort_order), 0) from public.app_library_folders c where c.parent_id = e.id and c.deleted_at is null) + v.cat
  from public.app_library_folders e
  join public.app_cleanup_libx1 b on b.kind = 'folder' and b.role = 'top6' and b.id = e.id
  cross join (values (1, '산별전환 교육'), (2, '총인건비제 교육'), (3, '재정·경영평가 교육'),
                     (5, '노동법·현장투쟁 교육'), (6, 'AI·기술 교육'), (7, '기타')) v(cat, name);

insert into public.app_cleanup_libx1 (kind, id, role, row_data)
select 'folder', o.id, 'cat' || v.cat, to_jsonb(o)
  from public.app_library_folders o
  join (values (1, '산별전환 교육'), (2, '총인건비제 교육'), (3, '재정·경영평가 교육'),
               (5, '노동법·현장투쟁 교육'), (6, 'AI·기술 교육'), (7, '기타')) v(cat, name) on v.name = o.name
 where o.parent_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role = 'top6')
   and o.deleted_at is null
   and o.xmin = pg_catalog.pg_current_xact_id()::xid;

update public.app_library_folder_items i
   set folder_id = c.id
  from public.app_cleanup_libx1 it
  join public.app_cleanup_libx1 c on c.kind = 'folder' and c.role = it.role
 where it.kind = 'item' and it.role like 'cat_'
   and i.document_id = it.id
   and i.folder_id = (it.row_data->>'folder_id')::uuid;

-- 사후 확인(같은 transaction). 다르면 전체 취소.
do $$
declare
  ws uuid;
begin
  select f.workspace_id into ws from public.app_operator_features f where f.feature = 'telegram' limit 1;
  if (select count(*) from public.app_cleanup_libx1 where kind = 'folder' and role like 'top_') <> 9
     or (select count(*) from public.app_cleanup_libx1 where kind = 'folder' and role in ('keep1', 'away1', 'keep2', 'away2', 'tf')) <> 5
     or (select count(*) from public.app_cleanup_libx1 where kind = 'folder' and role like 'cat_') <> 7
     or (select count(*) from public.app_cleanup_libx1 where kind = 'item' and role in ('stay', 'cat1', 'cat2', 'cat3', 'cat4', 'cat5', 'cat6', 'cat7')) <> 30
     -- 맨 위: 정확히 9개, 차례 1~9, 이름 'NN. '.
     or (select count(*) from public.app_library_folders o where o.workspace_id = ws and o.parent_id is null and o.deleted_at is null) <> 9
     or exists (select 1 from public.app_cleanup_libx1 b join public.app_library_folders o on o.id = b.id
                where b.kind = 'folder' and b.role like 'top_'
                  and (o.parent_id is not null or o.deleted_at is not null or o.sort_order <> right(b.role, 1)::int
                       or left(o.name, 4) <> '0' || right(b.role, 1) || '. '))
     -- 조직 폴더 아래 13개, 빠지는 폴더는 휴지통·빈 폴더, tf는 top3 아래.
     or (select count(*) from public.app_library_folders o
         where o.parent_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role = 'top4') and o.deleted_at is null) <> 13
     or exists (select 1 from public.app_cleanup_libx1 b join public.app_library_folders o on o.id = b.id
                where b.kind = 'folder' and b.role in ('away1', 'away2') and o.deleted_at is null)
     or exists (select 1 from public.app_library_folder_items i
                where i.folder_id in (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role in ('away1', 'away2')))
     or exists (select 1 from public.app_cleanup_libx1 t join public.app_library_folders o on o.id = t.id
                where t.kind = 'folder' and t.role = 'tf'
                  and o.parent_id is distinct from (select b.id from public.app_cleanup_libx1 b where b.kind = 'folder' and b.role = 'top3'))
     -- 합친 자료: 모두 남는 폴더에.
     or exists (select 1 from public.app_cleanup_libx1 it
                join public.app_cleanup_libx1 a on a.kind = 'folder' and a.id = (it.row_data->>'folder_id')::uuid
                join public.app_cleanup_libx1 k on k.kind = 'folder' and k.role = 'keep' || right(a.role, 1)
                left join public.app_library_folder_items i on i.document_id = it.id
                where it.kind = 'item' and it.role = 'merge' and i.folder_id is distinct from k.id)
     -- 교육 자료: 주제 자료는 그 주제 폴더에, 나머지는 교육 폴더 그대로. 주제별 개수가 지시 목록 이상.
     or exists (select 1 from public.app_cleanup_libx1 it
                join public.app_cleanup_libx1 c on c.kind = 'folder' and c.role = it.role
                left join public.app_library_folder_items i on i.document_id = it.id
                where it.kind = 'item' and it.role like 'cat_' and i.folder_id is distinct from c.id)
     or exists (select 1 from public.app_cleanup_libx1 it
                left join public.app_library_folder_items i on i.document_id = it.id
                where it.kind = 'item' and it.role = 'stay' and i.folder_id is distinct from (it.row_data->>'folder_id')::uuid)
     or exists (select 1 from (values ('cat1', 7), ('cat2', 2), ('cat3', 3), ('cat4', 2), ('cat5', 3), ('cat6', 2), ('cat7', 1)) v(role, need)
                where (select count(*) from public.app_cleanup_libx1 it where it.kind = 'item' and it.role = v.role) < v.need)
     -- 이번에 바뀐 줄은 백업 표에 있는 줄뿐(폴더·자료 연결), 프로필·자료 줄은 그대로.
     or exists (select 1 from public.app_library_folders o
                where o.xmin = pg_catalog.pg_current_xact_id()::xid
                  and not exists (select 1 from public.app_cleanup_libx1 b where b.kind = 'folder' and b.id = o.id))
     or exists (select 1 from public.app_library_folder_items i
                where i.xmin = pg_catalog.pg_current_xact_id()::xid
                  and not exists (select 1 from public.app_cleanup_libx1 b where b.kind = 'item' and b.id = i.document_id and b.role <> 'stay'))
     or exists (select 1 from public.app_profiles x where x.xmin = pg_catalog.pg_current_xact_id()::xid)
     or exists (select 1 from public.app_documents x where x.xmin = pg_catalog.pg_current_xact_id()::xid)
     or exists (select 1 from pg_class where oid = 'public.app_cleanup_libx1'::regclass and not relrowsecurity)
     or exists (select 1 from pg_policy where polrelid = 'public.app_cleanup_libx1'::regclass)
     or has_table_privilege('anon', 'public.app_cleanup_libx1', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('authenticated', 'public.app_cleanup_libx1', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('service_role', 'public.app_cleanup_libx1', 'select,insert,update,delete,truncate,references,trigger') then
    raise exception 'LIBRARY_FOLDER_TIDY_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261210090000', 'library_folder_tidy', array['LIBX1: operator workspace library folders one-time tidy (names matched by md5 only): two pairs of folders merged (items and child folders moved to the kept folder, org link and meeting key carried over only when empty, emptied folder moved to trash by the existing trash trigger), one folder moved out of the org folder, org folder moved to top level, top 9 folders renumbered, education items sorted into 6 new topic folders and 1 existing empty folder by title words; all touched folder and item rows copied to public.app_cleanup_libx1 (RLS on, no policy, no API grants) first; stops on any count or link mismatch; no other table, grant, policy, function or trigger change']);
commit;
