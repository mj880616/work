// NOTE-파일로노트(요청 #4019, 설계 docs/design/doc-to-note.md 3-1 P1): 열린 pdf.js 문서 → 중간 모양(doc-note-model.mjs 머리 설명).
// 화면을 모른다. pdf.js(app/pdf-lib 고정 판)는 부르는 쪽이 열어 넘긴다(lib = pdf.js 모듈, doc = getDocument().promise).
// 쪽마다: 글 좌표(getTextContent) → 줄 → 문단·제목, 그리기 명령(getOperatorList) → 표 격자·그림 자리.
// 그림 사진 자르기는 브라우저에서만(renderFigure: 캔버스). 이 파일의 나머지는 Node 시험에서도 돈다.
import {cleanText, joinLines, lineKey, PAGE_NUMBER, numberedLevel, LIST_MARK, KO_END, isTocTitle, TOC_LINE} from './doc-note-model.mjs';

// 상한(설계 9절): 쪽 200, 그림 300.
export const PDF_PAGE_MAX = 200;
export const PDF_FIGURE_MAX = 300;

const round = (v, q = 0.5) => Math.round(v / q) * q;
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function boxOf(m, x0, y0, x1, y1) {
  const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const bw = b => b[2] - b[0], bh = b => b[3] - b[1];
const inside = (b, x, y, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
const near = (a, b, gap) => a[0] - gap <= b[2] && b[0] - gap <= a[2] && a[1] - gap <= b[3] && b[1] - gap <= a[3];
const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const SENT_END = /[.!?。」』"'”’)\]]$|다\.?$/;
const CAPTION = /^\s*[<[(]?\s*(그림|표|사진|도표|Figure|Fig\.?|Table)\s*[\dⅠ-Ⅹ]+([.\-–]\d+)*\s*[>\])]?/i;

// ---------- 그리기 명령 → 선·면·그림 ----------
// pdf.js 6 경로 자료: 0 moveTo x y · 1 lineTo x y · 2 curveTo 6 · 3 quadraticCurveTo 4 · 4 closePath. 부분 경로(moveTo마다)의 상자와
// 축에 나란한 네모인지(점 4~5개, 가로·세로 변만)를 돌려준다. 자료를 못 읽으면 minMax 상자 하나.
export function subPaths(data, mm) {
  if (!data || typeof data.length !== 'number' || !data.length) return [{box:[mm[0], mm[1], mm[2], mm[3]], rect:false}];
  const out = []; let cur = null;
  const open = () => { cur = {pts:[], curve:false}; out.push(cur); };
  for (let i = 0; i < data.length;) {
    const c = data[i];
    if (c === 0) { open(); cur.pts.push([data[i + 1], data[i + 2]]); i += 3; }
    else if (c === 1) { if (!cur) open(); cur.pts.push([data[i + 1], data[i + 2]]); i += 3; }
    else if (c === 2) { if (!cur) open(); cur.curve = true; cur.pts.push([data[i + 1], data[i + 2]], [data[i + 3], data[i + 4]], [data[i + 5], data[i + 6]]); i += 7; }
    else if (c === 3) { if (!cur) open(); cur.curve = true; cur.pts.push([data[i + 1], data[i + 2]], [data[i + 3], data[i + 4]]); i += 5; }
    else if (c === 4) i += 1;
    else return [{box:[mm[0], mm[1], mm[2], mm[3]], rect:false}];
  }
  return out.filter(p => p.pts.length).map(p => {
    const xs = p.pts.map(q => q[0]), ys = p.pts.map(q => q[1]);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const n = p.pts.length, closed = n === 5 ? Math.hypot(p.pts[4][0] - p.pts[0][0], p.pts[4][1] - p.pts[0][1]) < 0.5 : n === 4;
    const axis = p.pts.every((q, k) => { const r = p.pts[(k + 1) % n]; return Math.abs(q[0] - r[0]) < 0.5 || Math.abs(q[1] - r[1]) < 0.5; });
    return {box, rect:!p.curve && closed && axis};
  });
}
const STROKE_OPS = lib => new Set([lib.OPS.stroke, lib.OPS.closeStroke, lib.OPS.fillStroke, lib.OPS.eoFillStroke, lib.OPS.closeFillStroke, lib.OPS.closeEOFillStroke]);
const STROKE_ONLY = lib => new Set([lib.OPS.stroke, lib.OPS.closeStroke]);
// pdf.js 6: constructPath args = [칠하기 명령, [경로], minMax(지역 좌표)]. 변환 행렬은 transform·save·restore로 따라간다.
export function shapesOf(lib, ops, view) {
  const O = lib.OPS, PAINT = new Set([O.fill, O.eoFill, O.stroke, O.fillStroke, O.eoFillStroke, O.closeStroke, O.closeFillStroke, O.closeEOFillStroke]);
  const STROKE = STROKE_OPS(lib), LINE_ONLY = STROKE_ONLY(lib);
  const IMG = new Set([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintImageXObjectRepeat]);
  const pageArea = (view[2] - view[0]) * (view[3] - view[1]);
  let m = [1, 0, 0, 1, 0, 0]; const stack = [];
  const rules = [], shapes = [], images = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], a = ops.argsArray[i];
    if (fn === O.save) stack.push(m);
    else if (fn === O.restore) m = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === O.transform) m = mul(m, a);
    else if (fn === O.paintFormXObjectBegin) { stack.push(m); if (Array.isArray(a && a[0]) && a[0].length === 6) m = mul(m, a[0]); }
    else if (fn === O.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === O.constructPath) {
      const op = a && a[0], mm = a && a[2];
      if (!PAINT.has(op) || !mm || mm.length < 4 || !isFinite(mm[0])) continue;
      // DOCIMP5: 경로 하나에 부분 경로가 여럿일 수 있다(표 선 전체를 한 경로로 칠하는 문서). 부분 경로마다 상자를 따로 본다.
      // 선만 긋는(stroke) 네모 = 칸 테두리 → 네 변을 선으로(칸마다 네모를 따로 긋는 표, 칸 사이가 떨어진 표).
      const stroke = STROKE.has(op);
      for (const sp of subPaths(a[1] && a[1][0], mm)) {
        const b = boxOf(m, sp.box[0], sp.box[1], sp.box[2], sp.box[3]);
        if (bw(b) * bh(b) > pageArea * 0.6) continue; // 쪽 바탕
        if ((bw(b) < 2.2 && bh(b) >= 4) || (bh(b) < 2.2 && bw(b) >= 4)) rules.push(b); // 선(표 격자·밑줄)
        else if (stroke && sp.rect && bw(b) >= 4 && bh(b) >= 4) {
          rules.push([b[0], b[1], b[0], b[3]], [b[2], b[1], b[2], b[3]], [b[0], b[1], b[2], b[1]], [b[0], b[3], b[2], b[3]]);
          if (!LINE_ONLY.has(op)) shapes.push(b); // 칠하고 긋는 네모는 바탕 면도 남긴다(표 안이면 그림에서 빠진다)
        }
        else if (bw(b) >= 2.2 && bh(b) >= 2.2) shapes.push(b);
      }
    } else if (IMG.has(fn)) {
      const b = boxOf(m, 0, 0, 1, 1);
      if (bw(b) >= 16 && bh(b) >= 16) images.push(b);
    }
  }
  return {rules, shapes, images};
}

