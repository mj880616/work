# CC 현황판 주소 (CC-현황판주소, 요청 #4218)

## 무엇

개발 커맨드센터(CC) 현황판을 **`https://work.bokdoong.com/cc-board`** 한 주소에서 늘 최신으로 본다. 어느 Claude 계정의 CC든 손댈 것 없이 같은 주소다(전에는 한 계정의 Claude 게시물이라 다른 계정이 고칠 수 없었다).

- 열 때 Worker(`cloudflare/cc-board.mjs`, `bokdoong-router.mjs`가 부름)가 GitHub 공개 REST를 읽어 그린다: 열린 이슈·PR(`issues?state=open`, 요청 라벨 이슈와 PR이 함께 옴), 최근 이틀 닫힌 것(`issues?state=closed&since=…`, merge 시각), 현황판 이슈 #3460 본문. 한 번에 GitHub 요청 3~5개.
- Cache API로 **5분** 같은 자료를 쓴다(새 자료 칸). 같은 자료를 하루 보관 칸에도 둬, GitHub가 실패하면 옛 자료로 그리고 맨 위에 '새 자료를 불러오지 못했어요 — 시각 자료예요' 한 줄. 옛 자료도 없으면 '불러오지 못했어요' 한 줄(503).
- **개발 기록** 탭은 Pages 배포(`pages-deploy.yml`, main에 merge될 때마다)가 `scripts/cc-board-history.mjs`로 만든 배포물 `cc-board/history.json`(`https://workonplus.github.io/work/cc-board/history.json`)을 Worker가 1시간 캐시해 `/cc-board/history.json`으로 내준다. 만들 때 지금 배포된 판을 앞 판으로 읽어 최근에 바뀐 PR만 더하므로 GitHub 요청은 몇 개뿐이고, 앞 판이 없으면 처음부터 모두 읽는다(요청 40여 개). 실패하면 그 배포만 파일 없이 나간다. 저장소에는 쓰지 않는다. 탭을 처음 열 때만 불러온다.
- 쓰기 동작 없음(GET·HEAD만). 응답마다 `X-Robots-Tag: noindex, nofollow, noarchive`, `<meta name="robots">`, CSP(`default-src 'none'`, 스크립트·스타일은 해시 하나씩, `connect-src 'self'`), `Referrer-Policy: no-referrer`, `nosniff`, `X-Frame-Options: DENY`.
- 토큰은 선택이다. Worker 비밀값 `GITHUB_READ_TOKEN`(이 저장소 읽기 전용 fine-grained)이 있으면 붙이고, 없으면 익명으로 부른다. 저장소·로그에는 두지 않는다.

## 칸 나누기 (CC 생성기 gen2.py와 같은 규칙)

요청 이슈(라벨 '요청') 본문 `### ③ 지금 상태` 다음 첫 글 줄로 나눈다(양 끝 `*` 무시).

| 줄 모양 | 칸 |
| --- | --- |
| `보류`·`펜딩`·`멈춤`으로 시작 | 보류 |
| 첫 `·` 앞에 `결정`이 있거나 `사용자 확인`으로 시작 | 사용자 차례 |
| `진행`·`원인 조사`·`일부 끝`·`거의 끝`으로 시작 | 그 요청을 가리키는 열린 PR이 있으면 검사 중, 없으면 만드는 중 |
| 그 밖·줄 없음 | 시작 전 |

- PR이 요청을 가리킨다 = PR 제목 + 본문 앞 4000자에 `요청 #번호` 또는 `#번호`.
- 어느 요청도 가리키지 않는 열린 PR은 검사 중 칸 아래 '요청 없는 고침'.
- 끝남(오늘) = 한국 시각 오늘 0시부터 merge된 PR(제목 끝 `(#번호)` 뗌).
- 개발 기록 = merge된 PR마다 언제·무엇·왜·결과(PR 본문 `배경/왜/목적:` 줄·`3. 원인`·`## 원인/배경` 절 → 왜, `한 줄 요약/요약:` 줄·`## 결과/변경` 절·`4. 변경` → 결과, 요청 번호가 있으면 왜 앞에 요청 제목). 월별·일자별 단추, 낱말 찾기, 묶음마다 접기(맨 위만 펼침).
- 고른 탭은 주소 `#user`·`#todo`·`#hold`·`#making`·`#review`·`#done`·`#claude`·`#history`로만 남긴다(로컬 저장 없음). `#`이 없으면 건수가 있는 첫 칸.
- 화면 글자의 실제 이름은 '사용자'로 바꿔 보인다.

## 현황판 이슈 #3460 본문 구조 (손으로 적는 칸)

Worker는 #3460 본문에서 아래 **표시 사이만** 읽는다. 표시 밖 글(옛 기록 등)은 화면에 나오지 않는다. 어느 계정 CC든 `gh api -X PATCH repos/workonplus/work/issues/3460 -F body=@본문.md`로 고친다. 공개 저장소이므로 실제 이름·단체·업무 내용은 쓰지 않는다.

