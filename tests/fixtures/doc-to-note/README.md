# 파일로 노트 만들기 시험 문서 (NOTE-파일로노트)

설계: `docs/design/doc-to-note.md`. 모든 글·숫자·그림은 지어낸 것이다(실제 기관·사람·자료와 관계없음).

| 파일 | 무엇 |
| --- | --- |
| `content.mjs` | 글 원본 한 곳(쪽마다 블록 차례, 각주, 그래프 숫자) |
| `make-fixtures.mjs` | 아래 파일을 다시 만든다: `node tests/fixtures/doc-to-note/make-fixtures.mjs`(전역 playwright·`unzip` 필요) |
| `report.pdf` | A4 5쪽(Chromium 인쇄, 글층 있음). 1쪽 표지 / 2쪽 요약·제1장(1.1·1.2·가.·나.)·각주 1 / 3쪽 제2장·표 1(병합 칸 3개)·각주 2·그림 1(벡터 막대그래프, 숫자 글자가 글층에 섞여 나옴) / 4쪽 2.2·그림 2(사진 그림, 그림 개체 1개)·각주 3 / 5쪽 제3장·참고 자료. 2~5쪽 오른쪽 위 머리말, 아래 가운데 '- n -' |
| `report.hwpx` | 같은 글의 HWPX. 바탕은 rhwp가 만든 `tests/fixtures/hwp-lab/sample.hwpx`의 머리 부분. 스타일 개요 1·2·3 = 장·절·항, `hp:tbl`(병합 칸 `cellSpan`), `hp:pic` 2개(`BinData/image1.png` 그래프, `image2.png` 사진), `hp:footNote` 3개, 머리말 `hp:header`, 쪽 번호 `hp:pageNum`, 쪽 나눔 4번. rhwp 0.8.7로 열면 5쪽(2026-12-10 확인) |
| `figure-chart.png`·`figure-photo.png` | 위 두 그림 원본(그림 비교용) |
| `expected.json` | 노트로 옮긴 뒤 기대하는 모양: 맨 위 노트(요약) + 장 하위 노트 3개, 블록 차례(제목 단계·문단·각주 인용·표·그림), 버릴 줄(머리말·쪽 번호) |

시험에서 볼 것(설계 11절 1번 PR): 글·표·그림 **차례가 expected.json과 같음**, 머리말·쪽 번호·표지 부제 없음, 각주가 그 문단 바로 아래, 그림 1 막대 숫자가 본문 문단으로 새지 않음(그림 칸 안 글자는 그림에 딸림).
