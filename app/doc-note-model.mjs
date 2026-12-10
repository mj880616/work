// NOTE-파일로노트(요청 #4019, 설계 docs/design/doc-to-note.md): 파일에서 읽은 차례(중간 모양) → 노트 나무(맨 위 노트 + 장 하위 노트).
// 화면·서버를 모른다. PDF(pdf-note-read.mjs)·HWPX(hwpx-note-read.mjs)가 같은 중간 모양을 내고, 이 파일 하나가 노트 블록(ed1)으로 바꾸고 나눈다.
//
// 중간 모양(blocks, 원문 차례 그대로):
//   {t:'h', level:1|2|3|4…, text, page}          제목(1 = 장)
//   {t:'p', text, page, fns:[{n, text}]}          문단(fns = 이 문단에 걸린 각주, 문단 바로 아래 작은 인용으로 옮김)
//   {t:'table', rows:[[{text, colspan, rowspan, head}]], page}
//   {t:'img', ref, alt, page}                     그림(ref = 읽는 쪽이 사진 바이트를 찾는 열쇠, alt = '그림 n. …' 설명 줄)
// 글은 글자 노드로만 넣고, 마지막에 cleanDoc(허용 목록)을 지난 것만 돌려준다.
import {cleanDoc, LIMITS, DOC_VERSION, DEFAULT_BODY} from './ed-schema.mjs';

// 노트 하나 글자 상한(사용자 결정 2026-12-10: DB 검사 raw_text ≤ 100000과 같다). 사진 설명·표 칸 글자를 포함해 센다.
export const NOTE_TEXT_MAX = 100000;
// 한 번에 만들 노트 수 상한(설계 9절). 넘으면 시작 전에 안내한다.
export const NOTE_COUNT_MAX = 60;
// 노트 나무 화면 3단(app/note-subnote-model.mjs SUBNOTE_DEPTH)과 같다: 맨 위(1) → 장(2) → 절(3).
export const TREE_DEPTH = 3;
// 노트 한 개 블록 수: ed1 노드 상한보다 넉넉히 아래.
const NODE_BUDGET = Math.floor(LIMITS.nodes * 0.8);

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f￾￿]/g;
// 기호 글자 맞추기(DOCIMP5): 글꼴 기호 대응이 그림 글자(◻◼◽◾ — 폰에서 그림 글자로 보임)나 기호 글꼴(Wingdings·Symbol)의
// 사용자 정의 영역 번호로 나온 글머리를 원문 기호로 바꾼다. 그림 글자 모양 선택자(U+FE0F)는 뺀다. 표에 없는 사용자 정의 영역 글자는 그대로 둔다
// (깨진 글꼴 판정 pageImageWhy가 본다).
const SYMBOL = {'\u25FB':'□', '\u25FC':'■', '\u25FD':'▫', '\u25FE':'▪', '\u2B1C':'□', '\u2B1B':'■',
  '\uF06C':'●', '\uF06E':'■', '\uF06F':'□', '\uF071':'❑', '\uF075':'◆', '\uF076':'❖', '\uF0A1':'○', '\uF0A7':'▪', '\uF0B7':'•', '\uF0D8':'➢', '\uF0FC':'✓'};
const SYMBOL_RE = new RegExp('[' + Object.keys(SYMBOL).join('') + ']|\uFE0F', 'gu');
export const fixSymbols = s => String(s).replace(SYMBOL_RE, c => SYMBOL[c] || '');
export function cleanText(s) { return fixSymbols(String(s == null ? '' : s).replace(CTRL, '')).replace(/[ \t ]+/g, ' ').trim(); }

