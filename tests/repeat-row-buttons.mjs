// UI-반복단추줄이기(2026-11-28 14:05 사용자 결정, docs/design-decisions.md UI-버튼기준 '반복 줄 단추'): 줄·카드마다 되풀이되는 동작에
// 테두리(채움) 단추(② secondary·ghost·danger, ① primary, 옛 .mini)를 붙이지 않는다 — 글자 단추(③ row-act) 또는 ⋮ 메뉴.
// 이 검사기는 화면 코드(app/ 아래 *.js·*.mjs, 하위 폴더 포함·외부 라이브러리 제외)에서 '되풀이해 그리는 줄' 안에서 만드는 테두리 단추를 센다.
//   되풀이해 그리는 줄 = 같은 줄에 .map( · .forEach( · for( 가 있는 줄(목록을 줄마다 그리는 자리).
//   테두리 단추 = 그 줄의 <button … class="…"> 또는 el('button','…')·createElement('button') 뒤 className에 테두리 종류 클래스가 있는 것.
// 줄 하나만 보는 어림 검사라 놓치는 곳이 있다. 기준표(tests/repeat-row-buttons-baseline.json)보다 늘면 실패하고, 줄면 기준표를 줄이라고 알린다.
// DESIGN-반복단추 나머지(2026-11-29 사용자 신고 '홈 읽을 만한 글 › 관심 주제 창 단추'): 그 창의 [확정][수정][빼기]를 못 센 까닭 두 가지를 막는다.
//   ① 화면 전용 클래스(.ni-btn 등)는 테두리 종류 이름이 아니어도 화면 CSS가 테두리를 그린다 → app/ 아래 *.css에서 'border: … solid'를 주는
//      클래스(규칙의 마지막 고르기 조각 안 클래스)도 테두리 단추로 센다. ③ 글자 버튼(row-act)·⑥ 아이콘(icon-btn)·④ 칩(…chip…)·고르기 칸(ds-seg-btn)·사진(…thumb…)·완료 동그라미(…check…)는 빼고(공용 테두리 종류 이름이 붙으면 그대로 센다).
//   ② 줄 하나를 그리는 함수(rowHtml 등)가 반복 줄과 다른 줄에 있다 → 반복 줄에서 부르는 함수(.map(r => rowHtml(r)) · .map(rowHtml))의 몸통 줄도 센다.
// 같은 줄에 'repeat-row-ok'를 적으면 뺀다(한 화면에 한 번만 그리는 단추가 우연히 반복 줄에 걸린 경우만).
import {readFileSync, readdirSync, statSync} from 'node:fs';

