// V91-BR2 표 칸 서식(이슈 3763, 사용자 2026-12-08 10:44 "묶음 사이 빈 줄·묶음 제목 굵게가 안 됨 → 서식을 자유롭게"):
// 주간 보고 표 칸(2. 1) 사업요약표 진행 칸 등)의 글을 지금 저장 칸(글자) 그대로 두고, 그 안에 서식 표기를 함께 적는 규칙 한 곳.
// DB 칸을 새로 만들지 않는다 — 칸 글자 = 줄 목록(\n), 빈 줄은 빈 줄 그대로, 굵게 = **글**(사업 보고 글자와 같은 굵게 표기).
// 화면 표·칸 고치기(노트와 같은 편집기 createDocEditor 작은 모양)·한글 파일이 모두 이 규칙으로 읽고 쓴다.
//   CELL_TOOLS            — 칸 편집기에 보이는 단추(글자로 남는 것만: 굵게·기호·되돌리기). 그 밖의 서식은 칸 글자에 남지 않아 단추를 두지 않는다.
//   lineRuns(line)        — 한 줄 → [{text, bold}] (짝이 맞는 ** 만 굵게, 짝이 없는 ** 는 글자 그대로).
//   plainLine(line)       — 표기 없는 글(찾기·비교·AI 등 글자만 읽는 곳).
//   cellLines(text)       — 칸 글 → 줄 목록: 줄 끝 공백만 정리, 맨 앞·맨 뒤 빈 줄은 빼고 사이 빈 줄은 그대로.
//   cellDoc(text)         — 칸 글 → 편집기 서식 문서(ed1): 줄마다 문단, 빈 줄 = 빈 문단, **글** = 굵게.
//   cellLetters(value)    — 편집기 서식 문서 → 칸 글(위 규칙). 목록·인용·표 안 글은 줄로, 줄바꿈(Shift+Enter)도 줄로.
//   cellLineHtml(line)    — 한 줄 HTML(굵게 = <strong>, 빈 줄 = 빈 칸 한 줄 높이). 글은 모두 이스케이프.
//   markdownLines(text)   — 사업 보고 글자(마크다운 사본, meeting-doc.mjs lettersOf)를 읽어 칸 글 줄로(PR #3768 검증 남은 문제 2: 읽는 곳에 기호가
//                           보이던 것 — &nbsp; 줄 = 빈 줄, \[ 같은 이스케이프 = 글자, 표 줄 = 칸마다 한 줄, # 제목 = **굵게**, **굵게** 는 그대로).
// 화면·네트워크 없음(Node 시험이 그대로 읽는다). 글은 업무 글이므로 로그에 쓰지 않는다.
import {cleanDoc, DEFAULT_BODY, DOC_VERSION} from './ed-schema.mjs';

export const CELL_TOOLS = Object.freeze(['strong', 'symDot', 'symNote', 'symArrow', 'symCircled', 'symBracket', 'undo', 'redo']);

const BOLD = /\*\*(?!\s)(.+?)(?<!\s)\*\*/gu;

export function lineRuns(line) {
  const text = String(line ?? ''), out = [];
  let at = 0;
  for (const m of text.matchAll(BOLD)) {
    if (m.index > at) out.push({text: text.slice(at, m.index), bold: false});
    out.push({text: m[1], bold: true});
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({text: text.slice(at), bold: false});
  return out;
}

export const plainLine = line => lineRuns(line).map(r => r.text).join('');
export const hasCellMarks = text => lineRuns(String(text ?? '').replace(/\n/g, ' ')).some(r => r.bold);

export function cellLines(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\s+$/u, ''));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.map(l => (l.trim() ? l : ''));
}

const para = line => {
  const content = lineRuns(line).filter(r => r.text).map(r => (r.bold ? {type: 'text', text: r.text, marks: [{type: 'strong'}]} : {type: 'text', text: r.text}));
  return content.length ? {type: 'paragraph', attrs: {style: DEFAULT_BODY}, content} : {type: 'paragraph', attrs: {style: DEFAULT_BODY}};
};
export function cellDoc(text) {
  const lines = cellLines(text);
  return cleanDoc({v: DOC_VERSION, doc: {type: 'doc', content: (lines.length ? lines : ['']).map(para)}});
}

