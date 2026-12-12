# DAY-합치기 — 홈 '오늘 한 일'과 '하루 기록' 합치기 (설계, 가안 확정)

📱 폰 가능. 이 문서는 설계다. 구현은 PR ①(DB·옮기기, ★DB 적용 CC★) → ②(화면) → ③(읽는 곳 맞추기, ★Edge CC★·DB 함수)로 나눈다.

- 처음 작성: 2026-12-12 DAY1(다안 추천). **고침: 2026-12-12 사용자 결정으로 가안 확정**(아래 0절).
- 요청: 요청 이슈 #4273(일상어 요약 — 공개 저장소라 원문·이름은 쓰지 않는다).
- 사용자 결정(2026-12-12 22:11, 규칙 PR #4280): 하루 기록도 AI 재료로 쓴다. AI에 보낼지 말지는 가르지 않는다(앞으로 묻지 않음).
- 사용자 지시(2026-12-12 22:12, 일상어 요약): ① 지금까지의 '오늘 한 일'을 그날 하루 기록에 넣는다 ② 앞으로 홈 '오늘 한 일'에 쓰면 하루 기록으로 간다 ③ 하루 기록 화면에서도 따로 입력·수정한다 ④ 홈에서도 하루 기록에 사진을 넣는다.
- 시안: [mockups/day-merge.html](mockups/day-merge.html)(다안 시절 시안 — 줄 목록·입력칸 모양은 그대로 참고, 🔒 표시는 쓰지 않는다).
- 표기: **[사실]** 저장소에서 확인함 / **[결정]** 사용자 결정 / **[추정]** 확인하지 못함.

---

## 0. 한눈에 [결정]

**가안(진짜로 합침)**: '오늘 한 일'의 원본은 그날 **하루 기록 하나**(`app_notes` `kind='diary'`, 하루 1행)다. '오늘 한 일' 줄 = 하루 기록 글(`raw_text`)의 빈 줄이 아닌 줄이다. 홈 칸 이름 '오늘 한 일'은 그대로 둔다.

- 홈 '오늘 한 일'에 쓴 줄은 그날 하루 기록 글 끝에 붙는다(새 편집기 글이면 `doc` 끝에 문단 하나도). 홈에서 줄 고치기·지우기는 그 줄만 바꾼다(옛 글의 빈 줄·다른 줄, 새 편집기 글의 다른 문단·서식은 그대로). 서식 있는 줄은 홈에서 고치지 않고 하루 기록에서 고치라고 알린다.
- 하루 기록 화면은 지금 편집기 그대로 같은 글을 통째로 입력·수정한다.
- 홈 '오늘 한 일' 칸에 [사진]: 하루 기록 화면과 같은 사진 길(`diary-data.js` `createDiary`·`uploadDiaryPhotos`, basket-files 한 장씩)로 그날 하루 기록에 넣는다.
- 하루 기록의 'AI에 보내지 않음' DB 제약(`app_notes_diary_private_check`)과 `ai-assist`의 일기 거절은 걷어 낸다. **주인만 RLS(`notes_owner_all`)는 그대로**다. 🔒 같은 구분 표시는 두지 않는다.
- 지난 '오늘 한 일'(`kind='work'` 행)은 한 번 정리 migration으로 그날 하루 기록에 넣는다. 옛 행은 지우지 않고 보존한다(표시만). 결과는 개수만 확인한다. 되돌리기 SQL을 둔다.
- 저녁 AI 초안(흐린 글씨)은 그대로 두고, '그날 줄 있음' 판정을 하루 기록 글의 줄로 한다(사진만 있는 하루 기록은 줄 없음).

다안(저장 그대로·🔒 구분)은 **폐기**했다. 폐기 이유: 사용자가 AI 재료를 가르지 않기로 결정해 다안이 지키려던 경계가 필요 없어졌고, 요청은 '진짜로 하나'다.

## 1. 지금 구조 [사실]

### 1-1. 두 기능

| | 오늘 한 일(업무일지) | 하루 기록(일기) |
| --- | --- | --- |
| 저장 | `app_notes` `kind='work'`, 하루 1행. 유일 색인 `app_notes_journal_day_unique (workspace_id, kind, journal_day)`(`20261017052234_journal_memo_notes_kind.sql`) | `app_notes` `kind='diary'`, 하루 1행(같은 색인) |
| 줄 | 별도 행이 아니다. `raw_text`에 줄을 줄바꿈으로 이어 담는다. 줄마다 1~300자, 하루 50줄, 첨부 없음(`app_notes_work_line_check`, `20261020051027_journal_work_lines.sql`). 앱 상수 `journal-data.js` `WORK_LINE_MAX`·`WORK_LINES_PER_DAY`, 쪼개기 `workLines` | 줄 개념이 없다. `raw_text` 20000자까지, 새 편집기 저장형 `doc`(jsonb), 사진 `attachments`(20장), 본문 사진 `metadata.body_photos`(`diary-data.js`) |
| AI·원장 | 재료로 쓴다. `ai_export_allowed` 기본값은 켜짐. 업무/개인은 저장하지 않고 쓸 때마다 AI가 가른다(`ai-assist kind=work_scope`) | **DB가 막는다.** `app_notes_diary_private_check (kind<>'diary' or ai_export_allowed=false)`. `ai-assist`도 `kind==='diary'`를 거절한다 |
| 잠금 | 없음 | `feature-lock.js` '하루 기록' 잠금 대상 |
| 쓰는 길 | `rt.api('/rest/v1/app_notes…')`(주인 RLS), `journal-data.js` `changeWorkDay` | 같은 REST 길, `diary-data.js` |
| 딸린 표 | `app_journal_drafts`(저녁 AI 초안, 하루 1행), `app_journal_next_week_sheets`, `app_journal_memorable*` | `app_diary_stars`(사진 별표), `app_photo_tag_items` |

### 1-2. 화면

| 화면 | 파일 | 하는 일 |
| --- | --- | --- |
| 홈 '오늘 한 일' 칸 | `app/journal.js`(`#journalRoot` 조립 한 곳, `journal-done-day`) | 한 줄 입력, 줄 목록(고치기·지우기), 끝낸 할 일, 저녁 AI 초안(흐린 글씨) |
| 홈 `journal-fill` | `app/home-day-fill.js`, `home-day-photos-model.mjs` | 오늘 사진(일기 사진 정보만 읽음), 읽을 만한 글, 이런 기록은 어때요?, [일기 쓰기] |
| 하루 기록 화면 | `app/diary.js`, `diary-data.js`, `diary-list.js`, `diary-doc.mjs`, `diary-context.js`, `diary-onedrive.js` | 그날 글(편집기)·사진·달력·목록. 그날 한 일 줄을 읽기만 하는 칸이 함께 보인다(`work-day-lines.js`, #1739) |
| 노트 → 하루 기록 보내기 | `app/diary-send.js` | 일기 본문 끝에 붙인다 |
| 달력 날짜 창 | `calendar-day-overflow.js` `readDayDone` | 그날 한 일 읽기 |

홈 순서(위→아래, `journal.js` 98~132행): 머리 줄 → 상태 줄 → 꾸준히 → [그날 일정 | 할 일] → **오늘 한 일** → `journal-fill`(오늘 사진…) → 주간보고 재료 → 잊지 말기 입구. **홈에는 일기 글 칸이 없다.**

## 2. 영향 조사 — 업무일지 글을 읽고 쓰던 곳과 가안 대응 [사실]

| 쓰는 곳 | 위치 | 가안 대응 | PR |
| --- | --- | --- | --- |
| 홈 '오늘 한 일' 읽기·쓰기 | `journal-data.js` `readWorkWeek`·`changeWorkDay`, `journal.js` | 하루 기록 행(`kind=diary`)을 읽고 쓴다. 줄 바꾸기는 새 `day-lines-model.mjs` 한 곳 | ② |
| 홈 [사진] | `journal.js` 오늘 한 일 칸 | 하루 기록 사진 길 재사용, 올린 뒤 '오늘 사진' 칸 다시 읽기(`home-day-fill.js` `refreshPhotos`) | ② |
| 하루 기록 화면·목록·달력 날짜 창의 '그날 한 일' 읽기 칸 | `work-day-lines.js`, `diary.js`·`diary-list.js`·`calendar-day-overflow.js` | 원본이 같아져 두 번 보이므로 칸과 파일을 없앰 | ② |
| 주간보고 재료(규칙) | `journal-weekly.js` `workLines(read.get(day))` | 홈이 읽은 같은 지도를 쓰므로 저절로 하루 기록 줄 | ② |
| 저녁 AI 초안 | `journal-draft-model.mjs`, `journal.js` `hasLine`, `ai-assist/journal-draft` '그날 work 행 있음' | 화면: 하루 기록 줄 있음으로 판정. 서버: 그날 하루 기록 글 줄 있음으로 | ②·③ |
| 업무/개인 가르기(AI) | `ai-assist` `work_scope`(그 주 `kind=work`) | 그 주 하루 기록 줄을 읽음 | ③ |
| 원장 자동 기록 | `ai-assist` `loadAutoSources`(`kind in (basket,note,work)`) | 하루 기록도 재료. 옮기기로 붙은 뒤 손대지 않은 하루 기록은 '본 것'으로만 적음(옛 work 행에서 이미 읽은 글이라 다시 AI에 보내지 않음) | ③ |
| 할 일 레이더·질문·일정 제목 재료 | `ai-assist` `kind in (basket,note,work)`·일기 거절 3곳 | 하루 기록 포함, 일기 거절 걷기 | ③ |
| 검색 | `app_search_records`(diary 제외) | 하루 기록 포함(DB 함수 교체) | ③ |
| Claude 연결 쓰기 | `web2_work_line_add`(`kind=work`에 씀) | 하루 기록에 줄을 붙이게(DB 함수 교체) | ③ |
| Claude 연결 읽기 | `web2_day_get` 등 | 하루 기록 그대로 읽음(바꿀 것 없음) | — |
| 백업 | Edge `record-backup`(`app_notes` 전체) | 바꿀 것 없음 | — |
| 돌아보기 #4216(열린 PR) | 업무일지 줄 읽음 | 그 PR이 하루 기록 줄을 읽게 맞춰야 함(범위 밖 발견사항으로 넘김) | — |
| 말로 남기기 #4244(열린 PR) | 넣을 곳 칩 [하루 기록] | 그대로 하루 기록 끝에 한 줄 — 같은 저장 | — |

## 3. 입력 방식

**[결정] 홈은 지금처럼 한 줄 입력칸 + 줄 목록, 하루 기록 화면은 지금 편집기(글 상자) 그대로.** 이유: 두 곳 모두 사람이 이미 손에 익은 방식이라 새로 배울 것이 없고, 홈에서는 한 줄 쓰고 Enter가 가장 손이 덜 가며, 긴 글·사진·서식은 하루 기록 편집기가 이미 한다. 저장은 같은 행 하나라 어느 쪽에서 써도 다른 쪽에 보인다.

## 4. 단계별 PR(줄 세우기)

| 단계 | 내용 | 정지 지점 |
| --- | --- | --- |
| ① DB | `20261213010000_diary_ai_open`(제약 걷기·하루 기록 AI 재료 켬), `20261213020000_day_merge_work_to_diary`(옮기기, 개수만, 옛 행 보존) + 짝 파일 + 로컬 PostgreSQL 시험 | DB(승인형 workflow). 순서: ①-가 → ② 배포 → ①-나 |
| ② 화면 | 홈 입력·사진 → 하루 기록, 줄 모델, 하루 기록 쪽 중복 칸 없앰, 업데이트 기록 | 없음(①-가 적용 뒤 배포) |
| ③ 읽는 곳 | `ai-assist`(초안·가르기·원장·레이더·질문), 검색·Claude 쓰기 DB 함수 | ★Edge CC★, DB |

## 5. 남은 위험·범위 밖

- 하루 기록 글은 20,000자까지다. 붙이면 넘는 날이 있으면 ①-나 사전 확인이 멈춘다(그날은 사람이 정리 뒤 다시).
- ① 적용 뒤 열려 있던 옛 화면(새로 고치지 않은 홈)이 옛 업무일지 행에 쓸 수 있다 — ② 배포 뒤 ①-나를 적용하는 순서로 줄인다.
- 돌아보기 #4216은 아직 업무일지 줄을 읽는다(범위 밖, 그 PR에서 맞출 것).

## 재발 방지 점검 (docs/design/regression-checklist.md)

| 묶음 | 해당 항목 | 이 기능의 대응 | 지키는 시험(없으면 새로 넣을 시험) |
| --- | --- | --- | --- |
| 1 메뉴·우클릭·꾹 누르기 | RC1-01, RC1-02, RC1-04 | 줄 메뉴는 공용 부품, 세 입구 같은 항목(고치기·옮기기·지우기), 넓은 화면 ⋯ 없음 | `row-menu-screens.mjs` 표에 '하루 기록 줄'·'홈 오늘 한 일 줄' |
| 2 고르기·끌기 | 해당 없음 | 1단계는 줄 끌어 순서 바꾸기 없음 | — |
| 3 뒤로가기·스와이프·탭 | RC3-01, RC3-03 | `하루 기록 ›` → 뒤로 한 번 = 홈 그 자리. 줄 고치기는 제자리라 뒤로가기 대상 아님 | 새 `journal.spec.mjs` DAY-합치기 시험 '뒤로 한 번 홈' |
| 4 팝업·하단바 겹침 | RC4-01 | 입력칸이 폰 자판·하단바에 가리지 않음(하루 기록 화면 맨 아래 고정 입력칸은 하단바 위) | `journal.spec.mjs` DAY-합치기 시험 412 폭 자판 열림 |
| 5 깜박임·처음 그리기 | RC5-01, RC5-02 | work·diary 두 행을 다 받은 뒤 줄 목록을 한 번 그림(늦은 쪽 기다림, 덮어쓰기 없음). 저장 뒤 다시 그려도 초점·스크롤 유지. 그리기 주인은 `day-lines` 하나 | `screen-open-once.spec.mjs`에 하루 기록 + `journal.spec.mjs` DAY-합치기 시험 '400ms 뒤 같은 HTML' |
| 6 글자·버튼·콤팩트·안내문·색 | RC6-01, RC6-02, RC6-03 | `--ds-*`만, 줄 높이 촘촘, [사진] 단추는 기존 [저장] 옆 같은 크기, 안내문 없음 | `css-token-check.test.mjs`, `visual-baseline` 홈·하루 기록 PC·폰 갱신 |
| 7 저장 | RC7-01, RC7-02 | 모두 서버(지금 REST 길), 기기 저장 없음, 지우기 뒤 [되돌리기] 한 줄 | `journal.spec.mjs` DAY-합치기 시험 'PATCH 본문 확인'·'되돌리기' |
| 8 휴지통·지우기 | 8절 | 줄 지우기는 그 행의 줄만 뺌(행 지우지 않음), 되돌리기 알림 | 같은 시험 |
| 9 폰 앱·키보드·폴드 | 9절 | Enter 저장, Shift+F10 메뉴, 폴드 두 단에서 칸 자리 그대로 | `home-fold-two-cols.spec.mjs` 그대로 통과 |
| 10 날짜 입력·파일 | 해당 없음 | 사진 넣기는 지금 사진 칸 그대로 | — |
| 11 글자 잘림·꺾임·넘침 | 11절 | 긴 줄은 줄바꿈(가로 넘침 없음), 긴 문단은 요약 한 줄 + 펼침 | `journal.spec.mjs` DAY-합치기 시험 412 넘침 없음 |
| 12 화면 말 | RC12-01 | '오늘 한 일'·'하루 기록'·'나만'·'긴 글로 쓰기'를 `ui-words.md`에 | `ui-words.test.mjs` |
| 13 확인 공백 | 13절 | 폰 자판이 열릴 때 입력칸 위치(실기기) | 실기기 |
| 경계(이 설계 고유) | — | 주인만 RLS 그대로, 다른 작업공간 거절 | `tests/auth-handoff/day-merge-db.test.mjs` |

## 원장 반영

- 행 이름: `DAY-합치기`
- 상태: 가안 확정(사용자 결정 2026-12-12 22:11·22:12). 구현 PR ①·②·③ 진행.
- 한 줄 요약: 홈 '오늘 한 일'의 원본을 그날 하루 기록 하나로 합친다. 지난 '오늘 한 일'은 하루 기록으로 옮기고(옛 행 보존), 하루 기록도 AI 재료로 쓴다.
- 사용자 결정 사항: 하루 기록 AI 재료 사용·가르지 않음(22:11), 합치기 네 가지(22:12). 다안 폐기.