// ---------- 표 격자 ----------
// 가로·세로 선이 서로 닿는 묶음 = 표 하나. 선이 칸을 가로지르지 않는 곳은 병합 칸.
function clusterBoxes(list, gap) {
  const groups = [];
  for (const b of list) {
    const hit = groups.filter(g => near(g.box, b, gap));
    if (!hit.length) { groups.push({box:b.slice(), items:[b]}); continue; }
    const g0 = hit[0];
    g0.items.push(b); g0.box = union(g0.box, b);
    for (const g of hit.slice(1)) { g0.items.push(...g.items); g0.box = union(g0.box, g.box); groups.splice(groups.indexOf(g), 1); }
  }
  // 합친 뒤 다시 닿는 묶음이 생길 수 있어 한 번 더.
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++) for (let j = i + 1; j < groups.length && !merged; j++) {
      if (near(groups[i].box, groups[j].box, gap)) { groups[i].items.push(...groups[j].items); groups[i].box = union(groups[i].box, groups[j].box); groups.splice(j, 1); merged = true; }
    }
  }
  return groups;
}
// 가까운 값(칸마다 따로 그은 테두리가 조금씩 어긋난 두 줄)을 한 줄로: 무리마다 가운데 값.
function uniq(vals, tol) {
  const s = vals.slice().sort((a, b) => a - b), groups = [];
  for (const v of s) if (groups.length && v - groups[groups.length - 1][0] <= tol) groups[groups.length - 1].push(v); else groups.push([v]);
  return groups.map(g => (g[0] + g[g.length - 1]) / 2);
}
// DOCIMP5: 칸 사이를 띄운 표(칸마다 네모를 따로 긋는 문서)는 이웃 칸 테두리가 2~3pt 떨어져 있다 — 묶음 거리 4pt, 같은 줄 판정 4pt.
// 칸 하나뿐인 표(테두리 상자·요약 상자·표지 상자)는 표가 아니라 상자(frame): 안의 글은 문단으로 흐른다(표 목록에는 두어 그림 판정에서 뺀다).
const GRID_GAP = 4, GRID_TOL = 4;
export function tablesOf(rules) {
  const out = [];
  for (const g of clusterBoxes(rules, GRID_GAP)) {
    const hs = g.items.filter(b => bh(b) < 2.2), vs = g.items.filter(b => bw(b) < 2.2);
    if (hs.length < 2 || vs.length < 2) continue;
    const ys = uniq(hs.map(b => (b[1] + b[3]) / 2), GRID_TOL).sort((a, b) => b - a); // 위 → 아래
    const xs = uniq(vs.map(b => (b[0] + b[2]) / 2), GRID_TOL);
    if (ys.length < 2 || xs.length < 2) continue;
    const hasV = (x, yTop, yBot) => vs.some(b => Math.abs((b[0] + b[2]) / 2 - x) <= GRID_TOL && b[1] <= (yTop + yBot) / 2 && b[3] >= (yTop + yBot) / 2);
    const hasH = (y, xL, xR) => hs.some(b => Math.abs((b[1] + b[3]) / 2 - y) <= GRID_TOL && b[0] <= (xL + xR) / 2 && b[2] >= (xL + xR) / 2);
    const R = ys.length - 1, C = xs.length - 1, taken = Array.from({length:R}, () => Array(C).fill(false)), rows = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        if (taken[r][c]) continue;
        let cs = 1; while (c + cs < C && !hasV(xs[c + cs], ys[r], ys[r + 1])) cs++;
        let rs = 1; while (r + rs < R && !hasH(ys[r + rs], xs[c], xs[c + cs])) rs++;
        for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) taken[r + i][c + j] = true;
        row.push({box:[xs[c], ys[r + rs], xs[c + cs], ys[r]], colspan:cs, rowspan:rs});
      }
      rows.push(row);
    }
    const cells = rows.reduce((s, r) => s + r.length, 0);
    out.push({box:g.box, rows, frame:cells === 1});
  }
  return out;
}

