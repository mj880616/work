// READ-본문폭(명진 12/04 "저장한 글 본문 폭 조절 가능하게 지금은 고정돼있음"): 글 보기 본문 폭 단계의 뜻(화면 없음, 시험 가능).
// 폭은 네 단계: 좁게 32em · 보통 44em(기본, 지금 모양) · 넓게 50em · 가득(칸 끝까지). em이라 글자 크기 [−][+]를 따라 한 줄 글자 수가 같다.
// 저장은 서버 view_prefs.col_widths.reading.body(PC) · body_f(폴드 펼침)에 em의 10배 숫자(기존 칸 폭 저장 길·새 DB 칸 없음). 기본(보통)은 칸을 지운다.
// 폰(600px 미만)은 화면이 좁아 효과가 없어 조절도 없다(colDevice가 'p').
export const READ_WIDTH_SCREEN = 'reading';
export const READ_WIDTH_KEY = 'body';
export const READ_WIDTHS = Object.freeze(['narrow', 'normal', 'wide', 'full']);
export const DEFAULT_READ_WIDTH = 'normal';
export const READ_WIDTH_EM = Object.freeze({narrow: 32, normal: 44, wide: 50, full: null});
export const READ_WIDTH_STORED = Object.freeze({narrow: 320, wide: 500, full: 800});
export const READ_WIDTH_LABEL = Object.freeze({narrow: '좁게', normal: '보통', wide: '넓게', full: '가득'});
export const keepReadWidth = v => (READ_WIDTHS.includes(v) ? v : DEFAULT_READ_WIDTH);
// 저장 숫자 → 단계(없거나 이상하면 보통).
export const readWidthFrom = stored => Object.keys(READ_WIDTH_STORED).find(k => READ_WIDTH_STORED[k] === stored) || DEFAULT_READ_WIDTH;
// 단계 → 저장 숫자(보통은 null = 칸을 지워 기본으로).
export const readWidthStored = v => (keepReadWidth(v) === DEFAULT_READ_WIDTH ? null : READ_WIDTH_STORED[keepReadWidth(v)]);
// 단추 하나로 돌려 가며 고른다: 좁게 → 보통 → 넓게 → 가득 → 좁게.
export const nextReadWidth = v => READ_WIDTHS[(READ_WIDTHS.indexOf(keepReadWidth(v)) + 1) % READ_WIDTHS.length];
// CSS max-width 값(가득은 제한 없음).
export const readWidthCss = v => { const em = READ_WIDTH_EM[keepReadWidth(v)]; return em == null ? 'none' : em + 'em'; };
