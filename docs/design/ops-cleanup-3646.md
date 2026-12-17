# OPS1: 보안·운영 정리 묶음 사실 조사 (요청 #3646)

- 근거: 요청 이슈 #3646(① CSP 2단계 ② DB 용량 정리 ③ 옛 Web1 Edge 함수 정리). 기준 main `55c28946`(2026-12-09).
- 이 문서는 **저장소만 보고** 쓴 조사다. 이 세션(Claude Code 웹)은 운영 DB·Edge·Cloudflare를 조회하지 못한다(AGENTS.md 1절). 운영에서 봐야 하는 숫자는 '확인 SQL'로 남겼고, 운영 상태를 추측한 곳은 **추정**으로 적었다.
- 공개 저장소이므로 사람 이름·업무 내용·표 내용은 적지 않는다. 크기·개수만 다룬다.
- 이 묶음에서 하지 않는 것: merge·DB 적용·Edge 배포·함수 삭제·Cloudflare 적용(6절 정지 지점, CC가 함), 데이터 삭제, CSP 완화·권한 확대.

## ① CSP 2단계

### ①-1. 지금 붙는 헤더

헤더는 bokdoong.com 앞의 Cloudflare Worker(`cloudflare/bokdoong-router.mjs`)가 붙이고, 정책 문자열은 `cloudflare/web2-csp.mjs` 한 곳이다. main merge 뒤 `.github/workflows/cloudflare-worker-deploy.yml`이 Worker를 배포한다.

| 헤더 | 값 | 붙는 곳 | 성격 |
| --- | --- | --- | --- |
| `Content-Security-Policy` | `frame-ancestors 'self'` | `/work/app/**` 모든 응답 | **막음**(SEC-보안헤더) |
| `X-Frame-Options`·`X-Content-Type-Options` | `SAMEORIGIN`·`nosniff` | 같음 | 막음 |
| `Content-Security-Policy-Report-Only` | 1단계 정책 전체(`WEB2_CSP`) | 첫 화면 `/work/app/`·로그인 `/work/app/login/`(200·304) | **보고만** |
| `Reporting-Endpoints` | `web2-csp="…/functions/v1/csp-report"` | 같음 | 보고 받는 곳 |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | 같음 | |

1단계 정책의 지시어: `default-src 'self'` / `script-src 'self' <테마 첫 줄 해시> 'wasm-unsafe-eval'` / `script-src-attr 'none'` / `style-src 'self' 'unsafe-inline'` / `img-src`(자기·data·blob·Supabase·원드라이브 묶음·유튜브 작은 그림) / `media-src` / `font-src` / `connect-src`(자기·blob·data·Supabase·구글 올리기·원드라이브 묶음·PC 앱 문 3개) / `worker-src` / `frame-src`(자기·blob·youtube-nocookie) / `manifest-src` / `object-src 'none'` / `base-uri 'self'` / `form-action 'self'` / `frame-ancestors 'self'` / `report-uri`·`report-to`.

### ①-2. 보고는 어디로 모이나

- 브라우저 → Edge 함수 `csp-report`(verify_jwt=false, 지시어·막힌 주소 출처·개수만) → DB 함수 `app_csp_report_add` → 표 `app_csp_reports`(서울 날짜·지시어·출처별 한 줄에 개수). 설계는 `docs/design/web2-security-headers.md` 4절 1번.
- **저장소 기록상 상태는 '미적용·배포 대기'다**: `docs/migration-history.md` 391행(`20261125220000_csp_reports` 미적용), `docs/web2-env6b-edge-source.md` 5절 49행(`csp-report` 배포 대기). 그 뒤 적용·배포했다는 기록을 저장소·이슈에서 찾지 못했다. Worker는 main에 들어간 정책을 이미 배포했을 것이므로(**추정**), 보고 받는 곳이 운영에 없으면 브라우저 보고는 지금 404로 버려지고 있다.
- 그래서 '2주 동안 실기기 위반 숫자를 보고 막을지 정한다'(2026-11-25 사용자 결정)의 근거 숫자가 아직 없을 수 있다. **CC가 먼저 `docs/ops/ops1-csp-reports.check.sql` 1번을 돌려 본다.** '아니오'면 순서는 DB 적용 → `csp-report` 첫 배포 → 2주 모으기 → 2번·3번 숫자 확인 → 막는 PR merge다.

