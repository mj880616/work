// TODAYPHOTO(요청 #4377): 찍은 때 꺼내기·'그날 사진' 고르기(app/photo-taken-model.mjs)와 식사 사진 폰 사진첩 찾기 넓힘 단위 시험.
import test from 'node:test';
import assert from 'node:assert/strict';
import {exifTakenAt, exifTimeIso, fileTakenAt, takenOtherDay, rowTakenOn} from '../app/photo-taken-model.mjs';
import {phoneIds} from '../app/repeat-meal-photos.js';

// 가짜 JPEG: SOI + APP1(Exif, TIFF IFD0 → ExifIFD(DateTimeOriginal [+OffsetTimeOriginal])) + SOS.
function jpeg(when, {le = true, offset = '', ifd0Only = false} = {}) {
  const enc = s => [...s].map(c => c.charCodeAt(0)).concat(0);
  const t = [];
  const u16 = n => (le ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = n => (le ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24] : [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  const time = enc(when), off = enc(offset || '+00:00');
  // TIFF: 헤더(8) + IFD0(2+12+4=18) @8 → ExifIFD @26 (2+12*n+4) → 글자들
  const exifEntries = offset ? 2 : 1;
  const exifAt = 26, dataAt = exifAt + 2 + 12 * exifEntries + 4;
  t.push(...(le ? [0x49, 0x49] : [0x4D, 0x4D]), ...u16(42), ...u32(8));
  if (ifd0Only) t.push(...u16(1), ...u16(0x0132), ...u16(2), ...u32(time.length), ...u32(exifAt), ...u32(0));
  else t.push(...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifAt), ...u32(0));
  if (ifd0Only) { t.push(...time); }
  else {
    t.push(...u16(exifEntries), ...u16(0x9003), ...u16(2), ...u32(time.length), ...u32(dataAt));
    if (offset) t.push(...u16(0x9011), ...u16(2), ...u32(off.length), ...u32(dataAt + time.length));
    t.push(...u32(0), ...time, ...(offset ? off : []));
  }
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...t];
  const len = app1.length + 2;
  return new Uint8Array([0xFF, 0xD8, 0xFF, 0xE1, len >> 8, len & 255, ...app1, 0xFF, 0xDA, 0, 2]).buffer;
}

test('EXIF 찍은 시각: 오프셋 없으면 서울, 있으면 그 오프셋, 큰 끝·작은 끝, IFD0 DateTime 대신', () => {
  assert.equal(exifTakenAt(jpeg('2026:12:01 08:30:00')), '2026-11-30T23:30:00.000Z');
  assert.equal(exifTakenAt(jpeg('2026:12:01 08:30:00', {le: false})), '2026-11-30T23:30:00.000Z');
  assert.equal(exifTakenAt(jpeg('2026:12:01 08:30:00', {offset: '+00:00'})), '2026-12-01T08:30:00.000Z');
  assert.equal(exifTakenAt(jpeg('2026:12:01 08:30:00', {ifd0Only: true})), '2026-11-30T23:30:00.000Z');
  assert.equal(exifTakenAt(new Uint8Array([0xFF, 0xD8, 0xFF, 0xDA, 0, 2]).buffer), null);
  assert.equal(exifTakenAt(new Uint8Array([1, 2, 3]).buffer), null);
  assert.equal(exifTimeIso('0000:00:00 00:00:00'), null);
});

test('파일 찍은 때: EXIF 먼저, 없으면 10분보다 오래된 파일 시각, 방금 만든 파일·시각 없음은 모름', async () => {
  const now = Date.parse('2026-12-14T00:00:00Z');
  const withExif = new File([jpeg('2026:12:01 08:30:00')], 'IMG.jpg', {type: 'image/jpeg', lastModified: now});
  assert.equal(await fileTakenAt(withExif, {now}), '2026-11-30T23:30:00.000Z');
  const old = new File(['x'], 'a.png', {type: 'image/png', lastModified: Date.parse('2026-12-02T01:00:00Z')});
  assert.equal(await fileTakenAt(old, {now}), '2026-12-02T01:00:00.000Z');
  const fresh = new File(['x'], 'b.png', {type: 'image/png', lastModified: now - 60000});
  assert.equal(await fileTakenAt(fresh, {now}), null);
  assert.equal(await fileTakenAt({name: 'c.jpg', size: 3}, {now}), null);
  assert.equal(await fileTakenAt(null, {now}), null);
});

test('그날 사진 고르기: 찍은 때가 다른 날인 첨부만 빼고, 찍은 때 모르는 첨부는 그대로', () => {
  const day = '2026-12-14';
  const today = {drive_file_id: 't', mime_type: 'image/jpeg', taken_at: '2026-12-13T23:30:00.000Z'}; // 서울 12-14 08:30
  const old = {drive_file_id: 'o', mime_type: 'image/jpeg', taken_at: '2026-12-01T03:00:00.000Z'};
  const unknown = {drive_file_id: 'u', mime_type: 'image/jpeg'};
  assert.equal(takenOtherDay(today, day), false);
  assert.equal(takenOtherDay(old, day), true);
  assert.equal(takenOtherDay(unknown, day), false);
  const row = {id: 'n', attachments: [today, old, unknown]};
  assert.deepEqual(rowTakenOn(row, day).attachments.map(f => f.drive_file_id), ['t', 'u']);
  const same = {id: 'n', attachments: [today]};
  assert.equal(rowTakenOn(same, day), same);
  assert.equal(rowTakenOn(null, day), null);
});

test('식사 사진: 최근 쪽에 없는 옛 사진은 찍은 때 근처 쪽에서 찾아 폰 사진 번호로 가리킨다', async () => {
  const takenMs = Date.parse('2026-10-01T03:00:00Z');
  const reads = [];
  const phone = {usable: true, hello: async () => ({key: 'K'}), page: async ({offset, before}) => {
    reads.push(before ? `before:${before}` : `offset:${offset}`);
    if (before) return {items: [{kind: 'phone', phoneId: '900', name: 'OLD.jpg', size_bytes: 777, taken_at: '2026-10-01T03:00:00.000Z', video: false}], next: null};
    return {items: [{kind: 'phone', phoneId: '1', name: 'NEW.jpg', size_bytes: 5, taken_at: '2026-12-14T00:00:00.000Z', video: false}], next: null};
  }};
  const oldFile = new File([new Uint8Array(777)], 'OLD.jpg', {type: 'image/png', lastModified: takenMs});
  assert.deepEqual(await phoneIds([oldFile], {phone}), ['900']);
  assert.deepEqual(reads, ['offset:0', `before:${takenMs + 86400000}`]);
});
