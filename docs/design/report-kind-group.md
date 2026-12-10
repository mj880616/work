# 사업 보고 영역 폴더 안 종류 묶음 (NTK1, 요청 #4081)

상태: 설계·시안(이 PR). 구현은 이 PR 위에 줄 세운 PR에서 한다.
시안: `docs/design/mockups/report-kind-group.html`(폰 412 · PC 1280).

## 0. 사용자 결정 (12/11 07:02)

- 사업 보고 노트가 영역 폴더(노트 › 사업 보고 › 영역)에 수백 개 쌓여도 찾기 쉽게, **영역 폴더 안을 종류별로 묶어 보인다**. 폴더를 더 만들지 않는다.
- 종류 6가지: **정기 회의 · 산하조직 · 교섭·협의 · 투쟁·행동 · 국회·정책 · 기타**.
- **분류는 자동이 핵심**. 사용자가 손으로 옮기지 않는다. 사람이 고친 값은 남고 다시 덮지 않는다.
- 저장할 때마다 저절로(버튼 없음), 옛 기록은 한 번 소급(migration, 개수만 출력).

## 1. 먼저 찾은 기존 구조 (같은 목적 구조 먼저, AGENTS.md 4절)

| 구조 | 어디 | 이번에 쓰는 법 |
| --- | --- | --- |
| 사업 보고 '분류' `app_meetings.activity_kind` (meeting·policy·negotiation·press·assembly·struggle·education·other, 기본값 `meeting`) | `20261022182319_bizreport_activity_kind.sql`, 화면 `report-list-read.js` 등 | **다시 쓰지 않는다.** 기본값이 `meeting`이라 기존 행 거의 전부가 '회의'로 들어 있어 사람이 고른 값과 기본값을 가를 수 없고, 칸 뜻(활동 종류)도 '묶어 보기 종류'와 다르다(예: 정기 회의 = 반복 여부). 다만 ② 낱말 규칙의 보조 신호로 쓴다(3절). |
| 회의 이름 묶음 노트 `app_notes.record_kind = 'report_series'` | NTR5 `20261210230000_report_area_round_titles.sql`, NTR6 `20261211020000_report_series_one_note.sql` | ① '같은 회의 이름 2회 이상' 판단과 화면의 '정기 회의' 묶음이 이 묶음 노트를 그대로 쓴다(묶음 노트 아래 회차 노트는 지금처럼). |
| 사업 영역 자동 채우기(NTR5: 사람이 넣은 값은 덮지 않음) | NTR5 거울 함수 | 같은 원칙: 기계가 정한 값만 다시 계산하고, 사람이 정한 값(`report_group_by = 'user'`)은 손대지 않는다. |
| 노트 폴더 정렬 `app_note_folders.note_sort`·작업공간 `note_sort` (#4044) | `20261211000000_note_folder_note_sort.sql`, `note-folders-data.js`, `view-prefs.js` | 묶음 **안**의 순서는 최신 위 고정. 폴더 정렬 설정('내가 정한 순서' 포함)은 묶음을 켜지 않은 보통 폴더에서만 그대로 쓴다. |
| 사람별 서버 설정 `app_profiles.custom_words` | `girok-custom-words.md` | 낱말 표를 같은 자리(내 프로필 행, 기존 owner RLS)에 둔다. 새 칸 `app_profiles.report_group_words`(jsonb). |
| 서버 AI `ai-assist` | Edge 함수 | ③ 남은 것만 고른다(새 동작 `report_group`). |

## 2. 저장 (DB, ★적용은 CC★)

`public.app_meetings`에 칸 3개(새 표·새 정책 없음, 기존 owner 정책 그대로).

| 칸 | 값 | 뜻 |
| --- | --- | --- |
| `report_group` | `regular` · `branch` · `negotiation` · `action` · `policy` · `other` 또는 null | 정기 회의 · 산하조직 · 교섭·협의 · 투쟁·행동 · 국회·정책 · 기타. null = 아직 안 정함(화면은 기타 묶음에 둔다) |
| `report_group_by` | `series` · `word` · `ai` · `none` · `user` 또는 null | 누가 정했나. `series`·`word`·`ai`·`none` = 기계, `user` = 사람 |
| `report_group_why` | 80자 이하 글 또는 null | AI가 고른 이유 한 줄(화면 ⋯ 메뉴 [종류 바꾸기]에 작게 보임). 기록 내용 원문은 넣지 않는다 |

- 검사(check)로 값 목록을 묶는다. `report_group_by = 'user'`이면 `report_group`은 null이 아니다.
- 화면 글자는 앱 한 곳(`app/report-group-model.mjs`)에서만 정한다. DB 값과 칸 id가 같은지 시험으로 맞춘다.

`public.app_profiles`에 칸 1개: `report_group_words jsonb null` — 사람마다 고친 낱말 표(4절). null = 기본 표.

## 3. 자동 분류 순서 (결정적 규칙 먼저, AI는 남은 것만)

한 보고(회의 행)마다, `report_group_by`가 `user`가 **아닐 때만** 다시 정한다.

1. **정기 회의**: 같은 작업공간·같은 회의 이름(`series_name`, 비면 제목)이 휴지통 밖에 2회 이상 → `regular` / `series`. 묶음 노트(`report_series`)가 생기는 조건과 같다. 두 번째 회차가 저장되면 첫 회차도 함께 `regular`가 된다(사람 값이 아닌 것만).
2. **낱말 규칙**: 제목 + 회의 이름에 낱말이 들어 있으면(표의 위 줄이 먼저) → 그 종류 / `word`.

   | 종류 | 기본 낱말 |
   | --- | --- |
   | 투쟁·행동 | 기자회견 · 집회 · 선전전 · 결의대회 · 총궐기 |
   | 산하조직 | 총회 · 간담회 · 교육 · 지부 · 지회 · 산별 |
   | 교섭·협의 | 면담 · 협의 · 교섭 · 부처 · 장관 · 대통령실 (정부 부처, 7절) |
   | 국회·정책 | 국회 · 토론회 · 기고 · 정책 · 법안 |

   - 보조 신호: 낱말이 하나도 안 맞을 때 `activity_kind`가 사람이 바꾼 값(`struggle`→투쟁·행동, `negotiation`→교섭·협의, `assembly`·`policy`→국회·정책, `education`→산하조직)이면 그 종류 / `word`. `meeting`·`press`·`other`는 신호로 쓰지 않는다(기본값과 구분 불가).
   - 낱말 표는 사람마다 서버 설정(`app_profiles.report_group_words`)으로 고친다. 모양: `{"action":["…"],"branch":["…"],"negotiation":["…"],"policy":["…"]}` — 종류마다 낱말 30개·낱말 20자까지, 서버 검사. 화면은 설정 › 내 이름 바꾸기 아래 '사업 보고 묶음 낱말' 한 칸(구현 PR 2).
3. **AI**: 1·2에서 못 정한 것은 `report_group = null`, `report_group_by = null`로 둔다(화면은 기타 묶음). 앱이 사업 보고를 **저장한 뒤** `ai-assist`의 `report_group`을 부른다(버튼 없음, 기다리지 않음). 서버가 그 작업공간의 `report_group_by is null`인 보고를 저장한 것 먼저 최대 20개 골라 종류 하나와 이유 한 줄을 받고, 다시 `report_group_by is null`인 것만 고친다(그 사이 사람이 고쳤으면 덮지 않음). 옛 기록의 남은 것도 저장할 때마다 20개씩 저절로 줄어든다.
   - AI에 보내는 것은 그 사용자 본인 작업공간의 제목·회의 이름뿐(본문·참석자 보내지 않음). 사용자 로그인으로만 부르고, 서버가 `auth.uid()`의 작업공간만 고른다.
   - 결과 묶음 화면은 다음에 폴더를 열 때 반영된다(열린 화면을 나중에 덮어 그리지 않음, AGENTS.md 4절).
4. **기타**: AI도 모르면(또는 AI 실패·꺼짐이 3번) `other` / `none`.

- **사람이 고치면**: 노트 ⋯ 메뉴 [종류 바꾸기] → `report_group` = 고른 값, `report_group_by = 'user'`, 이유 지움. 그 뒤 저장·소급·AI 어느 것도 덮지 않는다. [자동으로 되돌리기]를 고르면 `report_group_by = null`로 바꾸고 1→2를 다시 계산.
- 묶음 노트(정기 회의)의 [종류 바꾸기]는 그 회의 이름 회차 전체에 사람 값으로 적용한다(묶음 노트와 회차가 따로 놀지 않게). 정기 회의에서 빼면 회차들은 고른 종류 묶음 안에서 **묶음 노트 그대로** 보인다.

### 어디서 계산하나 (한 곳)

- DB 함수 `private.app_report_group_auto(p_meeting uuid)` 하나가 1·2를 계산한다. `app_meetings`의 BEFORE INSERT/UPDATE 트리거(제목·회의 이름·`activity_kind`·휴지통 칸이 바뀔 때만)와 소급이 이 함수만 부른다. 같은 회의 이름의 다른 회차를 `regular`로 맞추는 일은 AFTER 트리거가 한다(사람 값 제외).
- 화면·Edge는 분류 규칙을 따로 갖지 않는다(낱말 표 기본값은 화면 설정 칸에 보여 주려고 모델 파일에도 있고, DB 함수와 같은지 시험으로 맞춘다).

### 소급 (한 번, migration)

- 휴지통 밖 모든 보고에 1·2를 계산한다(사람 값은 아직 없음). 남은 것은 null로 둬 3의 저장 때 AI가 줄인다.
- migration 출력은 **종류별 개수만**(`regular n, branch n, …, 남음 n`). 제목·내용은 출력하지 않는다(AGENTS.md 3절 남의 기록 안 봄).
- 되돌리기: 칸 3개·트리거·함수를 지운다(값만 담은 칸이라 다른 데이터 영향 없음).

## 4. 화면

- **영역 폴더**(사업 보고 › 영역 폴더, `private.app_record_note_folder`가 만든 폴더)를 열면 노트 목록을 종류 묶음으로 보인다. 보통 폴더·'사업 보고' 바로 위 폴더는 지금 그대로.
- 묶음 순서: 정기 회의 · 산하조직 · 교섭·협의 · 투쟁·행동 · 국회·정책 · 기타. 빈 묶음은 그리지 않는다.
- 묶음 머리: 이름 + 개수(오른쪽), 누르면 접기·펴기(`<details>`, 키보드 가능). 접힘 상태는 서버 화면 설정(`view_prefs`의 `report_group_open`, 폴더마다)로 남긴다. 처음은 모두 펼침.
- 묶음 안: 최신(회의 일시) 위. **정기 회의** 묶음 안은 회의 이름 묶음 노트 한 줄씩(최근 회차 일시 순), 펼치면 회차 노트(지금처럼). 다른 묶음은 회차 노트 한 줄씩.
- 사업 보고 노트가 아닌 보통 노트(사람이 영역 폴더에 만든 노트)는 묶음 위에 지금 정렬대로.
- 한 줄 모양·높이·글자는 지금 노트 목록 줄 그대로(`--ds-text-row`·`--ds-text-meta`). 묶음 머리는 `--ds-text-meta` 굵기 보통, 색 `--kptu-muted`. 새 px 값 없음.
- 노트 ⋯ 메뉴(사업 보고 노트·묶음 노트에만): **[종류 바꾸기]** → 6가지 고르기 + [자동으로 되돌리기](사람 값일 때만). 기계가 정한 값이면 고르기 아래 작게 '자동: 낱말 「집회」' / 'AI: 이유 한 줄'.
- 찾기·고르기·끌기: 묶음은 보기만 바꾼다. 여러 개 고르기·끌어 옮기기는 지금 목록 동작 그대로(`docs/design/standard-interactions.md`), 묶음 사이로 끌어 놓으면 [종류 바꾸기]와 같다(사람 값). 폴더 밖으로 옮기는 동작은 지금 그대로.
- 화면은 한 번에 최종 모양으로 그린다: 노트 목록을 읽을 때 회의 행의 `report_group`을 함께 읽어(같은 요청) 묶음을 만든 뒤 그린다. 늦게 덮어쓰기 없음.

## 5. 권한·보안

- 새 표 없음. 기존 `app_meetings`·`app_profiles` owner RLS 그대로(정책·grant 변경 없음, anon·PUBLIC 권한 없음).
- 트리거 함수는 `security definer`·`search_path = ''`, 같은 작업공간 안에서만 센다(다른 작업공간 행을 읽지 않음).
- `ai-assist` `report_group`: 로그인 필수(코드 인증, verify_jwt 그대로), 작업공간은 서버가 `auth.uid()`로 정한다(클라이언트가 보낸 id를 믿지 않음). AI 사용량은 기존 ai-assist 한도·기록을 그대로 탄다.
- 공유(COLLAB)로 본 남의 노트에는 [종류 바꾸기]가 없다(보기만). 운영자는 개수만 본다.

## 6. PR 줄 세우기

1. **이 PR**: 설계·시안(문서 전용).
2. **구현 PR A (DB)**: migration(칸 3개 + `app_profiles.report_group_words` + 자동 함수·트리거 + 소급, 개수만 출력) + 짝 파일 5개(precheck·snapshot·postcheck·rollback·summary). ★DB 적용은 CC★. 시험: DB 규칙 시험(낱말·정기 회의·사람 값 안 덮음), 모델 파일과 DB 기본 낱말 표 같음.
3. **구현 PR B (화면 + ai-assist)**: 영역 폴더 묶음 보기, ⋯ 메뉴 [종류 바꾸기], 설정 낱말 칸, 저장 뒤 ai-assist 부르기. Edge는 코드만(배포는 CC). 시험: 묶음 그리기·접기·개수·최신 위·⋯ 메뉴, standard-interactions 표 한 줄, release-notes.

A가 운영에 적용되기 전에는 B의 화면이 칸 없음을 견디도록(칸이 없으면 지금처럼 묶음 없이) 하지 않는다 — B는 A 적용 뒤 merge한다(줄 세우기).

## 7. 열린 질문 (구현 중 결정 장부에 없으면 기본값으로 진행)

- 정부 부처 낱말 끝 일치(○○부)는 '간부'·'지부' 같은 오판이 생길 수 있다 → 기본 표에서는 부처 이름 목록 대신 '부처'·'장관'·'청와대'·'대통령실'을 쓰고 끝 일치는 하지 않는다(구현 PR A 기본값). 사람이 표에 직접 더할 수 있다.
- 한 보고가 두 종류 낱말을 모두 가지면 표 위 줄(투쟁·행동 → 산하조직 → 교섭·협의 → 국회·정책)이 이긴다.