### ①-3. 어긋나는 자원(저장소 전수)

자동 시험: `tests/app-e2e/web2-csp-report-only.spec.mjs`가 같은 정책을 시험 서버에 붙이고 로그인 → 13개 메뉴(PC 1280·폰 412)를 여는 동안 위반 0개를 확인한다. 이 세션 로컬 실행: 3개 모두 통과(위반 0).

시험이 지나가지 않는 길은 코드를 직접 훑었다(`app/` 안 `.src =`·`<iframe`·`srcdoc`·`new Worker`·`WebSocket`·외부 주소 문자열 전수).

| 자원 | 지금 | 막는 단계에서 | 조치 |
| --- | --- | --- | --- |
| `connect-src https://raw.githubusercontent.com` | 옛 Web1 게시판 원문 읽기용(`app/web1-board.js`)인데 그 파일은 지워졌다. 앱이 부르지 않는다 | 필요 없음 | **이 PR에서 뺌**(좁히기) |
| `connect-src wss://<Supabase>` | '여유분'으로 넣은 실시간 주소. 앱에 `.channel(`·`WebSocket` 사용 없음 | 필요 없음 | **이 PR에서 뺌**(좁히기) |
| 노트·업데이트 읽기의 '🖼 이미지 N개' 칩(`app/markdown-view.js` `toggleImages`) | 누르면 글 속 아무 https 그림 주소를 `<img>`로 바로 불러온다 → `img-src` 밖 | `img-src`까지 막으면 그림이 안 뜨고(오류 때 `<img>`를 지우는 코드가 이미 있음) 그림 설명 링크만 남는다. 스크립트 쪽만 막는 2-1단계에는 영향 없음 | 2-2단계 전에 **사용자 결정**: 링크만 남김(추천, 지금도 칩 하나만 보임) / 서버 대신 받기(아스날 사진처럼 Edge 경유, 새 기능) |
| **HTML 보기 칸막이**(`app/html-frame.js`, 노트·메모·자료실의 .html) | `srcdoc` iframe. srcdoc·`data:`·`blob:` 문서는 부모 화면의 CSP를 물려받는다(이 세션 Chromium 실험으로 확인) | **스크립트 쪽을 막는 순간 HTML 속 스크립트(계산기 등)가 멈춘다.** 보고 전용인 지금도 HTML을 열 때마다 `script-src` 위반이 보고된다 | **두 번째 PR에서 고침**: 같은 주소의 빈 안쪽 문서(`app/html-frame-host.html`)를 열고 HTML을 postMessage로 넘긴다(첫 화면 CSP를 물려받지 않음). sandbox·칸막이 CSP는 그대로 |
| 아스날 경기 사진 | 서버 `arsenal-photo`가 대신 받아 `blob:`으로 넣음 | 영향 없음 | — |
| 구글 드라이브 사진 썸네일 | 서버(`gdrive-photos`·`cloud-files`)가 대신 받아 `blob:` | 영향 없음 | — |
| 원드라이브 사진·동영상 | Microsoft 주소 묶음(`ONEDRIVE_MEDIA`)으로 허용 | 실기기에서 빠진 주소가 있으면 그림이 안 뜸 | 2-2단계 전에 보고 숫자로 확인 |
| 유튜브 작은 그림·재생 칸 | `i.ytimg.com`·`youtube-nocookie`만 | 영향 없음 | — |
| HWP 편집기(`hwp-lab/…/studio`) | 같은 주소 iframe, 자기 meta CSP | 첫 화면·로그인 헤더와 무관 | — |
| 인라인 스타일(`style=`·JS가 만드는 `<style>`·편집기·KaTeX·mermaid) | `style-src 'unsafe-inline'` | 2단계에서도 그대로 둔다(설계 4절 3번) | 정리는 별도 |
| 브라우저 확장·폰 브라우저가 끼워 넣는 스크립트 | 정책 밖 | 막힘(의도한 결과). 앱 기능은 아님 | 보고 숫자에서 `extension`·`inline`으로 보임 |
| 폰 앱(WebView) | `bokdoong.com/work/app/`을 최상위로 연다. 앱이 넣는 `evaluateJavascript`는 CSP 대상 아님 | 영향 없음(**추정**, 실기기 확인 필요) | 막는 PR merge 뒤 폰 앱에서 첫 화면·로그인 확인 |