// ---------- 그림 자리 ----------
// 그림 개체와 (표 밖) 칠한 면을 가까운 것끼리 묶는다. 너무 작은 묶음(글 밑줄·점)은 버린다.
export function figuresOf({shapes, images}, tables) {
  // 표 안 면(칸 바탕)은 그림이 아니다. 상자(frame) 안에서는 상자 바탕(상자 넓이 80% 이상)만 뺀다(상자 안 그래프는 그림으로 남게).
  const within = (b, t) => b[0] >= t.box[0] - 2 && b[2] <= t.box[2] + 2 && b[1] >= t.box[1] - 2 && b[3] <= t.box[3] + 2;
  const inTable = b => tables.some(t => within(b, t) && (!t.frame || bw(b) * bh(b) >= 0.8 * bw(t.box) * bh(t.box)));
  const parts = [...images, ...shapes.filter(b => !inTable(b))];
  return clusterBoxes(parts, 14).map(g => g.box).filter(b => bw(b) >= 36 && bh(b) >= 24);
}

// ---------- 글 ----------
// 줄 끝 띄어쓰기: pdf.js 글 묶음(getTextContent)은 줄 끝 빈칸을 버리므로, 같은 차례로 흐르는 그리기 명령의 글자(showText)에서 찾는다.
// 자간 넓은 글(DOCIMP3): 제목을 글자마다 띄워 찍으면 pdf.js가 글자 사이에 빈칸을 끼워 '더 크 고'처럼 준다. 묶음 글이 '한 글자 + 빈칸'만으로
// 이어지면(자간 글) 실제 빈칸 글자(showText의 ' ')가 있는 곳에만 띄우고 나머지는 붙인 글을 돌려준다(out.text[i]). 쪽에 빈칸 글자가
// 하나도 없으면(빈칸을 위치로만 찍는 문서) 끼운 빈칸이 진짜인지 알 수 없어 그대로 둔다.
const TRACKED = /^(\S )+\S$/u;
export function trailingSpaces(lib, ops, items) {
  const chars = [], spaceAfter = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    if (ops.fnArray[i] !== lib.OPS.showText) continue;
    for (const g of ops.argsArray[i][0] || []) {
      if (!g || typeof g !== 'object') continue;
      const u = g.unicode || '';
      if (!u.trim()) { if (chars.length) spaceAfter[chars.length - 1] = true; continue; }
      for (const ch of u) if (ch.trim()) chars.push(ch);
    }
  }
  const hasSpace = spaceAfter.some(Boolean);
  const flat = chars.join(''); let cur = 0;
  const text = [];
  const out = items.map((it, i) => {
    const raw = String(it.str || ''), s = raw.replace(/\s+/g, '');
    if (!s) return /\s$/.test(raw);
    const at = flat.indexOf(s, cur);
    if (at < 0 || at - cur > 400) return /\s$/.test(raw);
    cur = at + s.length;
    if (hasSpace && TRACKED.test(raw.trim()) && [...s].length >= 2) {
      const cs = [...s]; let t = '', k = at;
      cs.forEach((ch, j) => { t += ch; k += ch.length; if (j < cs.length - 1 && spaceAfter[k - 1]) t += ' '; });
      text[i] = t;
    }
    return !!spaceAfter[cur - 1];
  });
  out.text = text; out.hasSpace = hasSpace;
  return out;
}