```markdown
<!-- board:note -->
main 시험 깨짐(#번호) — 고칠 때까지 앱 PR 반영 멈춤
<!-- /board:note -->

<!-- board:todo -->
- 폰에서 시안 A·B 중 고르기
- 앱 0.5.46 설치해 보기
<!-- /board:todo -->

<!-- board:claude -->
| 할 일 | 지금 앱(API) | Claude로 | 상태 |
| --- | --- | --- | --- |
| 기록 요약 | 서버 AI | 대화에서 요약 | 열림 |
<!-- /board:claude -->
```

| 표시 | 화면 | 읽는 법 |
| --- | --- | --- |
| `board:note` | 맨 위 붉은 한 줄 알림 | 첫 글 줄 하나 |
| `board:todo` | '사용자 할 일' 목록(없으면 절이 안 보임) | `- `·`* `·`1. ` 목록 줄마다 하나 |
| `board:claude` | 'Claude로 할 일' 탭 표 | 표 줄마다 4칸(머리줄·구분줄 건너뜀, 모자란 칸은 빈칸) |

`**굵게**`·`` `코드` ``·링크 표시는 걷고 글자만 보인다. 바꾸면 5분 안에 화면에 나온다.

## 다른 길과 비교

| 길 | 장점 | 단점 | 판단 |
| --- | --- | --- | --- |
| **가. Worker가 열 때 GitHub 공개 REST + 5분 캐시, 개발 기록만 Pages 배포가 만든 파일**(이 PR) | 계정과 무관한 한 주소, 열 때 최신(최대 5분), 기존 Worker·배포 흐름 그대로 | 익명이면 Cloudflare 공용 IP라 GitHub 한도(시간당 60)에 걸릴 수 있음 → 옛 자료 한 줄로 버팀, 읽기 전용 토큰을 넣으면 해소 | 채택 |
| 나. 개발 기록도 Worker가 열 때 모두 읽기 | 파일 없음 | merge된 PR 3,700개 = GitHub 요청 40개 이상·본문 수십 MB. Worker 한 번에 부를 수 있는 수·CPU 한도를 넘음 | 안 됨 |
| 나-2. 개발 기록을 예약 workflow가 만들어 저장소 데이터 브랜치에 올리기 | 하루 몇 번으로 충분 | workflow가 저장소에 push하는 새 쓰기 길이 생김 — `tests/security/sec-workflow-boundary.test.mjs`가 막는 경계(보안 장치를 낮추지 않음) | 안 함 |
| 다. GitHub Pages에 정적 페이지 + Actions가 주기적으로 다시 만듦 | Worker 코드 없음 | Pages 배포는 main 전체를 다시 올리는 흐름이라 몇 분마다 돌릴 수 없음(최신이 늦음), Pages 배포 흐름을 건드림 | 비추천 |
| 라. 두 계정이 같은 Claude 게시물을 함께 고치기 | 지금 모양 그대로 | 게시물은 한 계정 것이라 다른 계정이 못 고침(요청의 원인) | 안 됨 |

주소는 앱 주소(`workonplus.com`, 로그인 정보가 있는 출처)가 아니라 공유 화면과 같은 `work.bokdoong.com`에 둔다. PR 제목 같은 남이 쓴 글을 그리는 쪽이라, 혹시 빠져나간 글자가 있어도 앱 로그인 출처와 섞이지 않게 한다(CSP 해시·이스케이프는 그대로 지킨다).

## 되돌리기

- Worker: 이전 Worker 커밋으로 `cloudflare-worker-deploy.yml`을 다시 돌리면 `/cc-board`는 404로 돌아간다(다른 주소 영향 없음).
- 개발 기록: `pages-deploy.yml`의 'Build CC board history' 단계를 빼면 다음 Pages 배포부터 파일이 없어지고 개발 기록 탭만 '불러오지 못했어요'가 된다(앱 배포에는 영향 없음 — 이 단계는 실패해도 배포를 멈추지 않는다).

## 재발 방지 점검

앱 화면이 아닌 개발용 한 장짜리 페이지라 해당 항목만 적는다(`docs/design/regression-checklist.md`).

| 항목 | 대응 |
| --- | --- |
| RC5-01 열 때 한 번에 최종 모양 | 서버(Worker)가 모든 칸을 다 그려 보냄. 늦게 오는 것은 개발 기록 하나이고 자리('불러오는 중…')를 미리 잡음 |
| RC7-02 화면 상태를 한 기기에 두지 않음 | 고른 탭은 주소 `#`에만. 로컬 저장 없음(시험으로 지킴) |
| RC6-02 콤팩트 | 테두리 얇은 글자 단추, 13px 줄·12px 보조 글자(`--ds-text-row`·`--ds-text-meta` 값 그대로), 톤다운 색·어두운 테마 |
| RC12-01 화면 말 | 실제 이름 대신 '사용자', 탭 이름은 기존 현황판 그대로 |
| 폰 412px | 표를 줄마다 세로로 쌓음, 가로 밀림 없음(412·1280 확인) |