// ---------- 블록 하나 → ed1 노드 ----------
const textNode = s => s ? [{type:'text', text:s}] : [];
const para = (s, style) => ({type:'paragraph', attrs:{style:style || DEFAULT_BODY}, content:textNode(s)});
let waitSeq = 0;
// 그림 자리 표(올리는 중): ed-schema WAIT_ID 모양(6~40자). 흐름이 사진을 올린 뒤 src = drive:<id>로 채운다.
export function imageWaitId(ref) { return ('docimg-' + String(ref == null ? ++waitSeq : ref).replace(/[^A-Za-z0-9_-]/g, '')).slice(0, 40); }

// 각주 표시: 본문 끝 '[n]', 아래 '[각주 n] 글'(설계 4절 — 노트에 각주 블록이 없다).
function paraNodes(b) {
  const fns = Array.isArray(b.fns) ? b.fns.filter(f => f && cleanText(f.text)) : [];
  const text = cleanText(b.text) + fns.map(f => `[${f.n}]`).join('');
  const out = [para(text)];
  for (const f of fns) out.push({type:'blockquote', content:[para(`[각주 ${f.n}] ${cleanText(f.text)}`)]});
  return out;
}

function tableNodes(b) {
  const rows = (b.rows || []).filter(r => Array.isArray(r) && r.length);
  if (!rows.length) return [];
  const cols = Math.max(...rows.map(r => r.reduce((s, c) => s + (Number(c.colspan) > 1 ? Number(c.colspan) : 1), 0)));
  // 노트 표 열 상한(20)을 넘으면 줄마다 칸 글자를 ' | '로 이은 문단(설계 4절: 틀린 표보다 원문 순서).
  if (cols > LIMITS.tableCols) return rows.map(r => para(r.map(c => cleanText(c.text)).join(' | ')));
  return [{type:'table', content:rows.map(r => ({type:'table_row', content:r.map(c => {
    const attrs = {colspan:Math.max(1, Number(c.colspan) || 1), rowspan:Math.max(1, Number(c.rowspan) || 1)};
    const lines = String(c.text == null ? '' : c.text).split('\n').map(cleanText).filter(Boolean);
    return {type:c.head ? 'table_header' : 'table_cell', attrs, content:lines.length ? lines.map(s => para(s)) : [para('')]};
  })}))}];
}

export function blockNodes(b, levelShift = 0) {
  if (!b) return [];
  if (b.t === 'h') {
    const text = cleanText(b.text); if (!text) return [];
    const level = (Number(b.level) || 1) - levelShift;
    // 4단 이하 제목은 굵은 문단(설계 4절).
    if (level > 3) return [{type:'paragraph', attrs:{style:DEFAULT_BODY}, content:[{type:'text', text, marks:[{type:'strong'}]}]}];
    return [{type:'heading', attrs:{level:Math.max(1, level)}, content:textNode(text)}];
  }
  if (b.t === 'p') return cleanText(b.text) ? paraNodes(b) : [];
  if (b.t === 'table') return tableNodes(b);
  if (b.t === 'img') return [{type:'image', attrs:{src:null, alt:cleanText(b.alt).slice(0, LIMITS.alt), wait:imageWaitId(b.ref)}}];
  return [];
}

// 글자 수(나누기 기준): 문단 글 + 각주 + 표 칸 글자 + 그림 설명.
export function blockTextLength(b) {
  if (!b) return 0;
  if (b.t === 'p') return cleanText(b.text).length + (b.fns || []).reduce((s, f) => s + cleanText(f && f.text).length + 8, 0);
  if (b.t === 'h') return cleanText(b.text).length;
  if (b.t === 'table') return (b.rows || []).reduce((s, r) => s + r.reduce((t, c) => t + cleanText(c.text).length, 0), 0);
  if (b.t === 'img') return cleanText(b.alt).length;
  return 0;
}
function blockNodeCount(b) {
  if (!b) return 0;
  if (b.t === 'table') return 1 + (b.rows || []).reduce((s, r) => s + 1 + r.length * 3, 0);
  if (b.t === 'p') return 2 + (b.fns || []).length * 3;
  return 2;
}
const lenOf = list => list.reduce((s, b) => s + blockTextLength(b), 0);
const pageRange = list => {
  const ps = list.map(b => b.page).filter(n => Number.isFinite(n));
  return ps.length ? [Math.min(...ps), Math.max(...ps)] : null;
};