// 한 문단(또는 제목·코드) 안 글 → 줄들(줄바꿈 노드에서 나눔). 굵게 아닌 표시(기울임·색 등)는 칸 글자에 남지 않는다.
function inlineLines(content) {
  const lines = [[]];
  for (const node of content || []) {
    if (node?.type === 'hard_break') { lines.push([]); continue; }
    if (node?.type !== 'text' || !node.text) continue;
    const bold = (node.marks || []).some(m => m?.type === 'strong');
    const segs = lines[lines.length - 1], last = segs[segs.length - 1];
    if (last && last.bold === bold) last.text += node.text; else segs.push({text: node.text, bold});
  }
  return lines.map(segs => segs.map(({text, bold}) => {
    if (!bold || !text.trim()) return text;
    const lead = text.match(/^\s*/u)[0], tail = text.match(/\s*$/u)[0];
    return `${lead}**${text.trim()}**${tail}`;
  }).join(''));
}
function blockLines(node) {
  if (!node || typeof node !== 'object') return [];
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'code_block') return inlineLines(node.content);
  if (node.type === 'horizontal_rule' || node.type === 'vertical_rule' || node.type === 'image' || node.type === 'photo_row') return [];
  return (node.content || []).flatMap(blockLines);
}
export function cellLetters(value) {
  const clean = cleanDoc(value);
  if (!clean) return '';
  return cellLines(blockLines(clean.doc).join('\n')).join('\n');
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const cellRunsHtml = line => lineRuns(line).map(r => (r.bold ? `<strong>${esc(r.text)}</strong>` : esc(r.text))).join('');
// 표의 한 줄(p). 빈 줄은 글 한 줄 높이의 빈 칸(읽는 프로그램에는 숨김).
export function cellLineHtml(line, cls = 'biz-hand-line') {
  if (!String(line ?? '').trim()) return `<p class="${cls} cell-gap" aria-hidden="true"></p>`;
  return `<p class="${cls}">${cellRunsHtml(line)}</p>`;
}

// 사업 보고 글자(마크다운 사본) → 칸 글 줄. 마크다운 표시가 없는 글(손으로 쓴 줄)은 줄 그대로(빈 줄 정리만).
const MD_HINT = /&(?:nbsp|amp|lt|gt|quot|#\d{1,6}|#x[0-9a-f]{1,6});|\\[\\`*_{}[\]()#+\-.!|>~<]|^\s*\|.*\|\s*$|^\s{0,3}#{1,6}\s/imu;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/u;
const ENTITY = {nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
const unmark = t => t
  .replace(/&(nbsp|amp|lt|gt|quot|apos);|&#(\d{1,6});|&#x([0-9a-f]{1,6});/giu, (m, name, dec, hex) => (name ? ENTITY[name.toLowerCase()] : String.fromCodePoint(Number.parseInt(dec ?? hex, dec ? 10 : 16))))
  .replace(/\\([\\`*_{}[\]()#+\-.!|>~<])/gu, '$1');
const tableCells = inner => { const out = []; let cur = ''; for (let i = 0; i < inner.length; i++) { const c = inner[i]; if (c === '\\' && inner[i + 1] === '|') { cur += '\\|'; i++; } else if (c === '|') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
export function markdownLines(text) {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n');
  if (!MD_HINT.test(raw)) return cellLines(raw);
  const out = [];
  // 마크다운에서 빈 줄은 문단 사이 구분일 뿐이라 빼고, 빈 문단(&nbsp; 한 줄 — docToMarkdown)만 빈 줄로 둔다.
  for (const line of raw.split('\n')) {
    if (!line.trim() || (TABLE_RULE.test(line) && line.includes('-'))) continue;
    const row = /^\s*\|(.*)\|\s*$/u.exec(line);
    for (const part of row ? tableCells(row[1]) : [line]) {
      const head = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/u.exec(part);
      const t = unmark(head ? `**${head[1].replace(/\*\*/g, '')}**` : part).replace(/\u00a0/g, ' ');
      out.push(t.trim() ? (row ? t.trim() : t.replace(/\s+$/u, '')) : '');
    }
  }
  return cellLines(out.join('\n'));
}
