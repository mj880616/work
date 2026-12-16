-- SELECT only. WORKNOTE 6절 2단계(요청 #4393): '업무 메모' 옛 하위 폴더 안 노트를 업무 자료의 어느 폴더(거울)로 옮길지 '옮길 곳 표'를 뽑는다.
-- 앞 조건: 20261214090000_work_notes_mirror 적용, 사용자 작업공간의 '업무 메모'가 켜져 있음(1단계 — docs/ops/worknote-cleanup.md).
-- 내보내는 칸은 id·근거 코드·숫자뿐이다: 노트 제목·본문·폴더 이름·조직 이름은 결과에 넣지 않는다(공개 저장소·운영자 조회 금지, AGENTS.md 3절).
--   이름 비교는 SQL 안에서만 한다. 사람이 볼 '제목 붙은 표'는 사용자 본인의 Claude 연결(주인만)로 CC 대화 안에서만 만든다(이슈·PR·문서에 올리지 않음).
-- 대상 작업공간: 운영자 허용 표의 nojo_words 줄이 정확히 하나인 작업공간(이름·내용으로 고르지 않음). 둘 이상·없으면 결과 0줄.
-- 근거 차례(위가 먼저, 설계 6절): org_link(확정 연결 조직 → 그 조직 짝 업무 자료 폴더) → area_name(확정 연결 사업 영역 이름 = 업무 자료 폴더 이름, 하나뿐일 때)
--   → folder_name(지금 옛 하위 폴더 이름 = 업무 자료 폴더 이름, 띄어쓰기·앞 번호 '01. ' 무시, 하나뿐일 때) → tag_name(태그 = 업무 자료 폴더 이름, 하나뿐일 때) → none(못 정함).
-- locked = 노트가 잠긴 노트 폴더(또는 그 아래) 안에 있음 → 커넥터가 거절하므로 사용자가 잠금을 잠깐 풀지 정한다.
with recursive target as (
  select f.workspace_id as ws from public.app_operator_features f
   where f.feature = 'nojo_words' and (select count(*) from public.app_operator_features g where g.feature = 'nojo_words') = 1
),
root as (
  select n.id, n.workspace_id from public.app_note_folders n join target t on t.ws = n.workspace_id where n.record_role = 'work_root'
),
-- 옛 하위 폴더: work_root 아래(몇 단이든) 거울이 아닌 폴더.
old_tree(id, top_id, lvl) as (
  select c.id, c.id, 1 from public.app_note_folders c join root r on c.parent_id = r.id where c.record_role is null
  union all
  select c.id, o.top_id, o.lvl + 1 from public.app_note_folders c join old_tree o on c.parent_id = o.id where c.record_role is null and o.lvl < 100
),
lib as (
  select f.id, f.organization_id,
         regexp_replace(regexp_replace(lower(f.name), '^[0-9]+\.\s*', ''), '\s', '', 'g') as key
    from public.app_library_folders f join target t on t.ws = f.workspace_id where f.deleted_at is null
),
lib_unique as (select key, min(id::text)::uuid as id from lib group by key having count(*) = 1),
notes as (
  select n.id, (n.metadata ->> 'folder_id')::uuid as folder_id, n.tags, n.workspace_id
    from public.app_notes n join old_tree o on o.id::text = n.metadata ->> 'folder_id'
   where n.kind = 'note' and n.deleted_at is null and n.record_kind is null and n.parent_note_id is null
),
org_pick as (
  select x.id as note_id, min(f.id::text)::uuid as lib_id, count(distinct f.id) as n
    from notes x join public.app_record_links l on l.note_id = x.id and l.status = 'confirmed' and l.organization_id is not null
    join lib f on f.organization_id = l.organization_id
   group by x.id
),
area_pick as (
  select x.id as note_id, min(u.id::text)::uuid as lib_id, count(distinct u.id) as n
    from notes x join public.app_record_links l on l.note_id = x.id and l.status = 'confirmed' and l.project_id is not null
    join public.app_spaces s on s.id = l.project_id
    join lib_unique u on u.key = regexp_replace(regexp_replace(lower(s.name), '^[0-9]+\.\s*', ''), '\s', '', 'g')
   group by x.id
),
folder_pick as (
  select x.id as note_id, u.id as lib_id
    from notes x join old_tree o on o.id = x.folder_id
    join public.app_note_folders f on f.id = o.id
    join lib_unique u on u.key = regexp_replace(regexp_replace(lower(f.name), '^[0-9]+\.\s*', ''), '\s', '', 'g')
),
tag_pick as (
  select x.id as note_id, min(u.id::text)::uuid as lib_id, count(distinct u.id) as n
    from notes x cross join lateral unnest(x.tags) t(tag)
    join lib_unique u on u.key = regexp_replace(regexp_replace(lower(t.tag), '^[0-9]+\.\s*', ''), '\s', '', 'g')
   group by x.id
),
locked as (
  select x.id as note_id from notes x
   where exists (
     with recursive up(id, lvl) as (
       select x.folder_id, 1
       union all
       select f.parent_id, up.lvl + 1 from public.app_note_folders f join up on f.id = up.id where f.parent_id is not null and up.lvl < 101
     )
     select 1 from up join public.app_note_folder_locks k on k.folder_id = up.id)
),
plan as (
  select x.id as note_id, x.folder_id as now_folder_id,
         coalesce(case when op.n = 1 then op.lib_id end, case when ap.n = 1 then ap.lib_id end, fp.lib_id, case when tp.n = 1 then tp.lib_id end) as lib_folder_id,
         case when op.n = 1 then 'org_link' when ap.n = 1 then 'area_name' when fp.lib_id is not null then 'folder_name'
              when tp.n = 1 then 'tag_name' else 'none' end as reason,
         (lk.note_id is not null) as locked
    from notes x
    left join org_pick op on op.note_id = x.id
    left join area_pick ap on ap.note_id = x.id
    left join folder_pick fp on fp.note_id = x.id
    left join tag_pick tp on tp.note_id = x.id
    left join locked lk on lk.note_id = x.id
)
select p.note_id, p.now_folder_id, p.lib_folder_id,
       (select m.id from public.app_note_folders m join target t on t.ws = m.workspace_id
         where m.record_role = 'work' and m.record_ref = p.lib_folder_id) as to_note_folder_id,
       p.reason, case when p.reason in ('org_link', 'folder_name') then '높음' when p.reason = 'none' then '-' else '보통' end as sure,
       p.locked
  from plan p
 order by p.reason, p.now_folder_id, p.note_id;
