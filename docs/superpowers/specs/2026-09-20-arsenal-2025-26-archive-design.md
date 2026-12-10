# Arsenal 2025-26 Match Archive Design

## Purpose and scope

Complete the existing personal Arsenal men's first-team archive as a season-long tactical record, not a results table. Keep the existing static page, schema and Korean analytical style. Add only missing 2025-26 Premier League and UEFA Champions League reviews. Do not modify Web1, Web2, read-think-write, Supabase, authentication, other personal pages or existing 2026-27 data. Work on a new branch and submit a PR without merging it.

## Confirmed baseline and 53-match inventory

The latest `origin/main` at design time is `6f5444357a730aad4b03da3f0c24706cc548ccd2`. The complete `personal/arsenal-match-archive/matches.js` parses as 27 records: seven from 2026-27, plus 15 Premier League and five Champions League records from 2025-26. No ID is duplicated. The 2025-26 records below are already present and must not be recreated.

| Competition | Existing matches |
| --- | --- |
| Premier League | 1R Manchester United A; 2R Leeds H; 3R Liverpool A; 4R Nottingham Forest H; 5R Manchester City H; 6R Newcastle A; 7R West Ham H; 8R Fulham A; 9R Crystal Palace H; 10R Burnley A; 11R Sunderland A; 12R Tottenham H; 13R Chelsea A; 14R Brentford H; 15R Aston Villa A |
| UEFA Champions League | League Phase MD1 Athletic Club A; MD2 Olympiacos H; MD3 Atlético de Madrid H; MD4 Slavia Praha A; MD5 Bayern München H |

The following 33 matches are absent. This is the work queue, not a claim that the provisional schedule date is the actual match date. Match-specific dates, venues, scores and events must be independently checked against completed-match reports before insertion. The 20 existing 2025-26 reviews also require a source and factual audit; correct only substantiated errors in place, never duplicate those records.

| Competition | Missing matches |
| --- | --- |
| Premier League | 16R Wolverhampton H; 17R Everton A; 18R Brighton H; 19R Aston Villa H; 20R Bournemouth A; 21R Liverpool H; 22R Nottingham Forest A; 23R Manchester United H; 24R Leeds A; 25R Sunderland H; 26R Brentford A; 27R Tottenham A; 28R Chelsea H; 29R Brighton A; 30R Everton H; 31R Wolverhampton A; 32R Bournemouth H; 33R Manchester City A; 34R Newcastle H; 35R Fulham H; 36R West Ham A; 37R Burnley H; 38R Crystal Palace A |
| UEFA Champions League | League Phase MD6 Club Brugge A; MD7 Inter A; MD8 Kairat Almaty H; Round of 16 first leg Leverkusen A; Round of 16 second leg Leverkusen H; Quarter-final first leg Sporting CP A; Quarter-final second leg Sporting CP H; Semi-final first leg Atlético de Madrid A; Semi-final second leg Atlético de Madrid H; Final Paris Saint-Germain, neutral venue |

Inventory authorities: Premier League 2025/26 fixture list at `https://www.premierleague.com/en/news/4324539` and UEFA's completed 2025/26 results at `https://www.uefa.com/uefachampionsleague/news/029c-1e9a2f63fe2d-ebf9ad643892-1000/`. Because league fixtures were rescheduled, the fixture list is used for round/opponent inventory only. The Champions League final ended 1-1 and Paris won the shootout 4-3; use `homeScore: 1`, `awayScore: 1`, `result: "패"`, and explicitly explain the shootout in `summary` and `events`.

## Record contract

Preserve the `window.ARSENAL_MATCHES` array and the page's `matches.js` → `app.js` loading order. Existing fields remain authoritative: `id`, `date`, `season`, `competition`, `round`, `venue`, `home`, `away`, `homeScore`, `awayScore`, `result`, `title`, `subtitle`, `verdict`, `summary`, `decisive`, `arteta`, `nextWatch`, `stats`, `opponentStats`, `sources`, and where substantiated `lineup`, `events`, `media`. Do not introduce a second renderer, data loader, schema or third-party dependency.

Every new record has a unique, date-based ID; `YYYY-MM-DD` date; `season: "2025-26"`; an exact competition string of `Premier League` or `UEFA Champions League`; and league rounds `1R` through `38R`. Champions League stages are `League Phase MD1` through `League Phase MD8`, `Round of 16 1st Leg`, `Round of 16 2nd Leg`, `Quarter-final 1st Leg`, `Quarter-final 2nd Leg`, `Semi-final 1st Leg`, `Semi-final 2nd Leg`, and `Final`. Scores are regulation plus extra-time match scores, with a separate shootout note where applicable. Preserve the existing Korean nominal sentence endings and distinguish observed match facts, attributed external interpretation and our season-spanning inference.

