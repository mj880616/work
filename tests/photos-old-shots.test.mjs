// PHOTO-더하기 P1 스크린샷 정리(요청 #4180, 고른 안 docs/design/approved/photo-more.md D①): '30일 지난 스크린샷 n장' 계산(app/photos-model.mjs).
// 가짜 사진 자료만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {OLD_SHOT_DAYS, oldShotCutoff, oldShots, oldShotsText} from '../app/photos-model.mjs';

const TODAY = '2026-12-16';
const shot = (id, day, extra = {}) => ({id, key: id, source: 'onedrive', day, taken_at: `${day}T03:00:00.000Z`, screenshot: true, video: false, ...extra});
const photo = (id, day) => ({id, key: id, source: 'onedrive', day, taken_at: `${day}T03:00:00.000Z`, screenshot: false, video: false});

test('기준일: 오늘 − 30일(서울 날짜끼리, 달이 바뀌어도)', () => {
  assert.equal(OLD_SHOT_DAYS, 30);
  assert.equal(oldShotCutoff(TODAY), '2026-11-16');
  assert.equal(oldShotCutoff('2026-03-01'), '2026-01-30');
  assert.equal(oldShotCutoff('2027-01-10'), '2026-12-11');
  assert.equal(oldShotCutoff(''), '');
  assert.equal(oldShotCutoff('어제'), '');
});

test('30일 지난 화면 캡처만 고른다: 기준일 당일·최근 캡처·일반 사진·동영상·날짜 없는 것은 뺀다', () => {
  const items = [shot('a', '2026-11-15'), shot('b', '2026-11-16'), shot('c', '2026-12-10'), photo('d', '2026-10-01'),
    shot('e', '2026-10-01', {video: true}), shot('f', ''), shot('g', '2025-12-31'), null];
  assert.deepEqual(oldShots(items, {today: TODAY}).map(it => it.id), ['a', 'g']);
});

test('★ 표시·앨범에 든 스크린샷은 세지도 옮기지도 않는다(keep)', () => {
  const items = [shot('a', '2026-10-01'), shot('b', '2026-10-02'), shot('c', '2026-10-03')];
  const kept = new Set(['b']);
  assert.deepEqual(oldShots(items, {today: TODAY, keep: it => kept.has(it.key)}).map(it => it.id), ['a', 'c']);
});

test('오늘을 모르면 아무것도 고르지 않는다(잘못 지우지 않게)', () => {
  assert.deepEqual(oldShots([shot('a', '2020-01-01')], {}), []);
  assert.deepEqual(oldShots(null, {today: TODAY}), []);
});

test('한 줄 글: 0장이면 줄 없음', () => {
  assert.equal(oldShotsText(128), '30일 지난 스크린샷 128장');
  assert.equal(oldShotsText(0), '');
});
