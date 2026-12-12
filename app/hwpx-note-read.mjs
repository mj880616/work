// NOTE-파일로노트(요청 #4019, 설계 docs/design/doc-to-note.md 3-2 H1): HWPX 파일 바이트 → 중간 모양(doc-note-model.mjs 머리 설명).
// zip(Contents/section*.xml, Contents/header.xml, BinData/*)을 풀어 문단·제목(개요 스타일)·표(병합 칸)·그림·각주를 원문 차례 그대로 꺼낸다.
// 글자만 꺼낸다(HTML로 넣지 않음). 머리말·꼬리말·쪽 번호·숨은 개체는 읽지 않는다. 브라우저와 Node(시험) 모두에서 돈다.
import {cleanText, numberedLevel, isTocTitle, TOC_LINE} from './doc-note-model.mjs';

// 압축 폭탄 막기(설계 9절): 항목 2000개, 풀린 크기 200MB, XML 한 파일 30MB.
export const ZIP_ENTRY_MAX = 2000;
export const ZIP_UNPACKED_MAX = 200 * 1024 * 1024;
export const XML_MAX = 30 * 1024 * 1024;
export class DocReadError extends Error { constructor(code) { super(code); this.code = code; } }

// ---------- zip ----------
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
export function zipEntries(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new DocReadError('not-zip');
  const count = u16(b, eocd + 10);
  if (count > ZIP_ENTRY_MAX) throw new DocReadError('too-many-entries');
  let p = u32(b, eocd + 16); const out = new Map(); let total = 0;
  for (let i = 0; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw new DocReadError('bad-zip');
    const method = u16(b, p + 10), csize = u32(b, p + 20), usize = u32(b, p + 24), nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32), local = u32(b, p + 42);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen));
    if (u16(b, p + 8) & 1) throw new DocReadError('encrypted');
    total += usize; if (total > ZIP_UNPACKED_MAX) throw new DocReadError('too-big');
    const ln = u16(b, local + 26), lx = u16(b, local + 28), start = local + 30 + ln + lx;
    out.set(name, {name, method, csize, usize, data:b.subarray(start, start + csize)});
    p += 46 + nlen + xlen + clen;
  }
  return out;
}
export async function unzipEntry(entry) {
  if (!entry) return null;
  if (entry.method === 0) return entry.data;
  if (entry.method !== 8) throw new DocReadError('zip-method');
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([entry.data]).stream().pipeThrough(ds);
  const reader = stream.getReader(); const chunks = []; let n = 0;
  for (;;) {
    const {done, value} = await reader.read(); if (done) break;
    n += value.length; if (n > Math.max(entry.usize, 1) + 1024 || n > ZIP_UNPACKED_MAX) { reader.cancel(); throw new DocReadError('too-big'); }
    chunks.push(value);
  }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// ---------- 작은 XML 나무(글자·속성만) ----------
const ENT = {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'"};
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? (() => { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })() : (ENT[e] ?? m));
export function parseXml(text) {
  if (text.length > XML_MAX) throw new DocReadError('too-big');
  const root = {name:'#root', attrs:{}, kids:[]}; const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m[1] != null) top.kids.push(m[1]);
    else if (m[2]) { if (stack.length > 1) stack.pop(); }
    else if (m[3]) {
      const attrs = {}; const ar = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let a;
      while ((a = ar.exec(m[4] || ''))) attrs[a[1].replace(/^.*:/, '')] = decode(a[3] ?? a[4] ?? '');
      const el = {name:m[3].replace(/^.*:/, ''), attrs, kids:[]};
      top.kids.push(el);
      if (!m[5]) stack.push(el);
    } else if (m[6] != null) { if (stack.length > 1) top.kids.push(decode(m[6])); }
  }
  return root;
}
const els = n => (n.kids || []).filter(k => typeof k === 'object');
const child = (n, name) => els(n).find(k => k.name === name);
function* walk(n, name) { for (const k of els(n)) { if (k.name === name) yield k; yield* walk(k, name); } }