Each new review has approximately three `summary` items, three to four `decisive` items, approximately three `arteta` items and three to four `nextWatch` items. Discuss only supported tactical claims. Trace, where relevant rather than mechanically in every game, Raya's build-up and long kicks, the No. 9 role, target play and second balls, midfield combinations, full-back positions, opposite-wing output, high-press and low-block responses, rest defence, set pieces, in-game adjustments and strong away-match risk. Link hypotheses to the prior match and say what subsequent match would test them. Record major goals, red cards and consequential substitutions in `events`; use a sourced `lineup` when the full XI and substitutions can be verified.

## Research and provenance

For each missing game, verify core match facts with an official completed-match page from Arsenal, Premier League or UEFA where available, plus at least one independent reliable report or tactical analysis. Record both in `sources` with precise labels and working original URLs. Use Arsenal or competition match pages as the first choice for photo-gallery/highlight links in `media`; an opponent club's official gallery is acceptable. Do not download or copy copyrighted images. Leave `photos` absent unless a stable public image URL and permissible reuse are both established.

Check Arsenal and opponent possession, shots, xG and big chances where available. Mark an unverified value `"—"`. For xG, use one identified provider for both teams in a match and state the provider in a `sources` label; do not splice values from different providers. Source labels must make the provenance of other populated statistics clear as well. A link to a report containing a photograph is not relabelled as an official gallery. Check that media links point to the relevant game and are reachable; inaccessible or ambiguous links are omitted rather than guessed.

## Work sequence and files

Research and add five to eight chronologically related matches per batch, beginning with December and continuing through the May finale. Before each batch, compare against the current `matches.js` IDs and round inventory. After each batch, run JS syntax, duplicate-ID, round-uniqueness and season-count checks, and exercise the page. Review adjacent records' `nextWatch` hypotheses against the next researched game before committing that batch. Never rewrite the entire array wholesale or regenerate existing matches.

Only `personal/arsenal-match-archive/matches.js` should change for match content, including any source-proven corrections to existing 2025-26 records. Add a focused archive validation script or test under the same directory for durable count, schema and provenance checks. Change `app.js`, `index.html` or `styles.css` only if a demonstrated archive-page defect prevents the requested verification and the change is separately justified and tested. The design and implementation-plan documents live under `docs/superpowers/` and do not change a production page.

## Verification and completion

The validator must assert exactly 38 distinct Premier League rounds, exactly 15 distinct Champions League rounds/stages, exactly 53 total 2025-26 reviews, no duplicate IDs or invalid dates, required text blocks, at least two distinct source URLs for each added match, safe URL schemes, and no duplicate match identity. Compare the existing 2026-27 records against their baseline serialization to catch accidental mutation. Run Node syntax checks after every batch and full validation at completion.

Serve `personal/arsenal-match-archive/index.html` locally and run browser checks at desktop and mobile widths: season filter, both competition filters, clicked review identity, valid media link targets, no console errors and no layout overflow. Run relevant local repository checks and inspect all PR CI results; report any nonapplicable workflows separately. Do not merge if checks fail. The PR report states EPL 38/38, UCL 15/15, total 53, how many reviews have a verified actual photo-gallery or video link (not merely any `media` item), changed files, test/CI results, PR URL and any remaining evidentiary uncertainty. If a record lacks enough sources for a defensible tactical analysis, do not fabricate it or describe the archive as complete.

## 예정 경기 줄 (S46-26, 2026-10-31)

폰 아스날 위젯(`android-app/.../WidgetArsenal.kt`)의 '다음 경기' 칸과 Web2 아스날 화면의 '예정' 줄을 위해, `app/arsenal/matches.js`에 끝나지 않은 경기를 같은 배열 안의 짧은 줄로 둔다.

