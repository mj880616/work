# V90-VF1 검증 사진·실측 (PR #3758)

- 대상: PR #3758(노트 블록 손잡이가 커서 블록을 따라온다). head `60112a7`(최신 main `93d33af` 위), 비교 기준 main `93d33af`.
- 방법: 정적 서버 둘(head·main)에 실제 앱(app/index.html + 앱 CSS 전부, 로그인·서버 모의, `tests/app-e2e/helpers/real-note-editor.mjs`와 같은 합성 노트)을 띄우고 실제 마우스(page.mouse)·키보드·CDP 터치로 잼. 글은 모두 합성.
- `results-head-*.json` / `results-main-*.json`: 단계별 손잡이 위치(px). `dTop` = 손잡이 top − 커서 블록 top, `dCenter` = 손잡이 가운데 − 커서 블록 첫 줄 가운데.
- `head-*.png` = PR 적용 후, `main-*.png` = 적용 전. `verify-script.txt` = 쓴 검증 스크립트(코드 아님, 참고용).
