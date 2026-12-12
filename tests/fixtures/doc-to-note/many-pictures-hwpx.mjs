// DOCIMP4 시험 문서: report.hwpx(지어낸 글)에서 '제2장' 그림 자리를 늘린 것 — 같은 그림을 여러 자리에 다시 쓰고(한글에서 흔함),
// 다른 그림도 몇 장 더한다. 그림 바이트는 원래 두 장에 꼬리 글자만 붙여 지문을 다르게 한 것(읽기 길은 그림을 풀지 않는다).
// 돌려주는 것: {bytes, distinct(제2장 노트에 올라가야 할 서로 다른 그림 수), places(제2장 그림 자리 수)}.
import {readFileSync} from 'node:fs';
import {inflateRawSync, deflateRawSync, crc32} from 'node:zlib';

const SRC = new URL('report.hwpx', import.meta.url);

function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10), cdOff = buf.readUInt32LE(end + 16), out = [];
  for (let i = 0, p = cdOff; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), note = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), body = buf.subarray(start, start + size);
    out.push([name, method === 0 ? Buffer.from(body) : inflateRawSync(body), method === 0]);
    p += 46 + nameLen + extra + note;
  }
  return out;
}
function zip(entries) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, buf, store] of entries) {
    const body = store ? buf : deflateRawSync(buf), nm = Buffer.from(name, 'utf8'), crc = crc32(buf);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(store ? 0 : 8, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(buf.length, 22); h.writeUInt16LE(nm.length, 26);
    parts.push(h, nm, body);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(store ? 0 : 8, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(buf.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, nm); off += 30 + nm.length + body.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}

// 제2장 사진(image2) 자리를 이 차례로 바꾼다: 같은 그림 되풀이 + 새 그림 3장(image3~5) + 다시 같은 그림.
const ORDER = ['image2', 'image2', 'image3', 'image1', 'image4', 'image2', 'image5', 'image3', 'image1'];
export function makeManyPicturesHwpx() {
  const entries = unzip(readFileSync(SRC));
  const get = name => entries.find(e => e[0] === name);
  const sec = get('Contents/section0.xml'), hpf = get('Contents/content.hpf');
  const xml = sec[1].toString('utf8');
  const pics = xml.match(/<hp:pic\b[\s\S]*?<\/hp:pic>/g);
  const photo = pics.find(p => p.includes('binaryItemIDRef="image2"'));
  sec[1] = Buffer.from(xml.replace(photo, ORDER.map(ref => photo.replace('binaryItemIDRef="image2"', `binaryItemIDRef="${ref}"`)).join('')), 'utf8');
  const extra = ['image3', 'image4', 'image5'];
  hpf[1] = Buffer.from(hpf[1].toString('utf8').replace('</opf:manifest>', extra.map(id => `<opf:item id="${id}" href="BinData/${id}.png" media-type="image/png" isEmbeded="1"/>`).join('') + '</opf:manifest>'), 'utf8');
  const base = get('BinData/image2.png')[1];
  const at = entries.findIndex(e => e[0] === 'settings.xml');
  entries.splice(at, 0, ...extra.map((id, i) => [`BinData/${id}.png`, Buffer.concat([base, Buffer.from(`#${i + 3}`)]), false]));
  // 제2장에는 원래 그림 1(image1, 차트)도 한 자리 있다 — 서로 다른 그림은 image1·2·3·4·5 다섯 장.
  return {bytes:zip(entries), distinct:5, places:ORDER.length + 1};
}