### ①-4. 막는 단계로 바꿀 때 깨질 수 있는 곳(요약)

| 단계 | 막는 지시어 | 깨질 수 있는 곳 | 확인 |
| --- | --- | --- | --- |
| 2-1(세 번째 PR) | `script-src`·`script-src-attr`·`worker-src`·`object-src`·`base-uri`·`frame-ancestors` | HTML 보기 칸막이(두 번째 PR에서 먼저 고침). 그 밖의 저장소 스크립트는 모두 `'self'`·해시 안. 확장 프로그램 끼워 넣기만 막힘. `worker-src`를 빼면 작업자가 `script-src`로 판정돼 pdf.js의 blob: 작업자가 막히므로 함께 넣는다 | E2E: 막는 헤더를 붙인 채 13개 메뉴 위반 0, 인라인 스크립트·on…= 실제로 막힘, 막는 화면에서도 HTML 속 스크립트는 돎 |
| 2-2(나중) | `img-src`·`media-src`·`connect-src`·`frame-src`·`form-action` | 이미지 칩 외부 그림, 원드라이브 낯선 주소, 새로 생긴 외부 연결 | 보고 숫자 2주 + 이미지 칩 결정 |
| 2-3(나중) | 범위를 `/work/app/` 나머지 HTML로 | `my-work.html`·`onedrive-return.html`·`native-callback` | 화면별 E2E |

순서: **첫 PR(이 문서·안 쓰는 주소 빼기) → 두 번째 PR(어긋나는 자원 고치기: HTML 칸막이) → 세 번째 PR(2-1 스크립트 쪽 막기, Worker)**. 같은 파일을 만지므로 앞 PR 위에서 줄 세웠다. 세 번째 PR의 되돌리기는 이전 main 커밋으로 Worker 재배포 한 번이다. 세 번째 PR merge 전 조건: ①-2의 보고 숫자 확인(보고 받는 곳이 운영에 있어야 함).

## ② DB 용량

### ②-1. 이미 정해져 돌고 있는 정리(저장소 기록)

`docs/design/db-retention.md`가 기준이다. 요약: 언론 기사 72시간(주제 묶음 매체 35일), 기사 본문 24시간, 사회운동 글 2개월, 예약 실행 기록 3~7일, 적용 백업 사본(`ops_backup`) 적용 14일 뒤, 피드 실행 기록 30일. 마지막 기록된 크기는 11/27 기준 '500MB 한도 중 406MB'다(db-retention.md 1-1절). 그 뒤 주제 매체 35일 보관(12/07·12/08 migration)으로 약 15~20MB 늘어날 것으로 적혀 있다.

### ②-2. 큰 쪽(마지막 기록 기준, 지금 숫자는 확인 SQL로)

