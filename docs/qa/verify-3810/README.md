# PR #3810 검증 기록 (검증 세션 VF15)

합성 자료(가짜 기사·example.org), 코드 수정 없음. 후 = PR head `958c2f6`, 전 = main `1eb8bc4`. 실제 앱(`app/`) + 시험용 가짜 서버(`tests/app-e2e/helpers/news-server.mjs`·`reading-edit-title.spec.mjs` 서버), PC 1280·폰 412.
화면 코드(now-detail.js·reading.js·news 화면)는 이 PR에서 바뀌지 않았다. 바뀐 것은 저장한 글 사본 제목 맞춤(`app/reading-data.js`·`reading-model.mjs`)과 서버(Edge) 쪽이다.

## 결과표

| 항목 | 결과 |
| --- | --- |
| 읽을 거리 목록: 한국어 제목이 있는 외국어 글 | 처음 그릴 때부터 한국어. 목록 줄 제목이 그려진 모든 순간을 기록(MutationObserver+rAF)했더니 `가짜 외국 기사` 하나뿐, 영어가 한 번도 그려지지 않음(PC·폰, 전·후 같음) |
| 한국어 제목이 아직 없는 외국어 글 | 원문 제목 그대로 + `lang="en"`. 번역 단추 누른 뒤에도 머리·목록 제목은 영어 그대로(전·후 같음 — 범위 밖 발견 ①) |
| 번역 실패(서버가 오류) | 원래 제목 그대로, 본문 칸에 `번역할 본문이 없어요` 안내(전·후 같음) |
| 한국어 글 | 제목·`lang` 없음·원문 제목 줄 없음·번역 단추 없음, 그대로(전·후 같음) |
| 글 읽기 머리(외국어) | 한국어 제목 → 원문 제목 한 줄 작고 흐리게(`.nd-orig`) → 원문 막대(`원문 전체 · 매체`, 복사·지구본·−·＋·⋯) 순서. 이웃 화면(한국어 글 보기)과 같은 줄·간격. 가로 넘침 없음. 전·후 측정값(위치·크기·글자) 완전히 같음 |
| 저장한 글 목록(영어 제목으로 저장된 외국어 글에 한국어 제목이 생김) | 전: 영어 그대로. 후: 한국어로 바뀜(사람이 고친 제목 줄은 그대로, 직접 넣은 줄은 그대로). **다만 처음 한 번은 영어가 먼저 그려졌다가 한국어로 바뀜**(그려진 순간 기록: `["A fake foreign headline","가짜 외국 제목"]`) — 남은 문제 |
| 저장한 글 글 보기 머리 | 한국어 제목만, 원문 제목 줄 없음(PR 본문이 밝힌 범위 밖, RD1 #3773과 같은 화면) |
| 화면 오류(pageerror·console.error) | 없음 |

## 사진 (before-/after- × pc-/phone-)

01 목록 · 02 외국어 글 보기 · 03 번역 켠 뒤 · 04 한국어 제목 없는 글 · 06 번역 실패 · 07 한국어 글 · 10 저장한 글 목록 · 11 저장한 글 보기

## 시험

- `node --test tests/security/news-feed.test.mjs` 29/29, `outside-feed.test.mjs` 108/108, `tests/reading-model.test.mjs` 19/19 (PR head).
- E2E `news-title-ko.spec.mjs`·`reading-edit-title.spec.mjs` 10/10 통과(PR head, 이 세션).
- Deno 실물 시험·실제 서버·실제 번역은 이 세션에 없어 못 돌림.

스크립트: `vf15-news.spec.mjs.txt`, `vf15-saved.spec.mjs.txt`(저장소 `tests/app-e2e/`에 넣어 실행, 환경변수 VF_OUT·VF_TAG).
