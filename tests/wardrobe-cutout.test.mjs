import test from 'node:test';
import assert from 'node:assert/strict';
import {cutoutRgba} from '../app/wardrobe-cutout.mjs';

// 가짜 그림: 투명 바탕에 네모를 그린다.
const make = (w, h) => ({w, h, d: new Uint8ClampedArray(w * h * 4)});
const rect = (g, x0, y0, x1, y1, a = 255) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * g.w + x) * 4; g.d[o] = 200; g.d[o + 1] = 80; g.d[o + 2] = 40; g.d[o + 3] = a; } };
const alpha = (g, x, y) => g.d[(y * g.w + x) * 4 + 3];
const run = g => cutoutRgba(g.d, g.w, g.h);

test('떨어진 작은 별만 사라지고 옷 칸은 한 칸도 안 바뀐다', () => {
  const g = make(200, 200); rect(g, 20, 20, 150, 150); rect(g, 170, 170, 180, 180);
  const before = g.d.slice(); assert.equal(run(g), 100);
  assert.equal(alpha(g, 175, 175), 0);
  for (let y = 20; y < 150; y++) for (let x = 20; x < 150; x++) for (let c = 0; c < 4; c++) assert.equal(g.d[(y * 200 + x) * 4 + c], before[(y * 200 + x) * 4 + c]);
});
test('양쪽이 떨어진 신발 한 켤레는 둘 다 남는다', () => {
  const g = make(200, 100); rect(g, 10, 20, 80, 80); rect(g, 110, 20, 180, 80); rect(g, 190, 95, 195, 99);
  run(g); assert.equal(alpha(g, 40, 50), 255); assert.equal(alpha(g, 140, 50), 255); assert.equal(alpha(g, 192, 97), 0);
});
test('배경이 안 뚫린 그림은 그대로', () => {
  const g = make(100, 100); rect(g, 0, 0, 100, 100); rect(g, 0, 0, 100, 100); g.d.fill(255, 0, 0); for (let i = 3; i < g.d.length; i += 4) g.d[i] = 255;
  const before = g.d.slice(); assert.equal(run(g), 0); assert.deepEqual(g.d, before);
});
test('지울 덩어리가 없으면 아무것도 안 바뀐다', () => {
  const g = make(100, 100); rect(g, 10, 10, 60, 60); const before = g.d.slice(); assert.equal(run(g), 0); assert.deepEqual(g.d, before);
});
test('옷에 이어진 옅은 가장자리는 지키고, 별 둘레의 옅은 번짐은 함께 지운다', () => {
  const g = make(200, 200); rect(g, 20, 20, 150, 150); rect(g, 15, 20, 20, 150, 10); rect(g, 170, 170, 180, 180); rect(g, 167, 170, 170, 180, 10);
  run(g); assert.equal(alpha(g, 17, 80), 10); assert.equal(alpha(g, 168, 175), 0); assert.equal(alpha(g, 175, 175), 0);
});
test('1600×1600 그림도 빠르게 끝난다', () => {
  const g = make(1600, 1600); rect(g, 100, 100, 1400, 1500); rect(g, 1500, 1500, 1540, 1540);
  const t = performance.now(); const n = run(g); const ms = performance.now() - t;
  assert.equal(n, 1600); assert.equal(alpha(g, 1520, 1520), 0); assert.ok(ms < 500, `${ms}ms`); console.log(`1600x1600: ${ms.toFixed(0)}ms`);
});
test('반투명한 별이 소매에 닿아 있어도 옷 밖으로 나온 부분은 사라지고 옷은 그대로', () => {
  const g = make(400, 400); rect(g, 20, 20, 300, 300); const before = g.d.slice(); rect(g, 301, 280, 340, 320, 90);
  run(g); assert.equal(alpha(g, 320, 300), 0); for (let y = 20; y < 300; y++) for (let x = 20; x < 300; x++) assert.equal(alpha(g, x, y), before[(y * 400 + x) * 4 + 3]);
});
test('전체가 비치는 옷은 지워지지 않는다', () => { const g = make(200, 200); rect(g, 20, 20, 160, 160, 120); run(g); assert.equal(alpha(g, 90, 90), 120); });
