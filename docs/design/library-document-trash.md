# 자료실 자료 휴지통(`document`) 설계 — 읽는 길 전수와 줄 세우기

이슈 #3636(휴지통 통일)의 마지막 남은 것. `docs/design/trash-standard.md` 2절 순위 3·6-2의 5번("자료실 자료, Edge 33곳 전수 — 별도 설계 문서부터")이 이 문서다.
2026-12-16 main(`1abe325`) 저장소 원문으로 조사했다(코드 변경 없음). 이 문서 뒤 DB·Edge·화면 PR을 아래 5절 순서로 줄 세운다.

> **진행(2026-12-17, 작업 세션 ALL124-I): ① Expand PR 올림** — migration `20261217150000_document_trash_cols`(칸 `deleted_at` + 숨김 정책 `app_documents_trash_hidden` + `app_cloud_find_in` 거르기 + 공용 참조 확인 `public.app_document_file_refs`) 및 Edge: 서버 키 읽기 5곳(`document-actions` 글자 읽기·`library-files` 교체 둘·`document-ai-index`·`workspace-drive` 열기 검사·`_shared/hwp-edit` 편집 대상)에 `deleted_at` 거르기, 함정 세 곳(`basket-files/note-delete`·`google-calendar/event-files`·`meeting-transcribe` 녹음 '저장함' 표시)을 공용 참조 확인 함수로. 함정 넷째 `document-actions/file-rename.ts`(사용자 토큰 이름 바꾸기)는 5절 '정할 것'이라 ②에서 정한 뒤 고친다. `registeredDocument`(같은 파일 다시 넣기)·`app_meeting_join_*`(합치기)도 정할 것이라 ①에서는 그대로(아직 휴지통 자료가 없어 동작 같음). 시험: `tests/auth-handoff/document-trash-cols-db.test.mjs`, `tests/security/document-trash-readers.test.mjs`.

> **진행(2026-12-18, 작업 세션 TRASHDOC2): ①은 DB 적용·Edge 배포 끝. ② 휴지통 길 PR** — migration `20261218100000_document_trash_db`(가로채기 트리거 + 휴지통 함수 종류 `document` + 색인) 및 Edge `document-actions`: [삭제]는 `deleted_at`만 채움, 새 action `purge`(휴지통 자료만, 공용 `_shared/document-purge.ts`).
> 정한 것(모두 위 표의 권장안, 합치기 하나만 다름 — CC 검토 대상):
> - `registeredDocument`: 같은 파일이 휴지통에만 있으면 새로 만들지 않고 '휴지통에서 되살려 주세요'(`DOCUMENT_IN_TRASH`). 자료실 나무 자동 등록(`library-files` `drive-auto`)은 서버 키로 휴지통까지 보므로 지운 자료가 저절로 다시 들어오지 않는다.
> - `checkDocumentAccess`: 휴지통 자료는 열지 않음(① 그대로). 이름 바꾸기: 같은 파일을 쓰는 휴지통 자료 행 이름도 맞춤.
> - `app_meeting_join_*`: **바꾸지 않음**. 합칠 때 휴지통 자료도 남는 보고로 함께 옮겨 가야, 되살렸을 때 휴지통에 간 옛 보고가 아니라 합친 보고에 붙는다.
> - 가로채기는 로그인한 사람의 지우기에만 건다. 서버 키 지우기까지 휴지통으로 돌리면 회의 합치기 되돌리기가 지운 자료 행이 휴지통에 남았다가 30일 뒤 녹음 원본까지 Drive 휴지통으로 보낸다.
> - 영구 삭제 때 같은 파일을 다른 자료(휴지통·이전 파일 포함)·할 일이 쓰면 Drive 원본은 둔다.

> **③ 화면 PR(2026-12-18)**: 자료 [삭제](줄 ⋯·우클릭·폰 밀기·Delete·고른 여럿, 사업 보고 자료·사진)는 묻지 않고 휴지통으로 + [되돌리기](`library-trash.js` → 공용 `trash-actions.js`). 업무 자료 폴더 나무 맨 아래(나무가 없는 폰·다른 묶기는 목록 맨 아래, 두 칸은 칸마다 맨 아래) '휴지통 N' → 공용 휴지통 창, 우클릭 [휴지통 비우기](C15), 사업 관리 보관 창 [휴지통] 탭 종류 '업무 자료'. 6초 뒤 영구 삭제하던 길과 그 안내(`document-delete.js`·`library-delete-many.mjs`)는 지웠다.