// ---------- header.xml: 스타일 이름·문단 모양 개요 단계·글자 크기·굵기 ----------
function headerInfo(root) {
  const styles = {}, paraOutline = {}, chars = {};
  for (const s of walk(root, 'style')) styles[s.attrs.id] = s.attrs.name || s.attrs.engName || '';
  for (const p of walk(root, 'paraPr')) { const h = [...walk(p, 'heading')][0]; if (h && h.attrs.type === 'OUTLINE') paraOutline[p.attrs.id] = Number(h.attrs.level) + 1; }
  for (const c of walk(root, 'charPr')) chars[c.attrs.id] = {size:Number(c.attrs.height) / 100 || 10, bold:!!child(c, 'bold')};
  return {styles, paraOutline, chars};
}

// 건너뛰는 개체: 머리말·꼬리말·쪽 번호·숨은 설명·필드 머리 등(글이 본문에 나오지 않게).
const SKIP = new Set(['header', 'footer', 'pageNum', 'secPr', 'colPr', 'pageHiding', 'newNum', 'pageNumCtrl', 'autoNum', 'linesegarray', 'fieldBegin', 'fieldEnd', 'bookmark', 'indexmark', 'hiddenComment', 'equation', 'parameters']);

// ---------- 문서 ----------
// 돌려주는 것: {title, pages, blocks(중간 모양), images:[{ref, name, mime, bytes}]}
export async function readHwpx(bytes, opts = {}) {
  const zip = zipEntries(bytes);
  const read = async name => { const e = zip.get(name); if (!e) return null; const raw = await unzipEntry(e); if (raw.length > XML_MAX) throw new DocReadError('too-big'); return new TextDecoder().decode(raw); };
  const hpfText = await read('Contents/content.hpf');
  const hpf = hpfText ? parseXml(hpfText) : {kids:[]};
  const manifest = {}; let docTitle = '';
  for (const it of walk(hpf, 'item')) manifest[it.attrs.id] = {href:it.attrs.href, mime:it.attrs['media-type'] || ''};
  for (const t of walk(hpf, 'title')) docTitle = docTitle || cleanText(textOf(t));
  const secNames = [...zip.keys()].filter(n => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  if (!secNames.length) throw new DocReadError('no-section');
  const head = headerInfo(parseXml((await read('Contents/header.xml')) || '<x/>'));

  const raw = []; // {kind:'p'|'table'|'img', …, page, size, bold, style}
  const ctx = {page:1, images:[], imgN:0, head, manifest};
  for (const name of secNames) {
    if (raw.length) ctx.page++;
    const sec = parseXml(await read(name));
    for (const p of els(els(sec)[0] || sec)) if (p.name === 'p') paragraph(p, raw, ctx);
  }

  // 목차(DOCIMP5): '목차'·'차례' 제목 문단과 그 뒤 차례 줄(탭·점선 뒤 쪽 번호), 제목 없이 이어진 차례 줄 셋 이상은 버린다
  // (차례 줄이 장 제목으로 한 번 더 잡혀 같은 장이 두 번 생기지 않게). 차례 줄 사이 짧은 줄(줄 넘긴 차례 글)도 함께.
  const isToc = r => r && r.kind === 'p' && r.toc;
  for (let i = 0; i < raw.length; i++) {
    const titled = raw[i].kind === 'p' && isTocTitle(raw[i].text);
    if (!titled && !isToc(raw[i])) continue;
    let j = titled ? i + 1 : i;
    while (j < raw.length && (isToc(raw[j]) || (raw[j].kind === 'p' && raw[j].text.length <= 20 && isToc(raw[j + 1])))) j++;
    if (titled || raw.slice(i, j).filter(isToc).length >= 3) { raw.splice(i, j - i); i--; }
    else i = j - 1;
  }

  // 본문 글자 크기 = 글자 수로 가장 많은 크기. 제목 판정은 PDF와 같은 규칙(스타일 개요 단계가 있으면 그것이 먼저).
  const count = new Map();
  for (const r of raw) if (r.kind === 'p') count.set(r.size, (count.get(r.size) || 0) + r.text.length);
  const body = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;
  const isHead = r => r.kind === 'p' && (r.outline > 0 || (r.text.length <= 60 && !/[.。]$/.test(r.text) && !/^\s*(그림|표)\s*\d/.test(r.text) && (r.size >= body * 1.08 || (r.bold && r.size >= body))));
  const headSizes = [...new Set(raw.filter(r => isHead(r) && !r.outline).map(r => r.size))].sort((a, b) => b - a);

  // 표지: 쪽이 여럿이고 첫 쪽에 제목(개요)·표가 없고 문단이 8개 이하면 표지 — 문서 제목만 남긴다.
  let title = docTitle;
  const first = raw.filter(r => r.page === 1);
  if (ctx.page > 1 && first.length && first.length <= 8 && !first.some(r => r.kind !== 'p' || r.outline > 0)) {
    const big = first.slice().sort((a, b) => b.size - a.size)[0];
    title = title || big.text;
    raw.splice(0, first.length);
  }

  const blocks = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    if (r.kind === 'img') {
      // 그림 설명: 그림 안 캡션, 없으면 바로 다음 문단이 '그림 n.' 꼴이면 그 글(그 문단은 설명으로 옮김).
      let alt = r.caption;
      const nx = raw[i + 1];
      if (!alt && nx && nx.kind === 'p' && /^\s*[<[(]?\s*(그림|사진|도표|Figure|Fig)\s*\d/i.test(nx.text)) { alt = nx.text; i++; }
      blocks.push({t:'img', ref:r.ref, alt:alt || `그림 ${r.n}`, page:r.page});
    } else if (r.kind === 'table') {
      if (r.caption) blocks.push({t:'p', text:r.caption, page:r.page});
      blocks.push({t:'table', rows:r.rows, page:r.page});
    } else if (isHead(r)) {
      const level = r.outline || numberedLevel(r.text) || (headSizes.indexOf(r.size) + 1) || 4;
      blocks.push({t:'h', level, text:r.text, page:r.page});
    } else {
      const b = {t:'p', text:r.text, page:r.page};
      if (r.fns.length) b.fns = r.fns;
      blocks.push(b);
    }
  }
  return {title:title || cleanText(opts.title), pages:ctx.page, blocks, images:ctx.images};
}

function textOf(n) {
  let s = '';
  for (const k of n.kids || []) {
    if (typeof k === 'string') s += k;
    else if (k.name === 'tab' || k.name === 'fwSpace' || k.name === 'nbSpace' || k.name === 'hwSpace' || k.name === 'lineBreak') s += ' ';
    else if (!SKIP.has(k.name) && k.name !== 'footNote' && k.name !== 'endNote' && k.name !== 'ctrl') s += textOf(k);
  }
  return s;
}
function subListText(n) {
  return [...walk(n, 'p')].map(p => cleanText(runsText(p))).filter(Boolean).join('\n');
}
function runsText(p) {
  let s = '';
  for (const run of els(p)) if (run.name === 'run') for (const k of els(run)) if (k.name === 't') s += textOf(k);
  return s;
}

// 문단 하나: 글자·각주·안에 든 표·그림·글상자를 원문 차례로 raw에 넣는다.
function paragraph(p, raw, ctx) {
  if (p.attrs.pageBreak === '1' && raw.length) ctx.page++;
  const {head} = ctx;
  const style = head.styles[p.attrs.styleIDRef] || '';
  const sm = style.match(/^(?:개요|Outline)\s*(\d+)/i) || style.match(/^(?:제목|Heading)\s*(\d+)$/i);
  const outline = sm ? Number(sm[1]) : head.paraOutline[p.attrs.paraPrIDRef] || 0;
  let text = '', size = 0, bold = true, any = false; const fns = []; const after = [];
  for (const run of els(p)) {
    if (run.name !== 'run') continue;
    const cp = head.chars[run.attrs.charPrIDRef] || {size:10, bold:false};
    for (const k of els(run)) {
      if (k.name === 't') { const t = textOf(k); if (t.trim()) { size = Math.max(size, cp.size); bold = bold && cp.bold; any = true; } text += t; }
      else if (k.name === 'ctrl') {
        for (const c of els(k)) if (c.name === 'footNote' || c.name === 'endNote') {
          const n = Number(c.attrs.number) || fns.length + 1;
          fns.push({n, text:subListText(c)});
        }
      } else if (k.name === 'tbl') after.push(() => table(k, raw, ctx));
      else if (k.name === 'pic') after.push(() => picture(k, raw, ctx));
      else if (k.name === 'rect' || k.name === 'ellipse' || k.name === 'polygon' || k.name === 'container') {
        // 글상자 글은 문단으로(설계 5절).
        for (const dt of walk(k, 'drawText')) for (const sp of walk(dt, 'p')) after.push(() => paragraph(sp, raw, ctx));
        for (const pic of walk(k, 'pic')) after.push(() => picture(pic, raw, ctx));
      }
    }
  }
  const t = cleanText(text);
  // 차례 줄: 탭(점선 채움) 뒤 쪽 번호로 끝나거나 점선 + 쪽 번호로 끝나는 문단.
  const toc = /\d{1,4}$/.test(t) && (TOC_LINE.test(t) || [...walk(p, 'tab')].some(k => k.attrs.leader && !/^(0|NONE)$/i.test(k.attrs.leader)));
  if (t) raw.push({kind:'p', text:t, size:size || 10, bold:any && bold, outline:outline > 0 && outline <= 9 ? outline : 0, fns, page:ctx.page, toc});
  else if (fns.length && raw.length && raw[raw.length - 1].kind === 'p') raw[raw.length - 1].fns.push(...fns);
  for (const f of after) f();
}

function table(tbl, raw, ctx) {
  // 칸 하나뿐인 표(테두리 상자·요약 상자·표지 상자, DOCIMP5)는 표가 아니라 상자: 안의 문단(안에 든 표·그림 포함)을 그대로 흐름에 넣는다.
  const trs = els(tbl).filter(k => k.name === 'tr'), tcs = trs.flatMap(tr => els(tr).filter(k => k.name === 'tc'));
  if (tcs.length === 1) {
    const sub = child(tcs[0], 'subList') || tcs[0];
    for (const p of els(sub)) if (p.name === 'p') paragraph(p, raw, ctx);
    return;
  }
  const rows = [];
  for (const tr of els(tbl)) {
    if (tr.name !== 'tr') continue;
    const row = [];
    for (const tc of els(tr)) {
      if (tc.name !== 'tc') continue;
      const span = child(tc, 'cellSpan') || {attrs:{}};
      const sub = child(tc, 'subList') || tc;
      row.push({text:subListText(sub), colspan:Math.max(1, Number(span.attrs.colSpan) || 1), rowspan:Math.max(1, Number(span.attrs.rowSpan) || 1), head:tc.attrs.header === '1'});
    }
    if (row.length) rows.push(row);
  }
  const cap = child(tbl, 'caption');
  if (rows.length) raw.push({kind:'table', rows, caption:cap ? cleanText(subListText(cap)) : '', page:ctx.page});
}

function picture(pic, raw, ctx) {
  const img = [...walk(pic, 'img')][0];
  const id = img && img.attrs.binaryItemIDRef;
  const item = id && ctx.manifest[id];
  if (!item || !/^BinData\//.test(item.href || '')) return;
  const n = ++ctx.imgN;
  const ref = `hwpx${n}`;
  ctx.images.push({ref, name:item.href, mime:item.mime || mimeOf(item.href)});
  const cap = child(pic, 'caption');
  raw.push({kind:'img', ref, n, caption:cap ? cleanText(subListText(cap)) : '', page:ctx.page});
}
const mimeOf = name => /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : /\.gif$/i.test(name) ? 'image/gif' : /\.bmp$/i.test(name) ? 'image/bmp' : 'application/octet-stream';

// 그림 바이트 꺼내기(그림 올리기 때 하나씩). readHwpx가 돌려준 images[i].name을 넘긴다.
export async function hwpxImageBytes(bytes, name) {
  const zip = zipEntries(bytes);
  return unzipEntry(zip.get(name));
}
