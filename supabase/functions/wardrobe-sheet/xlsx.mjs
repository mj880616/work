// 옷장 시트 읽기: 드라이브가 내보낸 .xlsx(zip)에서 이름으로 찾은 탭 하나의 칸 글자만 꺼낸다(화면·네트워크 없음).
// 왜 .xlsx인가: CSV 내보내기는 첫 탭만 주고, Sheets API는 구글 콘솔에서 따로 켜야 한다. 드라이브 내보내기는 지금 받은 권한만 쓴다.
// 수식·스타일·링크·그림은 읽지 않는다(계산된 값 글자만). 크기는 모두 상한이 있고, 모양이 이상하면 오류 하나(XLSX_BAD·XLSX_TOO_LARGE)로 멈춘다.
export const XML_MAX = 24 * 1024 * 1024; // 풀어 낸 XML 합계(압축 폭탄 막기)
const bad = (code = 'XLSX_BAD') => Object.assign(new Error(code), { code });
const decoder = new TextDecoder('utf-8');

async function inflate(data, max) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength; if (size > max) throw bad('XLSX_TOO_LARGE');
      parts.push(value);
    }
  } catch (e) { throw e?.code ? e : bad(); } finally { await reader.cancel().catch(() => {}); }
  const out = new Uint8Array(size); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}
// zip 목차 → 이름으로 파일 글을 꺼내는 함수. 풀어 낸 크기는 파일을 넘어 합쳐서 센다.
function zip(bytes, maxXml) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), len = bytes.byteLength, files = new Map();
  let end = -1, used = 0;
  for (let i = len - 22; i >= Math.max(0, len - 22 - 65535); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw bad();
  let at = view.getUint32(end + 16, true);
  for (let k = view.getUint16(end + 10, true); k > 0; k--) {
    if (at + 46 > len || view.getUint32(at, true) !== 0x02014b50) throw bad();
    const n = view.getUint16(at + 28, true);
    files.set(decoder.decode(bytes.subarray(at + 46, at + 46 + n)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + n + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async name => {
    const f = files.get(name); if (!f) return null;
    if (f.offset + 30 > len || view.getUint32(f.offset, true) !== 0x04034b50) throw bad();
    const from = f.offset + 30 + view.getUint16(f.offset + 26, true) + view.getUint16(f.offset + 28, true);
    if (from + f.size > len || (f.method !== 0 && f.method !== 8)) throw bad();
    const raw = bytes.subarray(from, from + f.size), out = f.method ? await inflate(raw, maxXml - used) : raw;
    used += out.byteLength; if (used > maxXml) throw bad('XLSX_TOO_LARGE');
    return decoder.decode(out);
  };
}
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = s => String(s).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/gi, (all, v) => {
  if (v[0] !== '#') return ENTITY[v.toLowerCase()];
  const n = /^#x/i.test(v) ? parseInt(v.slice(2), 16) : parseInt(v.slice(1), 10);
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
});
const attr = (tag, name) => { const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`)); return m ? text(m[1]) : ''; };
// <t>…</t>만 잇는다(글자 모양 조각 r/t 포함, 발음 표시 rPh는 뺀다).
const letters = xml => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => text(m[1])).join('');
const column = ref => [...(String(ref).match(/^[A-Z]{1,3}/)?.[0] || '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

// 탭 하나 → {rows: 글자 칸 줄들(빈 줄 빠짐), over: 줄 상한을 넘었나}. 그 이름의 탭이 없으면 null.
export const readTab = async (bytes, tab, { maxXml = XML_MAX, ...limits } = {}) => (await openBook(bytes, { maxXml }))(tab, limits);
// 한 파일에서 탭을 여럿 읽을 때: 목차·공용 글자는 한 번만 풀고, 풀어 낸 크기 상한도 탭을 합쳐서 센다.
export async function openBook(bytes, { maxXml = XML_MAX } = {}) {
  const file = zip(bytes, maxXml);
  const book = await file('xl/workbook.xml'), rels = await file('xl/_rels/workbook.xml.rels');
  if (!book || !rels) throw bad();
  let words = null;
  const sharedOnce = () => words ||= file('xl/sharedStrings.xml').then(x => x ? [...x.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m => letters(m[1] || '')) : []);
  return (tab, limits) => readSheet(tab, { file, book, rels, sharedOnce }, limits);
}
async function readSheet(tab, { file, book, rels, sharedOnce }, { maxRows = 501, maxCols = 40, maxCell = 300 } = {}) {
  const found = [...book.matchAll(/<sheet\b([^>]*)>/g)].map(m => m[1]).find(t => attr(t, 'name').trim() === tab);
  if (!found) return null;
  const rid = attr(found, 'r:id'), rel = [...rels.matchAll(/<Relationship\b([^>]*)>/g)].map(m => m[1]).find(t => attr(t, 'Id') === rid);
  const target = rel ? attr(rel, 'Target') : '';
  const sheet = target ? await file(target.startsWith('/') ? target.slice(1) : 'xl/' + target) : null;
  if (sheet === null) throw bad();
  const shared = await sharedOnce();
  const rows = []; let over = false;
  for (const r of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells = [];
    for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = column(attr(c[1], 'r')), kind = attr(c[1], 't'), inner = c[2] || '';
      if (at < 0 || at >= maxCols) continue;
      const v = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] ?? '';
      const value = kind === 's' ? shared[Number(v)] ?? '' : kind === 'inlineStr' ? letters(inner) : kind === 'e' ? '' : text(v);
      cells[at] = [...value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()].slice(0, maxCell).join('');
    }
    const line = Array.from(cells, v => v || ''); // 빈 자리도 ''
    if (!line.some(Boolean)) continue;
    if (rows.length >= maxRows) { over = true; break; }
    rows.push(line);
  }
  return { rows, over };
}
