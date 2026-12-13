// TODAYPHOTO(요청 #4377): 사진을 '찍은 때' 한 곳. 화면 없이 시험한다(tests/photo-taken-model.test.mjs).
// - fileTakenAt(file): 올리기 전 원본 파일에서 찍은 시각(ISO)을 꺼낸다. JPEG 안의 EXIF 찍은 시각(DateTimeOriginal, 없으면 DateTime)이 먼저,
//   없으면 파일의 lastModified — 단 지금부터 10분 안쪽이면 쓰지 않는다(앱이 방금 만든 파일·방금 찍은 사진은 '모름'으로 둔다:
//   사진 화면이 폰·원드라이브 사진을 받아 새로 만든 파일은 lastModified가 지금이라 찍은 날로 쓸 수 없다). 모르면 null.
//   읽는 것은 파일 앞 256KB뿐이고, 사진 바이트·EXIF는 서버로 보내지 않는다(서버에는 시각 글자 하나만, basket-files 첨부 칸 taken_at).
// - takenOtherDay(file, day): 하루 기록 첨부 칸의 taken_at이 그날(서울 날짜)이 아니면 참. taken_at이 없으면(옛 첨부·모름) 거짓 = 지금처럼 그날 사진.
import {seoulDateKey} from './meeting-time.js';

export const HEAD_BYTES = 256 * 1024;
const FRESH_MS = 10 * 60 * 1000;
const MIN_MS = Date.UTC(1990, 0, 1);
const DAY_MS = 86400000;

const okMs = (ms, now) => Number.isFinite(ms) && ms >= MIN_MS && ms <= now + DAY_MS;

// 'YYYY:MM:DD HH:MM:SS' (+ 'OffsetTimeOriginal' '+09:00') → ISO. 오프셋이 없으면 서울(+09:00)로 본다(앱 날짜 기준이 서울).
export function exifTimeIso(text, offset = '') {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(text || '').trim());
  if (!m) return null;
  const off = /^[+-]\d{2}:\d{2}$/.test(String(offset || '').trim()) ? String(offset).trim() : '+09:00';
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${off}`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3]) < 1 || Number(m[3]) > 31) return null;
  return new Date(ms).toISOString();
}

// JPEG 앞부분(ArrayBuffer) → EXIF 찍은 시각 ISO 또는 null. 틀린 바이트는 모두 null(던지지 않음).
export function exifTakenAt(buffer) {
  try {
    const v = new DataView(buffer instanceof ArrayBuffer ? buffer : buffer?.buffer ?? new ArrayBuffer(0));
    if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
    let at = 2;
    while (at + 4 <= v.byteLength) {
      if (v.getUint8(at) !== 0xFF) return null;
      const marker = v.getUint8(at + 1), size = v.getUint16(at + 2);
      if (marker === 0xDA || marker === 0xD9) return null; // 그림 바이트 시작 = EXIF 없음
      if (marker === 0xE1 && at + 10 <= v.byteLength && v.getUint32(at + 4) === 0x45786966 && v.getUint16(at + 8) === 0) return tiffTime(v, at + 10, Math.min(v.byteLength, at + 2 + size));
      at += 2 + size;
    }
  } catch { /* 틀린 파일 */ }
  return null;
}
function tiffTime(v, start, end) {
  const order = v.getUint16(start);
  if (order !== 0x4949 && order !== 0x4D4D) return null;
  const le = order === 0x4949;
  const u16 = o => v.getUint16(start + o, le), u32 = o => v.getUint32(start + o, le);
  const len = end - start;
  const ascii = (count, off) => {
    const from = count > 4 ? off : null;
    if (from === null || from + count > len) return '';
    let s = ''; for (let i = 0; i < count; i++) { const c = v.getUint8(start + from + i); if (!c) break; s += String.fromCharCode(c); }
    return s;
  };
  const read = ifd => {
    const out = {};
    if (!ifd || ifd + 2 > len) return out;
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > len) break;
      const tag = u16(e), count = u32(e + 4), off = u32(e + 8);
      if (tag === 0x8769) out.exif = off;
      else if (tag === 0x0132 || tag === 0x9003 || tag === 0x9011) out[tag] = count <= 4 ? '' : ascii(count, off);
    }
    return out;
  };
  const ifd0 = read(u32(4));
  const exif = ifd0.exif ? read(ifd0.exif) : {};
  return exifTimeIso(exif[0x9003], exif[0x9011]) || exifTimeIso(ifd0[0x0132]);
}

// 원본 파일 → 찍은 시각 ISO 또는 null. now는 시험용.
export async function fileTakenAt(file, {now = Date.now()} = {}) {
  if (!file) return null;
  const jpeg = /^image\/jpe?g$/i.test(file.type || '') || /\.jpe?g$/i.test(file.name || '');
  if (jpeg && typeof file.slice === 'function') {
    try {
      const exif = exifTakenAt(await file.slice(0, HEAD_BYTES).arrayBuffer());
      if (exif && okMs(Date.parse(exif), now)) return exif;
    } catch { /* 읽지 못함 → 파일 시각 */ }
  }
  const lm = Number(file.lastModified);
  return okMs(lm, now) && lm < now - FRESH_MS ? new Date(lm).toISOString() : null;
}

// 첨부 칸(하루 기록 사진) 하나가 그날 찍은 사진이 아님이 확실하면 참.
export function takenOtherDay(file, day) {
  const ms = Date.parse(file?.taken_at || '');
  if (!Number.isFinite(ms)) return false;
  return seoulDateKey(new Date(ms)) !== day;
}
// 하루 기록 행(사진 칸만 읽은 것)에서 그날 찍지 않은 사진 칸을 뺀 행. 행이 없으면 그대로.
export function rowTakenOn(row, day) {
  if (!row || !Array.isArray(row.attachments)) return row;
  const keep = row.attachments.filter(file => !takenOtherDay(file, day));
  return keep.length === row.attachments.length ? row : {...row, attachments:keep};
}