// 문단 경계에서 자른다(표 가운데서 자르지 않음 — 블록 하나는 쪼개지 않는다). 블록 하나가 상한을 넘으면 그 블록만 따로 한 묶음.
export function chunkBlocks(list, max = NOTE_TEXT_MAX) {
  const out = []; let cur = [], len = 0, nodes = 0;
  for (const b of list) {
    const l = blockTextLength(b), n = blockNodeCount(b);
    if (cur.length && (len + l > max || nodes + n > NODE_BUDGET)) { out.push(cur); cur = []; len = 0; nodes = 0; }
    cur.push(b); len += l; nodes += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

// 제목 단계 level에서 나눈다: 첫 제목 앞 글(lead) + 제목마다 묶음.
function sectionsAt(list, level) {
  const lead = [], secs = [];
  for (const b of list) {
    if (b.t === 'h' && b.level === level) secs.push({title:cleanText(b.text), head:b, body:[]});
    else if (secs.length) secs[secs.length - 1].body.push(b);
    else lead.push(b);
  }
  return {lead, secs};
}

// 노트 하나(나무의 한 칸). blocks는 아직 중간 모양, 마지막에 docOf로 ed1을 만든다.
function noteOf(title, blocks, depth, extra) {
  return Object.assign({title:[...cleanText(String(title ?? '').replace(/[\r\n]+/g, ' '))].slice(0, 200).join('') || '제목 없음', depth, blocks, pages:pageRange(blocks), children:[]}, extra || {});
}

// 상한을 넘는 묶음을 '(계속 n)' 형제로 잇는다(설계 7절 4).
function withContinuations(title, blocks, depth, max, extra) {
  const parts = blocks.length ? chunkBlocks(blocks, max) : [[]];
  return parts.map((part, i) => noteOf(i ? `${title} (계속 ${i + 1})` : title, part, depth, extra));
}

// 장 하나(2단) → 장 노트 하나, 넘으면 절(level 2 제목)마다 3단 노트로 한 번 더 나눈다.
function chapterNotes(title, body, depth, max, lead) {
  if (lenOf(body) <= max && body.reduce((s, b) => s + blockNodeCount(b), 0) <= NODE_BUDGET) return [noteOf(title, body, depth, {levelShift:0})];
  const {lead: before, secs} = sectionsAt(body, 2);
  if (!secs.length || depth >= TREE_DEPTH) return withContinuations(title, body, depth, max, {levelShift:0});
  const notes = withContinuations(title, before, depth, max, {levelShift:0});
  const parent = notes[0];
  for (const s of secs) parent.children.push(...withContinuations(s.title, s.body, depth + 1, max, {levelShift:1}));
  return notes;
}

// 중간 모양 → 노트 나무. 돌려주는 것: {title, blocks(맨 위 노트), children:[장 노트…], count}
// 규칙(설계 7절, 상한은 사용자 결정 100,000자):
//   1 전체가 상한 이하이고 장(1단 제목)이 둘 이하면 나누지 않고 노트 하나.
//   2 장이 있으면 장마다 하위 노트, 첫 장 앞 글은 맨 위 노트.
//   3 장 노트가 상한을 넘으면 절마다 3단 노트, 그래도 넘으면 같은 단에 '(계속 n)'.
//   4 제목이 하나도 없고 상한을 넘으면 상한마다 '1부 (a~b쪽)'.
export function buildNoteTree(ir, opts = {}) {
  const max = Math.max(1000, Number(opts.max) || NOTE_TEXT_MAX);
  const blocks = dedupeChapters((ir && Array.isArray(ir.blocks) ? ir.blocks : []).filter(Boolean));
  const title = cleanText(ir && ir.title) || cleanText(opts.fileName).replace(/\.[A-Za-z0-9]{1,5}$/, '') || '제목 없음';
  const chapters = blocks.filter(b => b.t === 'h' && b.level === 1).length;
  const total = lenOf(blocks);
  let root;
  if (total <= max && chapters <= 2 && blocks.reduce((s, b) => s + blockNodeCount(b), 0) <= NODE_BUDGET) {
    root = noteOf(title, blocks, 1, {levelShift:0, single:true});
  } else if (chapters) {
    const {lead, secs} = sectionsAt(blocks, 1);
    const tops = withContinuations(title, lead, 1, max, {levelShift:0});
    root = tops[0];
    // 맨 위 노트 앞 글이 상한을 넘으면(드묾) 넘친 부분은 첫 하위 노트들로.
    for (const extra of tops.slice(1)) { extra.depth = 2; root.children.push(extra); }
    for (const s of secs) root.children.push(...chapterNotes(s.title, s.body, 2, max));
  } else if (total > max) {
    root = noteOf(title, [], 1, {levelShift:0});
    chunkBlocks(blocks, max).forEach((part, i) => {
      const pr = pageRange(part);
      root.children.push(noteOf(`${i + 1}부${pr ? ` (${pr[0]}~${pr[1]}쪽)` : ''}`, part, 2, {levelShift:0}));
    });
  } else {
    root = noteOf(title, blocks, 1, {levelShift:0, single:true});
  }
  root.count = countNotes(root);
  return root;
}

// 같은 장이 두 번 생기지 않게(DOCIMP5, 목차를 못 알아본 문서의 남은 안전장치):
//   본문이 거의 없는(글 20자 미만, 표·그림 없음) 장 제목이 뒤에 같은 제목(빈칸 무시)으로 다시 나오면 앞의 것(과 그 짧은 본문)을 버린다.
//   같은 제목 장이 바로 이어 나오면 뒤 제목만 지우고 본문을 앞 장에 잇는다.
export function dedupeChapters(blocks) {
  const key = b => cleanText(b.text).replace(/\s+/g, '');
  const heads = blocks.map((b, i) => (b.t === 'h' && b.level === 1 ? i : -1)).filter(i => i >= 0);
  const drop = new Set();
  heads.forEach((i, k) => {
    const end = k + 1 < heads.length ? heads[k + 1] : blocks.length, body = blocks.slice(i + 1, end);
    const trivial = lenOf(body) < 20 && !body.some(b => b.t === 'table' || b.t === 'img');
    if (trivial && heads.slice(k + 1).some(j => key(blocks[j]) === key(blocks[i]))) for (let x = i; x < end; x++) drop.add(x);
    else if (k > 0 && !drop.has(heads[k - 1]) && key(blocks[heads[k - 1]]) === key(blocks[i])) drop.add(i);
  });
  return drop.size ? blocks.filter((_, i) => !drop.has(i)) : blocks;
}

export function countNotes(note) { return 1 + (note.children || []).reduce((s, c) => s + countNotes(c), 0); }
// 나무를 만들 차례(부모 먼저)로 편다.
export function flattenTree(note, parent = null, out = []) {
  out.push({note, parent});
  for (const c of note.children || []) flattenTree(c, note, out);
  return out;
}

// 노트 하나의 본문(ed1). 장 노트 안의 제목은 장 단계만큼 올린다: 장 노트 안 절(2) → 제목 2, 항(3) → 제목 3(설계 4절).
// 3단 노트(절 노트)는 levelShift 1: 항(3) → 제목 2.
export function docOf(note) {
  const content = [];
  for (const b of note.blocks || []) content.push(...blockNodes(b, note.levelShift || 0));
  return cleanDoc({v:DOC_VERSION, doc:{type:'doc', content:content.length ? content : [para('')]}});
}

// 본문 글(검색·AI 읽기용 raw_text): 블록 글을 줄로 잇는다.
export function plainOf(note) {
  const lines = [];
  for (const b of note.blocks || []) {
    if (b.t === 'h') lines.push(cleanText(b.text));
    else if (b.t === 'p') { lines.push(cleanText(b.text) + (b.fns || []).map(f => `[${f.n}]`).join('')); for (const f of b.fns || []) lines.push(`[각주 ${f.n}] ${cleanText(f.text)}`); }
    else if (b.t === 'table') for (const r of b.rows || []) lines.push(r.map(c => cleanText(c.text)).join('\t'));
    else if (b.t === 'img') lines.push(cleanText(b.alt));
  }
  return lines.filter(Boolean).join('\n').slice(0, NOTE_TEXT_MAX);
}

// ---------- 읽는 쪽이 함께 쓰는 판정 ----------
// 머리말·꼬리말·쪽 번호: 여러 쪽에 같은 자리(위·아래 띠)에서 숫자만 다른 같은 줄이 되풀이되면 버린다.
export const PAGE_NUMBER = /^(?:[-–—·\s]*\d{1,4}[-–—·\s]*|\d{1,4}\s*\/\s*\d{1,4}|[ivxlcdm]{1,6})$/i;
export const lineKey = s => cleanText(s).replace(/\d+/g, '#');

// 제목 번호 모양 → 단계 힌트(없으면 0). '제1장'·'Ⅰ.'·'1.' → 1, '1.1'·'가.'(…) 는 아래에서 크기로 정한다.
export function numberedLevel(text) {
  const s = cleanText(text);
  if (/^제\s*\d+\s*[장편부]/.test(s) || /^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\s*[.]/.test(s)) return 1;
  if (/^\d+\.\d+\.\d+/.test(s)) return 3;
  if (/^\d+\.\d+/.test(s) || /^제\s*\d+\s*절/.test(s)) return 2;
  if (/^[가-하]\s*[.)]/.test(s) || /^\(\d+\)/.test(s)) return 3;
  return 0;
}

// 글머리(DOCIMP5): 이 기호·번호로 시작하는 줄은 새 항목(새 문단). '-'·'·'는 뒤에 빈칸이 있을 때만(음수·가운뎃점 낱말과 구분).
export const LIST_MARK = /^\s*(?:[■□▪▫◆◇◈◊○●◎◦•∙❍❑➢▶▷►☞✓✔※★☆]|[-–—·](?=\s)|[①-⑳㉠-㉭㉮-㉻]|[가-하]\s*[.)](?=\s)|\(\s*(?:\d{1,2}|[가-하])\s*\)|\d{1,2}\)(?=\s))/u;
// 한국 공문서 개조식 문장 끝(…임 …함 …음 …됨): 마침표 없이 끝나는 줄도 문단 끝으로 본다.
export const KO_END = /[임함음됨옴짐봄줌]\s*[.)]?$/u;
// 목차(DOCIMP5): '목차'·'차례' 제목 줄, 차례 줄(점선·빈칸 뒤 쪽 번호로 끝남).
export const isTocTitle = s => /^(?:목\s*차|차\s*례|contents|table\s+of\s+contents)$/i.test(cleanText(s));
export const TOC_LINE = /(?:[.·…‥ㆍ・∙_\-]\s*){3,}\s*\d{1,4}$/u;

// 줄 잇기: 앞 줄 끝 글자가 띄어쓰기면 한 칸, 아니면 붙인다(PDF 글층 — 사용자 확인 사실). 짐작으로 띄어쓰기를 더하지 않는다.
export function joinLines(prev, next, prevEndsWithSpace) {
  if (!prev) return next;
  if (!next) return prev;
  if (prevEndsWithSpace) return prev.replace(/\s+$/, '') + ' ' + next.replace(/^\s+/, '');
  return prev + next;
}
