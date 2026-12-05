// NOTE-사진자르기: 자르기 틀의 순수 계산(app/note-image-crop-model.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ratioValue, fullRect, isFull, clampRect, applyRatio, moveRect, resizeRect, keyRect, outputSize, fitScale, cropName, RATIOS, MIN_SIDE, OUT_MAX} from '../app/note-image-crop-model.mjs';

const W = 640, H = 480;
test('비율 값', () => {
  assert.equal(ratioValue('free', W, H), null); assert.equal(ratioValue('1:1', W, H), 1);
  assert.ok(Math.abs(ratioValue('16:9', W, H) - 16 / 9) < 1e-9); assert.ok(Math.abs(ratioValue('orig', W, H) - 4 / 3) < 1e-9);
  assert.equal(RATIOS.length, 5);
});
test('처음 틀은 사진 전체, 전체면 isFull', () => { assert.deepEqual(fullRect(W, H), {x: 0, y: 0, w: W, h: H}); assert.ok(isFull(fullRect(W, H), W, H)); assert.ok(!isFull({x: 1, y: 0, w: W - 1, h: H}, W, H)); });
test('clampRect: 사진 안·최소 크기', () => {
  assert.deepEqual(clampRect({x: -50, y: 500, w: 9999, h: 1}, W, H), {x: 0, y: 456, w: W, h: MIN_SIDE});
});
test('moveRect: 크기는 그대로, 사진 밖으로 못 나감', () => {
  const r = moveRect({x: 100, y: 100, w: 200, h: 100}, 1000, -1000, W, H);
  assert.deepEqual(r, {x: W - 200, y: 0, w: 200, h: 100});
});
test('resizeRect 자유: 반대쪽 모서리 고정, 사진 안, 최소 크기', () => {
  const r = resizeRect(fullRect(W, H), 'se', -320, -240, W, H);
  assert.deepEqual(r, {x: 0, y: 0, w: 320, h: 240});
  const tiny = resizeRect(fullRect(W, H), 'se', -9999, -9999, W, H);
  assert.deepEqual(tiny, {x: 0, y: 0, w: MIN_SIDE, h: MIN_SIDE});
  const out = resizeRect({x: 100, y: 100, w: 100, h: 100}, 'nw', -9999, -9999, W, H);
  assert.deepEqual(out, {x: 0, y: 0, w: 200, h: 200});
});
test('resizeRect 비율 고정: 비율을 지키고 사진 밖으로 안 나감', () => {
  for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
    for (const [dx, dy] of [[-80, -60], [80, 60], [-400, 300], [500, 500], [-9999, -9999]]) {
      const r = resizeRect({x: 200, y: 100, w: 240, h: 240}, handle, dx, dy, W, H, 1);
      assert.ok(Math.abs(r.w - r.h) <= 1, `${handle} ${dx},${dy}: ${JSON.stringify(r)}`);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, `${handle} ${dx},${dy}: ${JSON.stringify(r)}`);
      assert.ok(r.w >= MIN_SIDE);
    }
  }
});
test('applyRatio: 지금 틀 안에서 가장 큰 비율 틀, 가운데 기준', () => {
  assert.deepEqual(applyRatio(fullRect(W, H), 1, W, H), {x: 80, y: 0, w: 480, h: 480});
  const wide = applyRatio(fullRect(W, H), 16 / 9, W, H);
  assert.equal(wide.w, 640); assert.ok(Math.abs(wide.h - 360) <= 1); assert.equal(wide.y, 60);
  assert.deepEqual(applyRatio({x: 10, y: 10, w: 100, h: 50}, null, W, H), {x: 10, y: 10, w: 100, h: 50});
});
test('keyRect: 방향키 1%, Shift 5%', () => {
  const r = {x: 100, y: 100, w: 200, h: 200};
  assert.equal(keyRect(r, 'ArrowRight', false, W, H).x, 106); assert.equal(keyRect(r, 'ArrowRight', true, W, H).x, 132);
  assert.deepEqual(keyRect(r, 'a', false, W, H), r);
  assert.equal(keyRect(r, 'ArrowRight', false, W, H, null, 'size').w, 206);
});
test('outputSize: 긴 변 상한, 작은 사진은 그대로', () => {
  assert.deepEqual(outputSize({x: 0, y: 0, w: 4000, h: 1000}), {width: OUT_MAX, height: 500});
  assert.deepEqual(outputSize({x: 0, y: 0, w: 100, h: 50}), {width: 100, height: 50});
});
test('fitScale은 키우지 않는다 · 파일 이름', () => {
  assert.equal(fitScale(100, 100, 500, 500), 1); assert.equal(fitScale(1000, 500, 500, 500), 0.5);
  assert.match(cropName(new Date(2026, 11, 5, 9, 8, 7)), /^사진 자름 20261205-090807\.jpg$/);
});
test('연결 정적 확인: 노트 사진만 crop, 편집기 메뉴·창·모양 파일', () => {
  const ed = readFileSync(new URL('../app/ed-editor.js', import.meta.url), 'utf8');
  assert.match(ed, /key: 'crop', text: '자르기'/); assert.match(ed, /import\('\.\/note-image-crop\.js'\)/);
  assert.match(readFileSync(new URL('../app/part-styles.js', import.meta.url), 'utf8'), /'note-image-crop': \['\.\/note-image-crop\.css'\]/);
  const crop = readFileSync(new URL('../app/note-image-crop.js', import.meta.url), 'utf8');
  const banned = ['local', 'session'].map(x => x + 'Storage').concat(['indexed' + 'DB']); // 기기 저장 금지(낱말 검사에 걸리지 않게 이어 붙임)
  for (const word of banned) assert.ok(!crop.includes(word), word);
});
