// NOTE-노트편집기PC ①(2026-12-06): 편집기 '블록' 아이콘 한 곳. '/' 목록이 쓰고, 위 버튼 줄(③)도 같은 그림을 쓴다(그림을 두 곳에 두지 않는다).
// 선 그림(24칸, 선 굵기 1.7)이고 색은 글자색을 따른다. 제목은 H1~H3 글자.
const NS = 'http://www.w3.org/2000/svg';
const LINE = (...d) => d.map(x => ['path', {d: x}]);
export const BLOCK_ICONS = {
  h1: [['text', {x: '12', y: '17', 'text-anchor': 'middle', 'font-size': '12', 'font-weight': '700', fill: 'currentColor', stroke: 'none', text: 'H1'}]],
  h2: [['text', {x: '12', y: '17', 'text-anchor': 'middle', 'font-size': '12', 'font-weight': '700', fill: 'currentColor', stroke: 'none', text: 'H2'}]],
  h3: [['text', {x: '12', y: '17', 'text-anchor': 'middle', 'font-size': '12', 'font-weight': '700', fill: 'currentColor', stroke: 'none', text: 'H3'}]],
  bullet: [...LINE('M9 7h11M9 12h11M9 17h11'), ['circle', {cx: '4.5', cy: '7', r: '1', fill: 'currentColor'}], ['circle', {cx: '4.5', cy: '12', r: '1', fill: 'currentColor'}], ['circle', {cx: '4.5', cy: '17', r: '1', fill: 'currentColor'}]],
  ordered: [...LINE('M10 7h10M10 12h10M10 17h10'), ['text', {x: '4.5', y: '9', 'text-anchor': 'middle', 'font-size': '7', fill: 'currentColor', stroke: 'none', text: '1'}], ['text', {x: '4.5', y: '14', 'text-anchor': 'middle', 'font-size': '7', fill: 'currentColor', stroke: 'none', text: '2'}], ['text', {x: '4.5', y: '19', 'text-anchor': 'middle', 'font-size': '7', fill: 'currentColor', stroke: 'none', text: '3'}]],
  // NOTE-노트편집기PC ③: the same 번호 icon drawn with strokes only (no <text>), for a button whose letters must stay the only text of the button.
  orderedLine: LINE('M10 7h10M10 12h10M10 17h10', 'M4 5.2l1.4-.7V9', 'M3.8 11.4a1.3 1.3 0 0 1 2.5.4c0 1-2.5 1.7-2.5 2.8h2.7', 'M3.8 16.3h2.3l-1.3 1.5a1.2 1.2 0 1 1-1.1 1.8'),
  check: [...LINE('M4 5h6v6H4zM4 14h6v6H4z', 'M13 8h7M13 17h7', 'M5.2 8l1 1 1.8-2')],
  quote: LINE('M6 6v12', 'M10 8h10M10 12h10M10 16h6'),
  toggle: LINE('M5 6l5 4-5 4', 'M13 8h7M13 13h7M5 19h15'),
  code: LINE('M9 7l-5 5 5 5M15 7l5 5-5 5'),
  rule: LINE('M4 12h16'),
  vrule: LINE('M12 4v16'),
  table: LINE('M4 5h16v14H4zM4 10h16M4 15h16M10 5v14'),
  photo: [['path', {d: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5'}], ['circle', {cx: '9', cy: '9.5', r: '1.3'}]],
  subnote: LINE('M6 3h9l4 4v14H6z', 'M14 3v5h5', 'M9 13h7M9 17h7'),
};
export function blockIcon(key, size = 16) {
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({viewBox: '0 0 24 24', width: String(size), height: String(size), 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'})) svg.setAttribute(k, v);
  svg.classList.add('ed-block-icon');
  for (const [tag, attrs] of BLOCK_ICONS[key] || []) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) k === 'text' ? (el.textContent = v) : el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}