- 표시: `"upcoming": true`. 점수(`homeScore`·`awayScore`)가 없다. 위젯은 점수가 없고 날짜가 오늘 이후인 줄을 다음 경기로 쓰고, 화면·검사는 `upcoming` 표시로 예정 줄을 가린다.
- 둘 수 있는 키는 이것뿐이다: `id`, `upcoming`, `date`, `kickoff`, `season`, `competition`, `round`, `venue`(확정된 경기장만, 없으면 뺌), `home`, `away`, `broadcast`(선택, S47-63: 국내 중계 이름 글자 40자까지. 예: `쿠팡플레이`. 찾지 못하면 칸을 넣지 않는다), `sources`(공식 일정 https 링크). 결과·득점자(`goals`)·득점 출처·통계·라인업·사건·리뷰 글(`title`·`subtitle`·`verdict`·`summary` 등)은 넣지 않는다.
- `id`: 끝난 경기와 같은 규칙(`현지 경기 날짜-상대-home|away[-ucl|-carabao|-facup]`). 끝나면 같은 `id`의 결과 줄로 바꾸므로 id는 그대로 이어진다.
- `date`·`kickoff`: **한국 시간** 기준 날짜와 `HH:MM`. 영국 16:30 GMT 일요일 경기는 `date` = 다음 날(월), `kickoff` = `01:30`. 결과 줄로 바꿀 때 `date`는 끝난 경기 규칙(현지 경기 날짜)으로 고친다. 시각이 공식으로 확인되지 않은 경기는 넣지 않는다.
- `competition`: `Premier League`, `UEFA Champions League`, `Carabao Cup`, `FA Cup` 중 하나. `round`는 끝난 경기와 같은 표기(`9R`, `League Phase MD4` 등).
- 개수: 늘 다음 공식 경기 3개. 지난 날짜(한국 날짜가 오늘보다 앞)인 예정 줄은 검사(`scripts/arsenal/validate-archive.mjs`)가 실패시킨다 — 끝난 경기는 결과 줄로 바꾸고 다음 경기를 더한다.
- 검사: 끝난 경기 검사는 그대로이고, 점수가 없는 줄은 `upcoming` 표시가 있어야 한다(시즌 무관). 2026-27 기록 보호(기준 커밋 대조)는 예정 줄을 지킬 기록으로 보지 않는다(시각 변경·결과 줄로 교체·삭제 허용). 거꾸로 결과 줄을 예정 줄로 되돌리면 실패한다.
- 화면: Web2 아스날 목록 위에 `예정 · 11.2.(월) 01:30 원정 리버풀 · 프리미어리그` 모양의 작은 줄(누르지 않음). `broadcast`가 있으면 끝에 ` · 중계 쿠팡플레이`를 붙인다. 경기 수·시즌·기록·통계·득점 계산에는 들어가지 않는다. 옛 기록 페이지(`personal/arsenal-match-archive`)는 예정 줄을 보이지 않는다.

## 리뷰 칸과 사진·영상 필수 (요청 #3942, 2026-12-10 사용자 결정)

이 절은 결과 줄을 더하거나 고치는 모든 세션(이 계정이든 다른 계정·다른 예약이든)이 따른다. 위 영어 절의 "photos는 확인될 때만" 문장보다 이 절이 우선한다(2026-12-01 이후 결과 줄).

- **리뷰 칸**: 화면(`app/arsenal.js`)은 `승패를 가른 핵심`(`decisive`)·`아르테타의 선택`(`arteta`)·`다음 경기에서 볼 것`(`nextWatch`) 세 칸을 늘 펼쳐 보인다(접기 단추 없음). 세 칸 내용은 글머리 목록이므로 자료는 한 항목에 한 요점인 문자열 배열(각 3개 이상)로 쓴다. `경기 한눈에 보기`(`summary`)는 지금처럼 접는 칸(처음 펼침)이다.
- **사진 필수**: 2026-12-01 이후 결과 줄(`upcoming` 아님)은 `photos`가 1장 이상이어야 한다. 형식은 `{url, label, credit, link}`(모두 https·빈 글자 금지, 경기당 16장까지): `url`은 갤러리의 실제 이미지 파일 주소, `label`은 "<상대>전 · <매체> 갤러리 (짧은 캡션)", `credit`은 페이지에 적힌 사진 저작자·통신사, `link`는 그 사진이 실린 갤러리·기사 페이지. 경기 결과 줄을 처음 넣는 PR에 함께 넣는다(사진은 유예 없음).
- **하이라이트 영상 필수**: 같은 줄의 `media`에 `label`에 `하이라이트 영상`이 든 https 링크가 1개 이상 있어야 한다(예: `하이라이트 영상 · 쿠팡플레이`, `https://www.youtube.com/watch?v=<11자>`). 공식 중계사(국내 중계사 우선)·구단·대회 공식 채널의 영상을 실제로 열어 그 경기인지 확인한 뒤 넣는다. 영상이 늦게 올라오는 경우를 위해 경기 날짜 + 2일(한국 날짜)까지는 빠져도 경고만 나오고, 그 뒤로는 실패한다. 이미 들어간 줄에 영상만 더하는 것은 기준 비교에서도 허용된다(유튜브 링크만).
- **검사가 막는다**: `scripts/arsenal/validate-archive.mjs`(`MEDIA_RULE_SINCE`·`VIDEO_GRACE_DAYS`)가 위 규칙을 보고, `arsenal-archive-check` workflow가 `app/arsenal/**`를 고치는 PR마다 돌린다. 이 검사가 실패한 PR은 스스로 merge하지 않는다. 찾지 못한 사진·영상을 지어내지 않는다 — 못 찾았으면 PR을 merge하지 말고 PR 본문에 적는다.
- 2026-12-01 전 결과 줄은 지금 상태 그대로 허용한다(옛 경기를 한꺼번에 다시 찾으라는 규칙이 아니다). 규칙을 넣은 PR에서 채우지 못한 12월 세 줄은 `BACKFILL_IDS`로 `BACKFILL_UNTIL`(2026-12-12)까지만 경고이고, 그 뒤 자동 업데이트 PR은 이 세 줄을 채워야 통과한다. 채우면 그 id를 목록에서 지운다.
