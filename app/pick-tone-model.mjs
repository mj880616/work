// VIEW-탭거르기통일(2026-11-28 사용자 결정, docs/design/approved/view-filter-unify.md): 탭의 고른 칸과 거르기 ▾ 상자가 함께 쓰는 바탕색.
// 메뉴 › 화면 색 창 아래 '버튼·탭 색'에서 열네 가지 중 하나를 고르고 서버 화면 기억(view_prefs.pick_tone)에 둔다. 기본은 차분한 회색(칸을 지움).
// THEME-흙빛·탭색(사용자 2026-11-30): 카키·모카·국방색 연한 바탕을 더하고, 뺀 화면 색과 짝이던 연보라·라벤더·하늘·민트는 뺐다(옛 저장값은 기본 회색으로 보임 — keepPickTone).
// 실제 색 값은 app/theme-tokens.css 한 곳(:root[data-pick-tone="…"])이 정하고, 이 표는 이름·고르기 칸 견본·글자 색(대비 4.5:1 자동)을 맞춘다.
// tests/pick-tone.test.mjs가 이 표와 CSS·DB 검사(20261128230000·20261130130000)의 이름·색·대비를 함께 본다. DOM·네트워크 없음.
export const PICK_TONE_DEFAULT = 'gray';
export const PICK_TONES = Object.freeze([
  {id: 'gray', name: '기본 회색', hex: '#e6e4df'},
  {id: 'sand', name: '모래', hex: '#ece3d2'},
  {id: 'beige', name: '베이지', hex: '#e9dccb'},
  {id: 'khaki', name: '카키', hex: '#e5dfc6'},
  {id: 'mocha', name: '모카', hex: '#e3dbd0'},
  {id: 'army', name: '국방색', hex: '#dadfcb'},
  {id: 'sage', name: '쑥', hex: '#dde5d0'},
  {id: 'olive', name: '올리브', hex: '#e3e2c8'},
  {id: 'apricot', name: '살구', hex: '#f0dccf'},
  {id: 'rose', name: '장미', hex: '#ecd7da'},
  {id: 'slate', name: '청회색', hex: '#d5dde3'},
  {id: 'charcoal', name: '짙은 회색', hex: '#5b5a55'},
  {id: 'navy', name: '남색', hex: '#3b4a63'},
  {id: 'forest', name: '숲', hex: '#3e5a48'},
]);
export const PICK_TONE_IDS = Object.freeze(PICK_TONES.map(t => t.id));
export const INK_DARK = '#2a2a23', INK_LIGHT = '#f6f4ee';
export const keepPickTone = v => (PICK_TONE_IDS.includes(v) ? v : PICK_TONE_DEFAULT);
export const toneOf = id => PICK_TONES.find(t => t.id === keepPickTone(id));

// WCAG 상대 밝기·대비.
const channel = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export function luminance(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  if (!m) return NaN;
  const [r, g, b] = m.slice(1).map(x => channel(parseInt(x, 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// 바탕 밝기로 글자 색을 정한다: 진한 글자와 밝은 글자 중 대비가 큰 쪽.
export const inkFor = hex => (contrast(hex, INK_DARK) >= contrast(hex, INK_LIGHT) ? INK_DARK : INK_LIGHT);
// 화면 html에 붙일 값: 기본이면 속성을 지운다(null).
export const toneAttr = id => (keepPickTone(id) === PICK_TONE_DEFAULT ? null : keepPickTone(id));