// 글 묶음 → 줄(같은 높이). 줄마다 x0·x1·y·글꼴 크기·굵기·줄 끝 띄어쓰기.
export function linesOf(items, spaces) {
  const glyphs = [];
  items.forEach((it, i) => {
    const str = (spaces.text && spaces.text[i]) || String(it.str || ''); if (!str.trim()) return;
    const t = it.transform || [1, 0, 0, 1, 0, 0], size = Math.hypot(t[2], t[3]) || Math.abs(t[3]) || 10;
    if (Math.abs(t[1]) > 0.1 * size) return; // 기운 글(도장·물 표시)은 본문 아님
    glyphs.push({str, x0:t[4], x1:t[4] + (it.width || 0), y:t[5], size:round(size, 0.25), font:it.fontName || '', bold:/bold|black|heavy|semibold|demi/i.test(it.fontName || ''), space:!!spaces[i], tracked:!!(spaces.text && spaces.text[i]), order:i});
  });
  // 큰 글(본문)부터 줄을 만들고, 작은 위첨자(각주 번호)는 그 줄에 붙인다.
  glyphs.sort((a, b) => b.size - a.size || a.order - b.order);
  const lines = [];
  for (const g of glyphs) {
    const line = lines.find(l => Math.abs(l.y - g.y) <= 0.35 * l.size && g.size >= 0.8 * l.size && g.x0 <= l.x1 + 3 * l.size && g.x1 >= l.x0 - 3 * l.size);
    if (line) { line.parts.push(g); line.x0 = Math.min(line.x0, g.x0); line.x1 = Math.max(line.x1, g.x1); continue; }
    const host = /^\*?\d{1,3}\)?$/.test(g.str.trim()) ? lines.find(l => g.size < 0.8 * l.size && g.y >= l.y - 0.2 * l.size && g.y <= l.y + 0.9 * l.size && g.x0 >= l.x0 - 2 && g.x0 <= l.x1 + 2 * l.size) : null;
    if (host) { host.refs.push(Number(g.str.replace(/\D/g, ''))); continue; }
    lines.push({y:g.y, size:g.size, x0:g.x0, x1:g.x1, parts:[g], refs:[]});
  }
  for (const l of lines) {
    l.parts.sort((a, b) => a.x0 - b.x0);
    // 글자 하나씩 따로 놓인 자간 글(묶음마다 한 글자): 줄의 묶음 60% 이상이 한 글자면 줄 전체를 자간 글로 본다(실제 빈칸 글자로만 띄움).
    if (spaces.hasSpace && l.parts.length >= 4 && l.parts.filter(p => [...p.str.trim()].length === 1).length >= l.parts.length * 0.6) for (const p of l.parts) p.tracked = true;
    let text = '';
    l.parts.forEach((p, i) => {
      const prev = l.parts[i - 1];
      const gap = prev ? p.x0 - prev.x1 : 0;
      // 자간 글 옆은 띄운 자리(위치)로 보지 않고 실제 빈칸 글자로만 띄운다(글자 사이 넓은 틈이 낱말 사이로 보이지 않게).
      const apart = prev && (prev.tracked || p.tracked) ? prev.space : gap > 0.15 * l.size || prev?.space;
      text += prev && apart && !/\s$/.test(text) && !/^\s/.test(p.str) ? ' ' + p.str : p.str;
    });
    l.text = cleanText(text);
    l.bold = l.parts.every(p => p.bold);
    l.space = l.parts[l.parts.length - 1].space;
  }
  return lines.filter(l => l.text).sort((a, b) => b.y - a.y || a.x0 - b.x0);
}

// ---------- 문서 전체 ----------
// 돌려주는 것: {title, pages, blocks(중간 모양), figures:[{ref, page, box}], scanned:[쪽 번호]}
export async function readPdf(lib, doc, opts = {}) {
  const N = Math.min(doc.numPages, PDF_PAGE_MAX);
  const pages = [];
  for (let n = 1; n <= N; n++) {
    const page = await doc.getPage(n);
    const view = page.view || [0, 0, 595, 842];
    const [tc, ops] = await Promise.all([page.getTextContent({disableNormalization:true}), page.getOperatorList()]);
    const spaces = trailingSpaces(lib, ops, tc.items);
    const lines = linesOf(tc.items, spaces);
    const shapes = shapesOf(lib, ops, view);
    const tables = tablesOf(shapes.rules);
    const figures = figuresOf(shapes, tables);
    pages.push({n, view, lines, tables, figures});
    if (page.cleanup) page.cleanup();
    if (opts.onPage) await opts.onPage(n, N);
  }
  return pagesToBlocks(pages, opts);
}

// ---------- 쪽 그림(DOCIMP3, 사용자 결정 2026-12-10, 설계 5절) ----------
// 글로 옮기면 내용을 잃는 쪽은 쪽 전체를 그림 한 장으로 넣고, 읽힌 글이 있으면 그 아래에 둔다.
//   scan  : 글층이 거의 없는 쪽(사진으로 찍은 쪽·글을 그림으로 만든 쪽) — 읽힌 글 20자 미만에 그림이 있다
//   font  : 글꼴이 깨진 쪽 — 읽힌 글의 30% 이상이 제어 문자·사용자 정의 영역·대체 문자(�)
//   design: 그림이 쪽 대부분(절반 이상)을 덮는 디자인 쪽 — 그림을 따로 잘라 넣으면 겹친 글·그림이 흩어진다
const BAD_CHAR = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd]/u;
export function badShare(text) {
  const cs = [...String(text || '')].filter(c => c.trim());
  return cs.length ? cs.filter(c => BAD_CHAR.test(c)).length / cs.length : 0;
}
function coverShare(view, boxes) {
  if (!boxes.length) return 0;
  const N = 24, w = (view[2] - view[0]) / N, h = (view[3] - view[1]) / N;
  let hit = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = view[0] + (i + 0.5) * w, y = view[1] + (j + 0.5) * h;
    if (boxes.some(b => inside(b, x, y))) hit++;
  }
  return hit / (N * N);
}
export function pageImageWhy(p) {
  const text = p.lines.map(l => l.text).join('');
  const chars = text.replace(/\s/g, '').length;
  if (chars < 20 && p.figures.length) return 'scan';
  if (chars >= 10 && badShare(text) >= 0.3) return 'font';
  if (coverShare(p.view, p.figures) >= 0.5) return 'design';
  return null;
}

