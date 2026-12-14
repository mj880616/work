# WORKNOTE 한 번 정리 — '업무 메모' 켜기 · 옛 하위 폴더 노트 옮기기 · 빈 옛 폴더 지우기

요청 #4393, 설계 `docs/design/work-notes-library.md` 6절. **화면 버튼 없이 CC가 한 번** 한다(AGENTS.md 4절 '한 번 정리'). 이 문서와 SQL은 준비만 한다 — 실행은 사용자 승인 뒤 CC가 승인형 DB workflow(dry-run → apply)로.

- 공개 저장소: 이 문서·SQL·PR·이슈에는 id·근거 코드·숫자만. 노트 제목·폴더 이름·조직 이름은 **CC 대화 안**에서만(사용자 본인 Claude 연결, 주인만) 본다(AGENTS.md 3절).
- 대상 작업공간: 운영자 허용 표 `app_operator_features`의 `nojo_words` 줄이 정확히 하나인 작업공간(이름·내용으로 고르지 않음). 하나가 아니면 멈춘다.

## 앞 조건

1. `20261214090000_work_notes_mirror` 적용(PR-1).
2. 노트 화면 PR(PR-2) 배포 — 켠 뒤 노트 화면에서 거울 폴더 손질이 새 함수로 가야 거절이 안 난다. 업무 자료 화면 PR(PR-3)은 없어도 된다.

## 순서

| 단계 | 무엇 | 길 | 남기는 것 |
| --- | --- | --- | --- |
| 1 | '업무 메모' 켜기 | 데이터 migration(아래 초안 1) — dry-run → apply | 숫자: 켠 폴더 1, 만든 거울 폴더 수 |
| 2 | 옮길 곳 표 뽑기 | `docs/ops/worknote-move-plan.sql`(SELECT만, id·근거만) → CC가 사용자 Claude 연결로 제목을 붙여 **CC 대화에만** 보임 | 근거별 줄 수 |
| 3 | 사용자 승인 | CC 대화: 고칠 줄만 말하면 됨. `none`(못 정함) 줄은 줄마다 고르거나 '업무 메모' 맨 위에 둠. `locked` 줄은 잠금을 잠깐 풀지 사용자가 정함 | — |
| 4 | 옮기기 | 데이터 migration(아래 초안 2) — 승인된 표의 id 줄만 | 숫자: 옮긴 수 / 건너뛴 수(그사이 옮겨짐) |
| 5 | 빈 옛 폴더 지우기 | 데이터 migration(아래 초안 3) — 휴지통 노트 포함 노트 0개인 옛 폴더만 | 숫자: 지운 폴더 수 / 남은 폴더 수 |
| 6 | 눈으로 확인 | 사용자가 노트 화면·업무 자료 화면을 한 번 봄 | — |

되돌리기: 1단계 = 사용자 화면 또는 `app_note_work_root_set(폴더, false)`(표시만 풀림). 4단계 = 초안 2를 '지금 폴더 ↔ 옮길 폴더'를 바꿔 다시(표를 CC 대화에 남김). 5단계 = 빈 폴더만 지우므로 노트 손실 없음(이름은 CC 대화 표에 남아 다시 만들 수 있음).

## 초안 1 — 켜기 (데이터 migration 본문, 짝 파일은 CC가 만들 때 함께)

`work_root` 표시는 사람이 붙일 수 없는 칸이라 migration(표 주인 권한)이 붙인다. 표시가 붙으면 트리거 `app_work_note_root`가 같은 거래에서 거울을 만든다.

