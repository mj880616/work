// PHOTO-더하기 P2(요청 #4180 ①): 업무 기록 쓸 때 '같은 날 사진 n장 · 붙일까요?' 제안의 순수 계산(app/time-photos-model.mjs). 가짜 사진 자료만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestDayPhotos, suggestHead, dayRange, reportAtMs} from '../app/time-photos-model.mjs';

// 서울 2026-12-17 14:00 = 05:00Z
const AT = Date.parse('2026-12-17T05:00:00Z');
const ph = (id, iso, extra = {}) => ({kind: 'phone', id, key: id, name: `IMG_${id}.jpg`, day: iso.slice(0, 10), taken_at: iso, video: false, approx: false, ...extra});
const od = (id, iso, extra = {}) => ({kind: 'od', source: 'onedrive', key: id, id, name: `od_${id}.jpg`, day: iso.slice(0, 10), taken_at: iso, video: false, approx: false, ...extra});

test('그날(서울) 사진만: 앞뒤 3시간 밖이어도 같은 날이면 들어오고, 어제·내일·동영상은 빠진다', () => {
  const got = suggestDayPhotos({
    phone: [ph('a', '2026-12-16T15:30:00Z'), ph('b', '2026-12-17T00:10:00Z'), ph('c', '2026-12-17T14:00:00Z'), ph('d', '2026-12-16T14:59:00Z'), ph('e', '2026-12-17T01:00:00Z', {video: true}), ph('f', '2026-12-17T15:00:00Z')],
    atMs: AT});
  // 서울 12/17 = 12/16 15:00Z ~ 12/17 14:59:59Z. a(00:30 서울)·b(09:10)·c(23:00) 들어옴, d(전날 23:59)·f(다음 날 00:00)·동영상 e 빠짐.
  assert.deepEqual(got.items.map(it => it.id), ['a', 'b', 'c']);
  assert.equal(got.here, 0);
});

test('같은 사진이 폰·원드라이브에 다 있으면 한 장(폰 것)', () => {
  const got = suggestDayPhotos({phone: [ph('1', '2026-12-17T01:00:00Z', {name: 'same.jpg', size_bytes: 10})], od: [od('x', '2026-12-17T01:00:00Z', {name: 'same.jpg'}), od('y', '2026-12-17T02:00:00Z')], atMs: AT});
  assert.equal(got.items.length, 2);
  assert.equal(new Set(got.items.map(it => it.id)).size, 2);
});

test('그 장소: 그 시각 앞뒤 사진이 모인 곳 300m 안 사진에 here를 달고, 먼 사진은 달지 않는다', () => {
  const near = {lat: 37.5, lon: 127.0}, far = {lat: 37.6, lon: 127.1};
  const got = suggestDayPhotos({od: [od('p', '2026-12-17T04:30:00Z', near), od('q', '2026-12-17T05:10:00Z', near), od('r', '2026-12-17T01:00:00Z', {lat: 37.5001, lon: 127.0001}), od('s', '2026-12-17T02:00:00Z', far)], atMs: AT});
  assert.equal(got.here, 3);
  assert.deepEqual(got.items.filter(it => it.here).map(it => it.id).sort(), ['p', 'q', 'r']);
  assert.equal(got.items.find(it => it.id === 's').here, undefined);
});

test('시각을 모르거나 사진이 없으면 빈 답', () => {
  assert.deepEqual(suggestDayPhotos({phone: [ph('a', '2026-12-17T01:00:00Z')], atMs: NaN}).items, []);
  assert.deepEqual(suggestDayPhotos({atMs: AT}).items, []);
});

test('많으면 max장만, 찍은 순으로', () => {
  const od60 = Array.from({length: 70}, (_, i) => od('n' + String(i).padStart(2, '0'), `2026-12-17T${String(i % 14).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00Z`));
  const got = suggestDayPhotos({od: od60, atMs: AT, max: 10});
  assert.equal(got.items.length, 10);
  const times = got.items.map(it => Date.parse(it.taken_at));
  assert.deepEqual([...times].sort((a, b) => a - b), times);
});

test('제안 한 줄 글: 0장이면 빈 글(줄을 그리지 않음), 그 장소가 있으면 같은 날·같은 곳', () => {
  assert.equal(suggestHead(0), '');
  assert.equal(suggestHead(4), '같은 날 사진 4장 · 붙일까요?');
  assert.equal(suggestHead(7, 4), '같은 날·같은 곳 사진 4장 · 붙일까요?');
});

test('읽을 범위: 서울 그날 0시~끝(24시간)', () => {
  const r = dayRange(AT);
  assert.equal(r.to - r.from + 1, 24 * 3600 * 1000);
  assert.equal(new Date(r.from).toISOString(), '2026-12-16T15:00:00.000Z');
  assert.equal(reportAtMs(new Date(AT).toISOString()), AT);
});