| 표·저장소 | 마지막 기록 | 성격 | 정리 후보? |
| --- | --- | --- | --- |
| `cron.job_run_details` | 153MB(11/20) | 예약 실행 기록. 매일 정리 중 | 아님(이미 정리). 크기를 줄이려면 `VACUUM FULL`이 필요한데 확장 소유 표라 거절될 수 있음 |
| `app_cloud_items` | 87MB(11/20) | 사람의 파일 목록 | **아님**(사람의 자료, 지우지 않음) |
| `app_news_items`(옛 표)·`app_news_articles`(공용) | 각 59MB(11/20, 정리 전) | 같은 기사가 두 벌 | **후보 A**: 옛 표 쓰기 멈춤 → 옛 표 정리(`docs/design/news-for-all.md` C1, 사용자 결정 대기) |
| `app_feed_bodies`(옛 본문 블록) | 11MB(11/20) | 같은 본문이 두 벌 | 후보 A와 함께 |
| `app_onedrive_photos` | 23MB(11/20) | 사람의 사진 목록 | 아님 |
| `ops_backup.*` | 사진 백업 8MB 등 | 적용 때 만든 사본 | **후보 B**: 14일 규칙이 도는지 확인. 기록 없는 백업은 사람이 봄 |
| 사회운동 표(`app_outside_*`) | 15~20MB → 2개월 상한 30~60MB | 2개월 보관 | 아님(규칙 있음) |
| `app_push_log`·`app_ai_usage_events`·`app_library_move_log`·`app_phone_trash_log` | 기록 없음 | 쌓이기만 하는 기록 표, 저장소에 지우는 규칙 없음 | **후보 C**: 크기를 본 뒤 보관 기간 제안(사용자 결정) |
| 옛 Web1 표(`app_public_post`가 읽는 표 등) | 기록 없음 | Web1 페이지 11/10 삭제, 데이터는 보존 결정 | **후보 D**: 크기만 확인. 지우는 것은 별도 사용자 결정(web1-removal-plan 6절) |
| Storage 묶음(사진·첨부) | 기록 없음 | Storage는 DB와 별도 한도 | 크기만 확인 |

### ②-3. 확인 SQL과 제안

- 확인: `docs/ops/ops1-db-size.check.sql`(SELECT만, 카탈로그 크기·예상 줄 수·Storage 묶음별 개수·합계, 내용 없음). CC가 SQL Editor 또는 승인형 workflow check 모드로 돌리고 숫자만 원장에 남긴다.
- 제안 순서(숫자를 본 뒤 사용자 결정): ① 후보 B(백업 정리가 도는지) → ② 후보 A(옛 표 C1, 이미 설계 있음, 효과 가장 큼) → ③ 후보 C(기록 표 보관 기간, 예: 90일) → ④ 후보 D(Web1 표, 되살릴 수 없으므로 마지막).
- **이 PR은 아무것도 지우지 않는다.** 지우는 일은 지울 대상과 되돌리기 경로(지운 줄은 되살릴 수 없음)를 한 줄로 보고한 뒤 승인형 DB workflow로 한다.

### ②-4. 정리 계획(12/12 갱신, 요청 #3646 — 지우기는 사용자 결정 뒤)

확인 SQL 둘을 CC가 SQL Editor 새 창에서 돌리고 **숫자만** 원장·이 문서에 남긴다(둘 다 SELECT 한 문장씩, 글·이름·작업공간 값 없음).

| 확인 | 파일 | 보는 것 |
| --- | --- | --- |
| 큰 표 | `docs/ops/ops1-db-size.check.sql` | DB 전체·큰 표 40개·스키마별·`ops_backup`·Storage 묶음·매일 정리 예약 |
| 옛 기록 | `docs/ops/ops1-db-old-rows.check.sql`(새) | 표마다 전체 줄 수, 30·90·180일보다 오래된 줄 수, 크기. 운영에 없는 표·칸은 '표 없음'·'칸 없음'으로 넘어감 |

옛 기록 확인 SQL이 보는 표 묶음:

| 묶음 | 표 | 지금 규칙 | 계획(숫자 본 뒤 사용자 결정) |
| --- | --- | --- | --- |
| A 같은 글 두 벌 | `app_news_items`·`app_feed_bodies`(옛), `app_news_articles`·`app_news_article_bodies`(공용) | 72시간·본문 24시간 정리가 이미 돈다(`db-retention.md` 1절). 옛 표는 아직 앱·서버 여러 곳이 읽고 쓴다(`app/feed-shared.js`, `news-feed`·`ai-assist`·`collector-feed`·`phone-push` 등) | 90일보다 오래된 줄이 0이면 정리가 돌고 있는 것 → 줄일 길은 `news-for-all.md` C1(옛 표 쓰기 멈춤, Edge 배포) 뒤 옛 표 비우기. C1은 기존 사용자 결정 대기 |
| C 쌓이기만 하는 기록 | `app_push_log`·`app_ai_usage_events`·`app_library_move_log`·`app_phone_trash_log`·`app_mcp_read_log`·`app_csp_reports`·실행 기록 `*_runs` 7개·`app_feed_runs` | `app_feed_runs`(30일)·`app_account_delete_runs` 말고는 지우는 규칙이 저장소에 없다 | 추천: **180일**보다 오래된 줄만 매일 정리 예약으로 지움(`cron.schedule` + `delete … where <시각 칸> < now() - interval '180 days'`, 승인형 workflow cron 규칙). AI 사용량(`app_ai_usage_events`)은 AI 비용 보기(달별)·하루 상한 계산에 쓰므로 **13개월**(1년 전 같은 달과 비교). CSP 보고(`app_csp_reports`)는 막기 판단이 끝나면 **90일** |
| K 지우지 않음 | `app_mcp_write_log`(Claude 쓰기 되돌리기 근거)·`app_call_edit_history`·`app_feed_summary_edit_history`(사람이 고친 기록)·`app_collab_member_log`(공유 무리 드나든 기록) | 없음 | 크기만 본다. 사람의 기록·되돌리기 근거라 보관 기간을 두지 않는다(바꾸려면 따로 결정) |
| B 백업 사본 | `ops_backup.*` | 적용 14일 뒤 지움(사용자 결정 11/25, 길은 `stalled-audit-20261125.md` I-8) | `ops1-db-size.check.sql` 4번 숫자로 14일 규칙이 도는지만 본다 |
| D 옛 Web1 표 | `app_public_post`가 읽는 표 등 | 보존 결정(web1-removal-plan 6절) | 크기만. 지우기는 별도 결정(되살릴 수 없음) |

사용자에게 물을 것(숫자를 본 뒤 한 번에, 일상어):
1. 쌓이기만 하는 기록(C)을 180일 지나면 지울까요? (AI 사용량은 13개월, CSP 보고는 90일)
2. 옛 뉴스 표 두 벌(A)은 C1(옛 표 쓰기 멈춤) 뒤 비울까요?
3. 옛 Web1 표(D)는 그대로 둘까요?

지울 때 지킬 것: 승인형 DB workflow(시험 적용 먼저·백업·사후 확인), 지우는 대상 표·조건·예상 줄 수를 한 줄로 먼저 보고, 지운 줄은 되살릴 수 없음을 3줄에 적는다. 사람의 기록(K·`app_cloud_items`·사진 목록)은 대상이 아니다.

## ③ 옛 Web1 Edge 함수

### ③-1. 대상과 부르는 곳 전수

검색: 원격 main 전체(`git grep`, `docs/` 제외) + Cloudflare Worker(`cloudflare/*.mjs`, Supabase 함수 주소는 `share-page-read`·`csp-report`만 있음). 표 행 번호는 `docs/web2-env6b-edge-source.md` 5절.