> **④ 30일 자동 비우기 PR(2026-12-18)**: SQL cron은 Drive를 못 다루므로(명령 안 외부 주소 호출 금지, `docs/ops-db-workflow.md`) 이미 있는 매일 예약 `.github/workflows/library-prev-prune.yml`에 `document-trash` 일을 더해 `drive-summary` `POST ?action=document_trash_purge`(크론 비밀값만)를 부른다. 지우는 길은 사람이 [영구 삭제]를 누를 때와 같은 `_shared/document-purge.ts`. 작업공간마다 그 주인·그 Drive 연결로만, 하룻밤 200개까지 작업공간을 돌아가며. Drive 연결이 끊긴 작업공간의 파일 달린 자료는 연결될 때까지 휴지통에 남는다. 답·실행 기록에는 개수만.

## 1. 지금(바꾸기 전 — 2026-12-16 조사)

- 자료 줄 [삭제]: 화면은 6초 '삭제 대기 [되돌리기]'(`library-upload.js` `luQueueDelete`) 뒤 Edge `document-actions` `deleteDocument`가 **자료 행을 영구 삭제**하고, 일반 자료의 Drive 원본은 Drive 휴지통으로 보낸다. 6초가 지나면 제목·분류·폴더·연결·브리핑·AI 요약이 되살릴 수 없게 사라진다(파일만 Drive 휴지통에 남음).
- 자료실 **폴더**는 이미 앱 휴지통(#4293, 사업 관리 › 보관 창 [휴지통] 탭).

## 2. 목표(다른 휴지통과 같은 틀)

- 지우면 `deleted_at`만 채운다(행·연결·폴더 칸·브리핑은 그대로). Drive 원본은 **건드리지 않는다**(되살리기가 깨지지 않게).
- 되살리기 = `deleted_at` 비우기. 영구 삭제·30일 자동 비우기 때에만 지금의 `deleteDocument`(행 삭제 + Drive 휴지통)를 한다.
- 30일 자동 비우기는 Drive 원본을 지워야 해서 SQL cron이 아니라 Edge 예약(6-3 마지막 줄).
- 보이는 곳: 자료실 나무 맨 아래 '휴지통 N'(공용 `ftTrashRowHtml`, 우클릭 [휴지통 비우기] C15) + 사업 관리 보관 창 [휴지통] 탭.

## 3. 읽는 길 전수(2026-12-16)

숨김 정책(restrictive, `authenticated`, `deleted_at is null`)은 **사용자 토큰으로 읽는 길**(화면 REST, 사용자 토큰 Edge, SECURITY INVOKER 함수)에 저절로 걸린다. **서버 키(service_role) Edge와 SECURITY DEFINER 함수**는 걸리지 않아 직접 정해야 한다. 표의 '휴지통 자료'는 그 길이 휴지통 자료를 어떻게 다뤄야 하는지다.

### 3-1. Edge — 서버 키(정책이 안 걸림, 직접 정함)

| 함수 | 자리 | 하는 일 | 휴지통 자료 |
| --- | --- | --- | --- |
| `document-actions` | `index.ts` `deleteDocument`(행 읽기·재확인·DELETE) | 자료 삭제 | **바뀜**: 휴지통으로 = `deleted_at` 채우기. 영구 삭제 길은 휴지통 자료만 받음 |
| `document-actions` | `index.ts` `registeredDocument` | 같은 파일 중복 등록 확인 | 정할 것: 휴지통 자료가 있으면 '휴지통에 있어요 · 되살리기' 안내(새로 만들지 않음) 권장 |
| `document-actions` | `index.ts` 본문 글자 읽기·저장 | 추출 글자 | 거름(`deleted_at is null`) |
| `document-actions` | `file-trash.ts` `refDb` | 같은 file_id를 쓰는 자료가 있나(Drive 원본을 지워도 되나) | **거르지 않음**(휴지통 자료도 파일을 쓰는 중) |
| `_shared/hwp-edit.ts` | 편집 대상 읽기 / 같은 file_id 참조 확인 | HWP 편집 | 편집 대상은 거름, 참조 확인은 거르지 않음 |
| `library-files` | `index.ts` `replaceDocument`·이전 파일 정리 | 파일 교체 | 거름(휴지통 자료는 못 바꿈) |
| `library-files` | `index.ts` 새 자료 행 INSERT | 업로드 | 해당 없음 |
| `basket-files` | `photo-prune.ts` 두 곳 | 파일을 아직 가리키는 행이 있나 | **거르지 않음**(노트와 같은 '휴지통 포함') |
| `document-ai-index` | `index.ts` 상세 읽기(서버 키) | AI 색인 | 거름 |
| `workspace-drive` | `index.ts` `checkDocumentAccess` | 열기·내려받기 권한 | 정할 것: 휴지통 자료는 열지 않음 권장(되살린 뒤 열기) |

### 3-2. Edge — 사용자 토큰(정책이 저절로 숨김)

`ai-assist`(AI 재료·분류·주간 요약, 읽기·PATCH), `document-actions` `file-rename.ts`·`brief.ts`, `library-files` `photo.ts`·`photo-brief.ts`, `document-ai-index`(내 것인지 확인), `page-ai-draft`, `meeting-ai-ingest`, `meeting-ai-draft`, `meeting-files`, `meeting-transcribe`, `google-calendar` `event-files.ts`, `workspace-drive`(폴더 거울 목록), `basket-files` `note-delete.ts`.
대부분은 숨김이 맞다. **함정 — 저절로 숨겨지면 거꾸로 위험한 곳**(같은 file_id를 쓰는 자료가 있는지로 Drive 원본을 지울지 정함; 휴지통 자료를 못 보면 그 파일을 지워 되살리기가 깨진다):

| 자리 | 대응 |
| --- | --- |
| `basket-files/note-delete.ts` 같은 파일 자료 확인 | 참조 확인을 휴지통 포함으로(서버 키 읽기 한 곳 또는 INVOKER 아닌 참조 확인 함수) |
| `google-calendar/event-files.ts` `usedElsewhere` | 같음 |
| `meeting-transcribe/index.ts` 같은 file_id 참조 확인 | 같음 |
| `document-actions/file-rename.ts` 같은 파일 행 찾기 | 정할 것: 이름 바꾸기는 휴지통 자료 행 이름도 같이 맞추는 편이 되살린 뒤 어긋나지 않음 |

→ 공용 참조 확인 하나(`_shared`의 '이 파일을 쓰는 행이 있나, 휴지통 포함')로 모으는 것을 ②에서 같이 한다(땜질로 네 곳을 따로 고치지 않음).

### 3-3. DB 함수(최신 정의)

| 이름 | 종류 | 휴지통 자료 |
| --- | --- | --- |
| `app_search_records`(통합 찾기), `app_mcp_project_status`, `app_cloud_list`, 분류 이름 바꾸기·삭제 5개, 자동 정리·AI 분류 적용·되돌리기 4개, `private.app_report_snapshots_guard` | INVOKER | 저절로 숨김(조직 기록 ①과 같음) |
| `public.app_cloud_find_in` | DEFINER | **직접 거름**(자료실 짝 하위 질의 두 곳) |
| `public.app_meeting_join_apply`·`_undo` | DEFINER | 정할 것: 합치기 대상에서 휴지통 자료 제외 권장 |
| `private.app_account_delete_run` | DEFINER | **거르지 않음**(계정 삭제는 휴지통 포함 전부) |
| `private.app_is_owner_document`·`app_can_view_document`, 옛 공개 길 3개 | DEFINER | 쓰는 곳 확인 뒤(옛 공개 길은 실행권 회수됨 — 되살리지 않음) |
| `private.app_enforce_workspace_links`·`app_documents_receive_folder`·`app_unlink_retained_project_records` | DEFINER(트리거 등) | 해당 없음(행 일치·연결) |

### 3-4. 정책·외래 키·다른 표 정책

- 정책은 `task12a_owner_all`(for all, authenticated) 하나. 숨김 정책을 더하면 정책이 둘이 된다 — 새 migration의 사후 확인은 '둘'로 맞춘다(옛 migration의 '하나' 확인은 이미 적용돼 영향 없음).
- `app_documents(id)`를 가리키는 외래 키 10곳(연결·폴더 칸·자동 정리 백업·분류 시도·브리핑·옮김 기록·교섭 파일 = cascade, 회의 작업 등 = set null). 휴지통은 행을 지우지 않아 cascade가 돌지 않는다 → 연결·폴더 칸은 남고 되살리면 그대로다. 대신 **연결 목록·폴더 칸 목록이 휴지통 자료를 보여 주지 않는지** 화면 쪽에서 확인한다.
- 다른 표 정책이 `app_documents`를 하위 질의로 읽는 곳(폴더 칸·옮김 기록·메모 넣기·노트 숨김 표·교섭 파일): 숨김 정책이 걸리면 휴지통 자료를 가리키는 행은 그 정책에서도 '없는 자료'가 된다 → 휴지통 자료를 폴더로 옮기기·메모 달기는 거절(의도와 맞음). 되살린 뒤에는 다시 됨.

## 4. 하지 않는 것

- Drive 원본을 휴지통으로 보낼 때 함께 보내지 않는다(되살리기를 위해 앱 휴지통 기간에는 그대로).
- 브리핑·AI 요약·연결을 휴지통으로 따로 옮기지 않는다(자료 행이 숨으면 같이 안 보임).
- 운영자가 남의 휴지통 내용을 보는 길을 만들지 않는다(AGENTS 3절 — 확인은 개수만).

## 5. 줄 세우기(같은 영역 한 번에 하나, 각 DB PR은 짝 파일 5개·CC 승인형 workflow)

1. **① Expand(거르기 먼저)**: `app_documents.deleted_at` 칸 + 숨김 정책 + 3-1 '거름' 자리 + `app_cloud_find_in` 거르기 + 3-2 함정 네 곳을 공용 참조 확인(휴지통 포함)으로. 화면 변화 없음. CC: merge → DB dry-run → apply → Edge 배포(`document-actions`·`library-files`·`document-ai-index`·`workspace-drive`·`basket-files`·`google-calendar`·`meeting-transcribe`, 한 번에 하나, 되돌리기 ref).
2. **② 휴지통 길**: 삭제 가로채기 트리거(`*_a_trash_before_delete`, 다른 종류와 같은 틀) + `app_trash_list/restore/purge` 종류 `document`(영구 삭제는 Edge `deleteDocument`가 행 삭제 + Drive 휴지통) + `deleteDocument`를 '휴지통으로'로.
3. **③ 화면**: 자료 [삭제] = 묻지 않고 휴지통 + [되돌리기], 자료실 나무 '휴지통 N'·창(공용 `trash-box.js`), 우클릭 [휴지통 비우기](C15), 사업 관리 [휴지통] 탭 종류 '자료'.
4. **④ 30일 자동 비우기**: Edge 예약(Drive 원본까지) — cron 등록은 `docs/ops-db-workflow.md` 'cron 예약 등록' 규칙.

정할 것(사용자·CC): 3-1 `registeredDocument`(휴지통 자료가 있을 때 같은 파일 다시 넣기), `checkDocumentAccess`(휴지통 자료 열기), 3-2 이름 바꾸기, `app_meeting_join_*`. 권장안은 표에 적었다.

## 재발 방지 점검 (docs/design/regression-checklist.md)

| 묶음 | 해당 항목 | 대응 |
| --- | --- | --- |
| 8 휴지통·지우기 | 휴지통 공통 디자인·C15·되돌리기 | ③에서 공용 `trash-box.js`·`ftTrashRowHtml`·C15 길 그대로, 화면마다 따로 만들지 않음 |
| 5 깜박임·처음 그리기 | RC5-01 | '휴지통 N'은 나무와 같은 읽기에서 함께(늦게 끼어들지 않게) |
| 7 저장 | 서버 저장 | 휴지통 상태는 서버 `deleted_at` 하나, 기기 저장 없음 |
| 그 밖 | — | 해당 없음 |

시험(각 PR): ① 숨김 정책·거름 자리 문자열 시험 + `supabase/tests` DB 시험(다른 작업공간 경계·휴지통 포함 참조 확인), ② 휴지통 길 DB 시험, ③ 화면 E2E(412·1280, 지우기 → 휴지통 → 되살리기 → 연결·폴더 그대로).