export const BORDERED = ['secondary', 'ghost', 'danger', 'primary', 'mini'];
const NOT_BORDERED = /^(row-act|icon-btn|ds-seg-btn)$|chip|thumb|check/;
const LOOP = /\.map\(|\.forEach\(|\bfor\s*\(/;
const SKIP = /(^|\/)(vendor|rhwp-[\d.]+|node_modules|release-notes)(\/|$)|\.min\.js$/;

// ① 화면 CSS가 테두리를 그리는 클래스: 'border: … solid …'(0·none 아님)를 주는 규칙의 마지막 고르기 조각 안 클래스.
//    거꾸로 'border:0'·'all:unset'을 주는 클래스(줄 전체가 단추인 글자 줄 등)는 테두리 없음으로 본다(공용 ghost가 붙어 있어도).
export function cssBorderClasses(css) {
  const last = new Map(); // 같은 파일 안에서는 뒤 규칙이 이긴다.
  for (const m of String(css).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const b = m[2].match(/(?:^|;)\s*border\s*:\s*([^;]+)/);
    const none = /(?:^|;)\s*all\s*:\s*unset/.test(m[2]) || (b && /^\s*(0|none)\b/.test(b[1]));
    if (!none && !(b && /\bsolid\b/.test(b[1]))) continue;
    for (const sel of m[1].split(',')) {
      const tail = sel.trim().split(/[\s>+~]+/).pop() || '';
      if (/:(hover|focus|focus-visible|focus-within|active|disabled|checked)\b|::/.test(tail)) continue;
      for (const c of tail.replace(/:[\w-]+(\([^)]*\))?/g, '').matchAll(/\.([\w-]+)/g)) last.set(c[1], none ? 'bare' : 'bordered');
    }
  }
  const bordered = new Set(), bare = new Set();
  for (const [c, v] of last) (v === 'bare' ? bare : bordered).add(c);
  return {bordered, bare};
}
export const cssBorderedClasses = css => cssBorderClasses(css).bordered;
// extra: Set(화면 CSS가 테두리를 그리는 클래스) 또는 {bordered, bare}(bare = 화면 CSS가 테두리를 지우는 클래스).
const isBordered = (cls, extra) => {
  const list = String(cls).replace(/\$\{[^}]*\}/g, ' ').split(/\s+/).filter(Boolean);
  const bordered = extra instanceof Set ? extra : extra?.bordered, bare = extra instanceof Set ? null : extra?.bare;
  if (bare && list.some(c => !BORDERED.includes(c) && bare.has(c) && !bordered?.has(c))) return false;
  if (list.some(c => BORDERED.includes(c))) return true;
  return !list.some(c => NOT_BORDERED.test(c)) && list.some(c => bordered?.has(c));
};

// 한 줄에서 테두리 단추를 만드는 곳의 클래스 글자들. extra = 화면 CSS가 테두리를 그리는 클래스(①).
export function borderedOnLine(line, extra) {
  const out = [];
  for (const m of line.matchAll(/<button\b[^>]*?class=(["'])([^"']*)\1/g)) if (isBordered(m[2], extra)) out.push(m[2]);
  for (const m of line.matchAll(/\bel\(\s*['"]button['"]\s*,\s*['"]([^'"]*)['"]/g)) if (isBordered(m[1], extra)) out.push(m[1]);
  for (const m of line.matchAll(/createElement\(\s*['"]button['"]\s*\)[^;]*?className\s*=\s*['"]([^'"]*)['"]/g)) if (isBordered(m[1], extra)) out.push(m[1]);
  return out;
}
// ② 반복 줄에서 부르는 함수 이름(.map(r => rowHtml(r, …)) · .forEach(x => paintRow(x)) · .map(rowHtml)).
function loopCallees(lines) {
  const out = new Set();
  for (const line of lines) {
    if (!LOOP.test(line) || /repeat-row-ok/.test(line)) continue;
    for (const m of line.matchAll(/\.(?:map|forEach|flatMap)\(\s*(?:(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>\s*)?([A-Za-z_$][\w$]*)\s*[(),]/g)) out.add(m[1]);
  }
  return out;
}
// 그 함수의 몸통 줄 범위(한 줄 화살표 함수면 그 줄, 아니면 같은 들여쓰기의 닫는 '}' 줄까지).
function bodyRanges(lines, names) {
  const out = [];
  lines.forEach((line, i) => {
    const d = line.match(/^(\s*)(?:export\s+)?(?:async\s+)?function\s+([\w$]+)\s*\(|^(\s*)(?:export\s+)?(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/);
    if (!d || !names.has(d[2] || d[4])) return;
    const indent = (d[1] ?? d[3] ?? '').length;
    if (!d[2] && !/[{(`]\s*$/.test(line)) { out.push([i, i]); return; }
    let j = i + 1;
    while (j < lines.length && !new RegExp(`^\\s{${indent}}[}\\)\`]`).test(lines[j])) j++;
    out.push([i, Math.min(j, lines.length - 1)]);
  });
  return out;
}
export function countFile(src, extra) {
  const hits = [], lines = String(src).split('\n'), seen = new Set();
  const take = i => { if (seen.has(i) || /repeat-row-ok/.test(lines[i])) return; seen.add(i); for (const cls of borderedOnLine(lines[i], extra)) hits.push({line: i + 1, cls}); };
  lines.forEach((line, i) => { if (LOOP.test(line)) take(i); });
  for (const [a, b] of bodyRanges(lines, loopCallees(lines))) for (let i = a; i <= b; i++) take(i);
  return hits.sort((x, y) => x.line - y.line);
}
function walk(dir, base, files, re = /\.m?js$/) {
  for (const f of readdirSync(dir).sort()) {
    const p = `${dir}/${f}`, rel = `${base}/${f}`;
    if (SKIP.test(rel)) continue;
    if (statSync(p).isDirectory()) walk(p, rel, files, re);
    else if (re.test(f)) files.push(rel);
  }
  return files;
}
const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
export function screenBorderedClasses(root = ROOT) {
  const out = {bordered: new Set(), bare: new Set()};
  for (const f of walk(`${root}/app`, 'app', [], /\.css$/)) { const r = cssBorderClasses(readFileSync(`${root}/${f}`, 'utf8')); r.bordered.forEach(c => out.bordered.add(c)); r.bare.forEach(c => out.bare.add(c)); }
  return out;
}
export function scan(root = ROOT) {
  const out = {}, extra = screenBorderedClasses(root);
  for (const f of walk(`${root}/app`, 'app', [])) { const n = countFile(readFileSync(`${root}/${f}`, 'utf8'), extra).length; if (n) out[f] = n; }
  return out;
}
export function compare(actual, baseline) {
  const grown = [], reduced = [];
  for (const [f, n] of Object.entries(actual)) { const lim = baseline[f] ?? 0; if (n > lim) grown.push(`${f}: ${lim} -> ${n}`); else if (n < lim) reduced.push(`${f}: ${lim} -> ${n}`); }
  for (const [f, n] of Object.entries(baseline)) if (!(f in actual) && n) reduced.push(`${f}: ${n} -> 0`);
  return {grown, reduced};
}