| 함수(5절 행) | 저장소 원본 | 부르는 화면·Worker | 남은 글자(부르지 않음) | 판정 |
| --- | --- | --- | --- | --- |
| `public-page-edit`(14) | 있음 | **없음** | 원본 폴더, `_shared/web-cors.ts` 설명 1줄, 소스를 읽는 시험 3개(`tests/domain/supabase-origin.test.mjs`, `tests/security/delegated-token-guard.test.mjs`, `edge-errors-cors.test.mjs`), Web1 삭제 확인 시험·DB 권한 시험 | 지워도 됨 |
| `pc0921-board`(16) | 있음 | **없음**(부르던 Web1 페이지는 11/10 삭제) | 원본 폴더, 위 시험 3개, `web-cors.ts` 설명 | 지워도 됨 |
| `pc0914-checklist`(17) | 있음 | **없음** | 원본 폴더, 시험 2개 | 지워도 됨 |
| `joint-struggle-files`(18) | **없음**(사용자 PC 보관) | 없음 | 없음 | 지워도 됨. **지우면 저장소로 되살릴 수 없음** |
| `press-conference-files`(19) | 없음 | 없음 | 없음 | 같음 |
| `rail-1007-plan`(20) | 없음 | 없음 | 없음 | 같음 |
| `rail-declaration-comments`(21) | 없음 | 없음 | 없음 | 같음 |
| `rail-declaration-content`(22) | 없음 | 없음 | 없음 | 같음 |
| `public-policy-drive`(15) | 있음 | **Web2가 씀**(구글 연결 돌아오는 주소 등) | — | **남김** |
| `auth-handoff`(1) | 있음 | Web2 폰 앱 로그인 | — | **남김** |

- 9월 정리(3.2절)에서 'Web1 공개 페이지라 유지'로 남긴 함수들이 위 18~22행이다. Web1 페이지는 2026-11-10 삭제됐고, `docs/design/web1-removal-plan.md` Q4 추천은 '페이지 삭제 뒤 한 달 두고 지움'이라 **12/10 이후**가 된다.
- 부르는 화면이 이미 하나도 없으므로 **'부르는 곳 제거 코드'로 고칠 앱 코드는 없다.** 남은 것은 되돌리기용 원본 폴더와 그 원본을 읽는 시험뿐이다. 원본·시험은 운영에서 함수를 지운 **뒤** 지운다(지우기 전에 원본을 빼면 되돌릴 길이 사라짐, web1-removal-plan 4절 표 95행과 같은 원칙).
- 보안 메모(9월 발견사항 4절 1번): 원본 없는 함수 5개는 로그인 없이 Origin·4자리 값으로 막는 구조였다. 부르는 곳이 없으니 남겨 둘수록 위험만 남는다 → 지우는 쪽이 낫다.

### ③-2. CC가 대시보드에서 지울 함수 목록(12/10 이후, 한 번에 하나)

1. `public-page-edit` · 2. `pc0921-board` · 3. `pc0914-checklist` — 되돌리기: 저장소 원본(이 PR 시점 main)으로 같은 이름·`verify_jwt=false` 첫 배포.
4. `joint-struggle-files` · 5. `press-conference-files` · 6. `rail-1007-plan` · 7. `rail-declaration-comments` · 8. `rail-declaration-content` — **되돌릴 원본이 저장소에 없다**(사용자 PC 보관본만). 지우기 전 사용자에게 '되살릴 수 없음' 한 줄 확인.

각 삭제 뒤: `functions list`에서 사라졌는지, 그 주소 요청이 404인지 확인 → 5절 표에서 행 상태를 '삭제(날짜)'로 → 원본 폴더와 소스를 읽는 시험 정리 PR(별도).

### ③-3. 부르는 곳 다시 확인(12/12, 원격 main `a34abf0f`)

`git grep`으로 앱(`app/`)·폰 앱(`android-app/`)·Worker(`cloudflare/`)·스크립트(`scripts/`)·workflow(`.github/`)·다른 Edge 함수·DB migration·운영 SQL(`docs/ops/`)을 다시 훑었다(`docs/` 설명 글 제외). PC 앱 폴더(`windows-app/`)는 저장소에서 지워져 없다.