```sql
-- 사전 조건(읽기 DO 블록): 대상 작업공간 하나, 그 작업공간에 work_root 없음, 맨 위·표시 없는 폴더 중 이름이 '01. 업무메모' 또는 '01. 업무 메모'인 것이 정확히 하나.
do $$
begin
  if (select count(*) from public.app_operator_features where feature = 'nojo_words') <> 1
     or exists (select 1 from public.app_note_folders f join public.app_operator_features o on o.workspace_id = f.workspace_id and o.feature = 'nojo_words'
                 where f.record_role = 'work_root')
     or (select count(*) from public.app_note_folders f join public.app_operator_features o on o.workspace_id = f.workspace_id and o.feature = 'nojo_words'
          where f.parent_id is null and f.record_role is null and f.name in ('01. 업무메모', '01. 업무 메모')) <> 1 then
    raise exception 'WORKNOTE_ROOT_ON_PREREQUISITE; stop';
  end if;
end
$$;
update public.app_note_folders f set record_role = 'work_root'
 where f.parent_id is null and f.record_role is null and f.name in ('01. 업무메모', '01. 업무 메모')
   and f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'nojo_words');
-- 사후(읽기 DO 블록): work_root 1개, 거울 폴더 수 = 그 작업공간 휴지통 밖 업무 자료 폴더 수(99단 넘는 것 제외), 다시 맞출 일 0.
```

이름이 둘 다 아니면 멈춘다 → CC 대화에서 사용자에게 지금 폴더 이름을 묻고 그 이름으로 바꿔 다시.

## 초안 2 — 옮기기 (승인된 줄만, id만)

`(노트 id, 지금 노트 폴더 id, 옮길 노트 폴더 id)`를 승인된 표에서 그대로 옮겨 적는다. 그사이 사람이 옮긴 노트(지금 폴더가 다름)는 건너뛴다. 하위 노트는 늘 상위 노트와 같은 폴더라 함께 옮긴다.

```sql
with plan(note_id, from_id, to_id) as (values
  ('00000000-0000-4000-8000-000000000000'::uuid, '00000000-0000-4000-8000-000000000000'::uuid, '00000000-0000-4000-8000-000000000000'::uuid)
  -- , (...) 승인된 줄마다 한 줄
), dest as (
  select p.note_id, p.from_id, f.id as to_id, f.name as to_name from plan p
    join public.app_note_folders f on f.id = p.to_id and f.record_role in ('work', 'work_root')
)
update public.app_notes n
   set metadata = n.metadata || pg_catalog.jsonb_build_object('folder_id', d.to_id, 'folder', d.to_name)
  from dest d
 where (n.id = d.note_id or n.parent_note_id = d.note_id
        or n.parent_note_id in (select c.id from public.app_notes c where c.parent_note_id = d.note_id))
   and n.metadata ->> 'folder_id' = d.from_id::text
   and n.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'nojo_words');
```

## 초안 3 — 빈 옛 폴더 지우기 (아래부터, 여러 번)

`work_root` 아래 거울이 아닌 폴더 중 **안에 노트가 하나도 없고(휴지통 노트 포함) 아래 폴더도 없는** 것만 지운다. 한 문장에 위·아래 폴더를 함께 지우면 '한 단 위로' 트리거와 부딪치므로, 같은 문장을 아래부터 여러 번(옛 나무 깊이만큼, 넉넉히 10번) 둔다. 노트가 남은 폴더는 그대로 두고 숫자만 보고한다.

```sql
delete from public.app_note_folders f
 where f.workspace_id = (select o.workspace_id from public.app_operator_features o where o.feature = 'nojo_words')
   and f.record_role is null
   and exists (with recursive up(id, lvl) as (select f.parent_id, 1 union all
                 select p.parent_id, up.lvl + 1 from public.app_note_folders p join up on p.id = up.id where p.parent_id is not null and up.lvl < 101)
               select 1 from up join public.app_note_folders r on r.id = up.id and r.record_role = 'work_root')
   and not exists (select 1 from public.app_note_folders c where c.parent_id = f.id)
   and not exists (select 1 from public.app_notes n where n.workspace_id = f.workspace_id and n.metadata ->> 'folder_id' = f.id::text);
-- 위 문장을 10번 되풀이. 사후: 남은 옛 폴더 수(노트가 남은 것) 숫자만.
```
