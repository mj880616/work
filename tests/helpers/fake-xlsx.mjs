// 시험용 가짜 .xlsx(압축 없는 zip). tabs = {탭 이름: [[칸 글자…]…]}. 구글 시트 내보내기와 같은 모양(공용 글자표·숫자 칸·탭 이름은 workbook.xml).
import { crc32, deflateRawSync } from 'node:zlib';
const enc = new TextEncoder(), x = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function zipOf(files, { deflate = false } = {}) {
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), raw = enc.encode(text), data = deflate ? deflateRawSync(raw) : raw, crc = crc32(raw), head = Buffer.alloc(30), item = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(deflate ? 8 : 0, 8); head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    item.writeUInt32LE(0x02014b50, 0); item.writeUInt16LE(deflate ? 8 : 0, 10); item.writeUInt32LE(crc, 16); item.writeUInt32LE(data.length, 20); item.writeUInt32LE(raw.length, 24); item.writeUInt16LE(n.length, 28); item.writeUInt32LE(at, 42);
    parts.push(head, n, data); dir.push(item, n); at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, d, end]));
}
const col = i => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
export function fakeXlsx(tabs, opts) {
  const shared = [], s = v => { const i = shared.indexOf(v); return i >= 0 ? i : shared.push(v) - 1; }, files = {}, names = Object.keys(tabs);
  names.forEach((name, k) => {
    files[`xl/worksheets/sheet${k + 1}.xml`] = `<?xml version="1.0"?><worksheet><sheetData>${tabs[name].map((r, i) => `<row r="${i + 1}" ht="15">${r.map((v, j) => v === '' ? `<c r="${col(j)}${i + 1}" s="2"/>` : typeof v === 'number' ? `<c r="${col(j)}${i + 1}" s="3"><v>${v}</v></c>` : `<c r="${col(j)}${i + 1}" t="s"><v>${s(v)}</v></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  });
  files['xl/workbook.xml'] = `<workbook><sheets>${names.map((n, k) => `<sheet state="visible" name="${x(n)}" sheetId="${k + 1}" r:id="rId${k + 10}"/>`).join('')}</sheets></workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `<Relationships>${names.map((_, k) => `<Relationship Id="rId${k + 10}" Type="t" Target="worksheets/sheet${k + 1}.xml"/>`).join('')}</Relationships>`;
  files['xl/sharedStrings.xml'] = `<sst>${shared.map(v => `<si><t xml:space="preserve">${x(v)}</t></si>`).join('')}</sst>`;
  return zipOf(files, opts);
}