| 함수 | 저장소 원본 | 부르는 곳 | 이름만 남은 곳(부르지 않음) | 판정 |
| --- | --- | --- | --- | --- |
| `public-page-edit` | 있음 | **없음** | `_shared/web-cors.ts` 설명 1줄, 시험 4개(`tests/domain/supabase-origin.test.mjs`·`tests/security/delegated-token-guard.test.mjs`·`edge-errors-cors.test.mjs`·`web1-email-login-removed.test.mjs`). `app-smoke-check.yml`은 지워진 `public-page-editor.js`가 없는지 보는 검사(부르기 아님) | 지워도 됨 |
| `pc0921-board` | 있음 | **없음** | `web-cors.ts` 설명, 시험 3개 | 지워도 됨 |
| `pc0914-checklist` | 있음 | **없음** | 시험 2개 | 지워도 됨 |
| `joint-struggle-files` | 없음 | **없음** | 없음 | 지워도 됨 · **되살릴 수 없음** |
| `press-conference-files` | 없음 | **없음** | 없음 | 같음 |
| `rail-1007-plan` | 없음 | **없음** | 없음 | 같음 |
| `rail-declaration-comments` | 없음 | **없음** | 없음 | 같음 |
| `rail-declaration-content` | 없음 | **없음** | 없음 | 같음 |
| `public-policy-drive` | 있음 | 앱 3곳·다른 함수 3곳 | — | **남김** |
| `auth-handoff` | 있음 | 앱·폰 앱 로그인 | — | **남김** |

- DB 예약(`net.http_post`)·migration·운영 SQL에서 위 8개 이름을 부르는 줄은 없다.
- 결론은 12/10 표와 같다: 8개 모두 부르는 곳이 없다. **삭제는 사용자가 대시보드에서** 한다(AGENTS.md 1절·8절: Edge 삭제는 커맨드센터 승인 뒤 사용자). 순서·되돌리기는 ③-2.
- 지운 뒤에만: 원본 폴더 3개와 이름이 남은 시험·설명 정리 PR(별도, 지우기 전에 원본을 빼면 되돌릴 길이 사라짐).

### ③-4. 끝남 기록(2026-12-17)

- 사용자 결정(CC 방 12/17): 8개 모두 지움. CC가 운영에서 삭제했고 `functions list`에서 사라진 것을 확인했다.
- 정리 PR: 원본 폴더 3개(`public-page-edit`·`pc0921-board`·`pc0914-checklist`), 그 원본을 읽던 시험(`tests/domain/supabase-origin.test.mjs` 삭제, 다른 시험의 이름 목록에서 뺌), `_shared/web-cors.ts` 설명 줄, `AGENTS.md` 8절 예시, `docs/web2-env6b-edge-source.md` 5절 행 상태('삭제(2026-12-17)').
- 새 시험 `tests/security/web1-edge-removed.test.mjs`: 8개 폴더가 저장소에 없음을 지킨다(다시 배포할 길이 남지 않게).
- 남긴 것: `app-smoke-check.yml`의 `public-page-editor.js` 없음 검사(앱 파일 검사, 함수와 무관), DB 권한 시험 `authz_web1_4_delete_pages_removed.sql`(DB 함수 권한 확인), 지난 기록 문서.
- 되돌리기: 원본이 있던 3개는 이 PR 앞 main 커밋에서 되살릴 수 있고, 나머지 5개는 저장소에 원본이 없다(사용자 PC 보관본만).

## 범위 밖 발견사항(고치지 않음)

- `page-ai-draft`·`event-media`·`document-ai-index`(Web2 함수): 앱·폰 앱·PC 앱·Worker 어디에도 부르는 곳이 없다. 서버끼리 부르거나 예약으로 도는지는 이 세션에서 확인 못 함 → 별도 조사 후보.
- `tests/app-e2e/theme.spec.mjs`·`ui-standard-3c.spec.mjs`가 지워진 Web1 게시판 원문 주소(raw.githubusercontent.com)를 아직 가짜로 받아 준다(동작 영향 없음, 정리 후보).
- `supabase/functions/push-notifications`: 운영에서 9월에 지운 함수의 원본(410만 답함)이 저장소에 남아 있고 시험 여럿이 이름을 쓴다.