// 쪽들(줄·표·그림 자리) → 중간 모양. Node 시험이 직접 부를 수 있게 나눠 둔다.
export function pagesToBlocks(pages, opts = {}) {
  const N = pages.length;
  // 1 머리말·꼬리말: 위·아래 띠(쪽 높이 9%)에서 숫자만 다른 같은 줄이 두 쪽 이상이면 버린다. 쪽 번호 꼴은 늘 버린다.
  const bandKey = (p, l) => { const h = p.view[3] - p.view[1]; return l.y > p.view[3] - h * 0.09 ? 'top' : l.y < p.view[1] + h * 0.09 ? 'bot' : null; };
  const seen = new Map();
  for (const p of pages) for (const l of p.lines) { const band = bandKey(p, l); if (!band) continue; const k = band + '|' + lineKey(l.text); seen.set(k, (seen.get(k) || new Set()).add(p.n)); }
  for (const p of pages) p.lines = p.lines.filter(l => { const band = bandKey(p, l); if (!band) return true; if (PAGE_NUMBER.test(l.text)) return false; return (seen.get(band + '|' + lineKey(l.text)) || new Set()).size < 2; });

  // 2 본문 글꼴 크기 = 글자 수로 가장 많이 쓴 크기.
  const sizeCount = new Map();
  for (const p of pages) for (const l of p.lines) sizeCount.set(l.size, (sizeCount.get(l.size) || 0) + l.text.length);
  const body = [...sizeCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;

  // 3 표지: 여러 쪽 문서의 첫 쪽에 줄이 적고(8줄 이하) 표가 없으면 표지 — 가장 큰 줄이 문서 제목, 나머지는 버린다.
  let title = '';
  // 상자(칸 하나 표 — 표지 제목 테두리 등)는 표로 치지 않는다(DOCIMP5).
  for (const p of pages) p.tables = p.tables.filter(t => !t.frame);
  // 목차 쪽(DOCIMP5): '목차'·'차례' 제목 줄이 있는 쪽은 통째로 버린다(차례 줄이 장 제목으로 한 번 더 잡혀 같은 장이 두 번 생기지 않게).
  // 제목 줄 없이 차례 줄(점선 + 쪽 번호)이 셋 이상인 쪽은 차례 줄과 쪽 번호만 남은 줄을 버린다.
  for (const p of pages) {
    if (p.lines.some(l => isTocTitle(l.text))) { p.lines = []; p.tables = []; p.figures = []; continue; }
    if (p.lines.filter(l => TOC_LINE.test(l.text)).length >= 3) p.lines = p.lines.filter(l => !TOC_LINE.test(l.text) && !/^\d{1,4}$/.test(l.text));
  }
  if (N > 1 && pages[0].lines.length && pages[0].lines.length <= 8 && !pages[0].tables.length) {
    const big = pages[0].lines.slice().sort((a, b) => b.size - a.size)[0];
    title = big.text; pages[0].lines = []; pages[0].figures = [];
  }

  // 4 각주: 쪽 아래, 본문보다 작은 글, 'n)'·'n ' 으로 시작하고 그 쪽 본문에 같은 번호가 걸린 줄(이어지는 작은 줄은 붙인다).
  const notes = new Map(); // 쪽 → {n: 글}
  for (const p of pages) {
    const refs = new Set(p.lines.flatMap(l => l.refs));
    if (!refs.size) continue;
    const map = {}; let last = null;
    const h = p.view[3] - p.view[1];
    p.lines = p.lines.filter(l => {
      if (l.size >= body * 0.95 || l.y > p.view[1] + h * 0.45) { last = null; return true; }
      const m = l.text.match(/^\*?(\d{1,3})\)?\s+(.+)$/);
      if (m && refs.has(Number(m[1]))) { last = Number(m[1]); map[last] = m[2]; return false; }
      if (last != null) { map[last] = joinLines(map[last], l.text, true); return false; }
      return true;
    });
    notes.set(p.n, map);
  }

  // 5 제목 후보: 본문보다 1.15배 크거나(굵고 본문 이상) 짧고(60자) 문장으로 끝나지 않는 줄. 크기 순위로 단계, 번호 모양이 있으면 먼저.
  const isHead = l => l.text.length <= 60 && !/[.。]$/.test(l.text) && !CAPTION.test(l.text) && (l.size >= body * 1.08 || (l.bold && l.size >= body));
  const headSizes = [...new Set(pages.flatMap(p => p.lines.filter(isHead).map(l => l.size)))].sort((a, b) => b - a);
  const levelOf = l => numberedLevel(l.text) || (headSizes.indexOf(l.size) + 1) || 4;

  // 6 쪽마다 흐름(줄·표·그림)을 위 → 아래로. 두 단 조판이면 왼단 → 오른단.
  const blocks = []; const figures = []; let figN = 0;
  let para = null, prevLine = null, pitch = body * 1.75;
  const flush = () => { if (para && cleanText(para.text)) blocks.push(para); para = null; prevLine = null; };
  const whole = [];
  for (const p of pages) {
    const pageNotes = notes.get(p.n) || {};
    const used = new Set();
    // 쪽 그림 쪽: 그림 자리를 따로 자르지 않고 쪽 전체 한 장(맨 위) + 읽힌 글(깨진 줄은 뺀다)·표.
    const why = pageImageWhy(p);
    if (why) {
      whole.push({page:p.n, why});
      p.lines = p.lines.filter(l => badShare(l.text) < 0.3);
      p.figures = [];
    }
    // 그림 설명 줄: 그림 바로 아래(없으면 바로 위) 40pt 안의 '그림 n.' 꼴 줄.
    const figs = p.figures.map(box => {
      const cap = p.lines.filter(l => !used.has(l) && CAPTION.test(l.text) && /^\s*[<[(]?\s*(그림|사진|도표|Figure|Fig)/i.test(l.text) && l.x1 >= box[0] - 20 && l.x0 <= box[2] + 20)
        .map(l => ({l, d:l.y < box[1] ? box[1] - (l.y + l.size) : l.y > box[3] ? l.y - box[3] + 1000 : 9999}))
        .filter(o => o.d >= -2 && o.d < 40 || (o.d >= 1000 && o.d < 1040)).sort((a, b) => a.d - b.d)[0];
      if (cap) used.add(cap.l);
      return {box, alt:cap ? cap.l.text : ''};
    });
    // 그림에 딸린 작은 글(축 이름·막대 숫자): 본문보다 작고 그림 가장자리 12pt 안이면 그림 자리에 넣는다(본문 문단으로 새지 않게).
    for (let k = 0; k < 3; k++) for (const l of p.lines) {
      if (used.has(l) || l.size >= body * 0.95 || CAPTION.test(l.text)) continue;
      const lb = [l.x0, l.y - l.size * 0.25, l.x1, l.y + l.size];
      p.figures.forEach((b, i) => { if (near(b, lb, 12)) { p.figures[i] = union(b, lb); figs[i].box = p.figures[i]; } });
    }
    const inFig = l => p.figures.some(b => inside(b, (l.x0 + l.x1) / 2, l.y + l.size * 0.3, 2));
    const inTab = l => p.tables.some(t => inside(t.box, (l.x0 + l.x1) / 2, l.y + l.size * 0.3, 1));
    const flow = [];
    if (why) flow.push({kind:'page', y:Infinity, x:-Infinity});
    for (const l of p.lines) if (!used.has(l) && !inFig(l) && !inTab(l)) flow.push({kind:'line', y:l.y + l.size, x:l.x0, l});
    for (const t of p.tables) flow.push({kind:'table', y:t.box[3], x:t.box[0], t});
    for (const f of figs) flow.push({kind:'fig', y:f.box[3], x:f.box[0], f});
    const mid = (p.view[0] + p.view[2]) / 2;
    const ls = flow.filter(e => e.kind === 'line');
    const twoCol = ls.length >= 10 && ls.filter(e => e.l.x0 < mid - 10 && e.l.x1 > mid + 10).length < ls.length * 0.1 && ls.filter(e => e.l.x0 >= mid - 5).length >= 5 && ls.filter(e => e.l.x1 <= mid + 5).length >= 5;
    flow.sort((a, b) => twoCol ? ((a.x >= mid - 5) - (b.x >= mid - 5)) || b.y - a.y : b.y - a.y || a.x - b.x);
    const left = Math.min(...ls.filter(e => Math.abs(e.l.size - body) < 0.6).map(e => e.l.x0), Infinity);
    const right = Math.max(...ls.filter(e => Math.abs(e.l.size - body) < 0.6).map(e => e.l.x1), -Infinity);
    for (const e of flow) {
      if (e.kind === 'table') {
        flush();
        blocks.push({t:'table', page:p.n, rows:e.t.rows.map(r => r.map(c => ({text:cellText(p.lines, c.box), colspan:c.colspan, rowspan:c.rowspan, head:false})))});
        markHeadRow(blocks[blocks.length - 1], e.t);
        continue;
      }
      if (e.kind === 'page') {
        flush();
        if (figN >= PDF_FIGURE_MAX) continue;
        const ref = `p${p.n}pg${++figN}`;
        figures.push({ref, page:p.n, box:p.view.slice(), whole:true});
        blocks.push({t:'img', ref, page:p.n, alt:`${p.n}쪽 전체`});
        continue;
      }
      if (e.kind === 'fig') {
        flush();
        if (figN >= PDF_FIGURE_MAX) continue;
        const ref = `p${p.n}f${++figN}`;
        figures.push({ref, page:p.n, box:e.f.box});
        blocks.push({t:'img', ref, page:p.n, alt:e.f.alt || `그림 ${figN}`});
        continue;
      }
      const l = e.l;
      if (isHead(l)) {
        flush();
        blocks.push({t:'h', level:levelOf(l), text:l.text, page:p.n});
        continue;
      }
      const fns = l.refs.filter(n => pageNotes[n]).map(n => ({n, text:pageNotes[n]}));
      // 줄 잇기(DOCIMP5): 글머리(□ ○ ■ - ① 가. 1) …)로 시작하는 줄은 늘 새 문단. 내어쓰기(글머리 뒤로 들여 쓴 둘째 줄)는 들여 썼어도 이어 붙인다.
      // 앞 줄이 쪽(단) 오른쪽 끝까지 찼으면 줄 넘김이므로 잇고, 짧게 끝났으면 문장 끝(…다. …임 …함)이거나 다음 줄이 들여 쓰였을 때 새 문단.
      const marker = LIST_MARK.test(l.text);
      const samePage = prevLine && prevLine.page === p.n;
      const gap = samePage ? prevLine.y - l.y : 0;
      const prevEnd = prevLine && (SENT_END.test(prevLine.text) || KO_END.test(prevLine.text));
      const prevFull = prevLine && prevLine.x1 >= right - 2.5 * prevLine.size;
      const indentFromPrev = prevLine && l.x0 > prevLine.x0 + 0.6 * l.size && !(para && para.marker);
      const firstIndent = isFinite(left) && l.x0 > left + 0.6 * l.size && l.x0 < left + 4 * l.size && !(para && para.marker);
      const newPara = !para || marker || Math.abs(l.size - para.size) > 0.6 || (samePage && gap > pitch * 1.3)
        || (samePage && prevFull && indentFromPrev && prevEnd)
        || (samePage && !prevFull && (prevEnd || indentFromPrev || firstIndent))
        || (!samePage && prevLine && prevEnd);
      if (newPara) { flush(); para = {t:'p', text:l.text, page:p.n, size:l.size, fns:[], marker}; }
      else para.text = joinLines(para.text, l.text, prevLine.space);
      if (samePage && gap > 0 && gap < pitch * 1.3 && !newPara) pitch = pitch * 0.8 + gap * 0.2;
      para.fns.push(...fns);
      prevLine = {y:l.y, x1:l.x1, size:l.size, text:l.text, space:l.space, page:p.n};
    }
  }
  flush();
  for (const b of blocks) if (b.t === 'p') { delete b.size; delete b.marker; if (!b.fns.length) delete b.fns; }
  return {title:title || cleanText(opts.title), pages:N, blocks, figures, scanned:whole.filter(w => w.why === 'scan').map(w => w.page), whole};
}

// 칸 글: 줄이 여러 칸에 걸쳐 묶였을 수 있어 글 조각(부분) 단위로 칸 안의 것만 모은다.
function cellText(lines, box) {
  const parts = [];
  for (const l of lines) for (const g of l.parts) if (inside(box, (g.x0 + g.x1) / 2, g.y + g.size * 0.3, 0.5)) parts.push(g);
  parts.sort((a, b) => (Math.abs(a.y - b.y) > 0.35 * a.size ? b.y - a.y : a.x0 - b.x0));
  let out = '', prev = null;
  for (const g of parts) {
    const s = cleanText(g.str);
    if (!prev) out = s;
    else if (Math.abs(prev.y - g.y) > 0.35 * g.size) out = joinLines(out, s, prev.space);
    else out += (g.x0 - prev.x1 > 0.15 * g.size || prev.space ? ' ' : '') + s;
    prev = g;
  }
  return cleanText(out);
}
// 머리 줄: 첫 줄(첫 줄 칸이 여러 줄을 덮으면 그만큼)을 머리 칸으로.
function markHeadRow(table, t) {
  if (table.rows.length < 2) return;
  const depth = Math.max(1, ...t.rows[0].map(c => c.rowspan));
  if (depth >= table.rows.length) return;
  for (let r = 0; r < depth; r++) for (const c of table.rows[r]) c.head = true;
}

// ---------- 그림 사진(브라우저만) ----------
// DOCIMP3: 쪽마다 한 번만 그린다(예전: 그림 자리마다 쪽 전체를 OffscreenCanvas에 최대 4배로 다시 그림 — 사진 많은 디자인 PDF에서 그림 수만큼
// 큰 쪽 그리기가 되풀이됐고, 실패는 삼켜져 '올리지 못한 사진' 자리만 남았다). 그린 쪽 캔버스에서 그림 자리를 잘라 JPEG(긴 변 1600px, 품질 0.85).
// 큰 배율로 못 그리면 쪽 긴 변 1600px로 한 번 더 그린다. 그래도 자르지 못한 그림이 있으면 그 쪽 전체를 그림 한 장으로(한 쪽에 여럿이어도 한 장).
export const PAGE_CANVAS_MAX = 4096, PAGE_CANVAS_AREA = 16e6;
// 쪽 그리기: 일반 캔버스(문서가 없을 때만 OffscreenCanvas). scale = 쪽 1pt당 px.
export async function drawPage(page, scale) {
  const viewport = page.getViewport({scale});
  const w = Math.max(1, Math.ceil(viewport.width)), h = Math.max(1, Math.ceil(viewport.height));
  const canvas = globalThis.document?.createElement ? Object.assign(document.createElement('canvas'), {width:w, height:h}) : new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Object.assign(new Error('no canvas context'), {name:'CanvasError'});
  try { await page.render({canvas, canvasContext:ctx, viewport, annotationMode:0, background:'#ffffff'}).promise; }
  catch (error) { canvas.width = canvas.height = 0; throw error; }
  return {canvas, viewport};
}
// 잘라 JPEG로. box = 쪽 좌표 상자(쪽 전체면 page.view). 돌린 쪽(/Rotate)도 네 모서리로 캔버스 자리를 찾는다.
export async function cropImage({canvas, viewport}, box, maxSide = 1600) {
  const pad = 2, pts = [[box[0] - pad, box[1] - pad], [box[2] + pad, box[1] - pad], [box[0] - pad, box[3] + pad], [box[2] + pad, box[3] + pad]].map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const sx = Math.max(0, Math.floor(Math.min(...pts.map(q => q[0])))), sy = Math.max(0, Math.floor(Math.min(...pts.map(q => q[1]))));
  const ex = Math.min(canvas.width, Math.ceil(Math.max(...pts.map(q => q[0])))), ey = Math.min(canvas.height, Math.ceil(Math.max(...pts.map(q => q[1]))));
  const sw = ex - sx, sh = ey - sy;
  if (sw < 2 || sh < 2) throw Object.assign(new Error('figure outside page'), {name:'OutsidePage'});
  const k = Math.min(1, maxSide / Math.max(sw, sh)), dw = Math.max(1, Math.round(sw * k)), dh = Math.max(1, Math.round(sh * k));
  const out = globalThis.document?.createElement ? Object.assign(document.createElement('canvas'), {width:dw, height:dh}) : new OffscreenCanvas(dw, dh);
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, dw, dh);
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, dw, dh);
  const blob = out.convertToBlob ? await out.convertToBlob({type:'image/jpeg', quality:0.85}) : await new Promise(res => out.toBlob(res, 'image/jpeg', 0.85));
  out.width = out.height = 0;
  if (!blob || !blob.size) throw Object.assign(new Error('empty image'), {name:'EncodeError'});
  return blob;
}
// 그릴 배율: 가장 작은 그림이 긴 변 maxSide px가 되게(4배까지), 쪽 캔버스는 긴 변 4096px·넓이 1,600만 px 안.
export function pageScale(view, figs, maxSide = 1600) {
  const pw = view[2] - view[0], ph = view[3] - view[1];
  const want = Math.max(...figs.map(f => Math.min(4, maxSide / Math.max(1, f.box[2] - f.box[0] + 4, f.box[3] - f.box[1] + 4))));
  return Math.max(0.1, Math.min(want, PAGE_CANVAS_MAX / Math.max(pw, ph), Math.sqrt(PAGE_CANVAS_AREA / (pw * ph))));
}
// 한 쪽의 그림들 → {images: ref→Blob, page: 대신 넣은 쪽 그림 {ref, blob, replaces:[ref…]} | null, lost: 못 넣은 ref들, errors: [오류 이름]}.
// draw·crop은 시험이 바꿔 끼운다(Node에는 캔버스가 없다). 오류는 이름만 모은다(내용·글 없음).
export async function pageImages(page, figs, {draw = drawPage, crop = cropImage, maxSide = 1600} = {}) {
  const view = page.view || [0, 0, 595, 842];
  const images = new Map(), errors = [];
  const name = e => String(e?.name || 'Error').replace(/[^A-Za-z]/g, '').slice(0, 40) || 'Error';
  let drawn = null;
  const big = pageScale(view, figs, maxSide), small = Math.min(big, maxSide / Math.max(view[2] - view[0], view[3] - view[1]));
  for (const scale of big > small * 1.05 ? [big, small] : [big]) {
    try { drawn = await draw(page, scale); break; } catch (e) { errors.push(name(e)); }
  }
  if (!drawn) return {images, page:null, lost:figs.map(f => f.ref), errors};
  const failed = [];
  for (const f of figs) {
    try { images.set(f.ref, await crop(drawn, f.box, maxSide)); } catch (e) { errors.push(name(e)); failed.push(f.ref); }
  }
  let whole = null, lost = [];
  if (failed.length) {
    const already = figs.find(f => f.whole && images.has(f.ref));
    if (already) lost = failed; // 쪽 그림이 이미 있으면 그것으로 충분(못 자른 그림 자리는 뺀다)
    else {
      try { whole = {ref:`${failed[0]}w`, blob:await crop(drawn, view, maxSide), replaces:failed}; }
      catch (e) { errors.push(name(e)); lost = failed; }
    }
  }
  try { drawn.canvas.width = drawn.canvas.height = 0; } catch { /* 캔버스 비우기 실패는 결과를 바꾸지 않는다 */ }
  return {images, page:whole, lost, errors};
}
