// 한글(hwpx) 주간 보고 글자 색 기준 한 곳. 앱 화면 색 토큰(theme-tokens.css)과 같은 값이어야 하며,
// tests/weekly-hwpx-colors.test.mjs 가 둘이 어긋나면 실패시킨다(CSS 는 JS 를 불러올 수 없어 값이 두 곳에 있다).
// (n) 세부 내용 소제목: 앱 화면 --ds-weekly-h3-ink (밝은 화면 값).
export const DETAIL_HEADING_COLOR = '#3D6B3A';
// 표 칸 글자: 모두 검정(요청함 12/5).
export const CELL_TEXT_COLOR = '#000000';
