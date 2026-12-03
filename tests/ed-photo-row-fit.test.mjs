// 노트 사진 붙이기(②): 한 줄 사진 폭 합이 칸 폭을 넘지 않게 줄이는 규칙(fitRowWidths). DOM 없이 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fitRowWidths, PHOTO_W_MIN} from '../app/ed-schema.mjs';

test('들어가면 그대로', () => {
  assert.deepEqual(fitRowWidths([300, 300], 700, 4), [300, 300]);
  assert.deepEqual(fitRowWidths([0, 0], 700, 4), [0, 0]);
});

test('넘으면 크기 있는 사진만 같은 비율로 줄여, 합 + 사이 간격이 칸 폭 이하', () => {
  const out = fitRowWidths([900, 900], 700, 4);
  assert.ok(out[0] + out[1] + 4 <= 700);
  assert.equal(out[0], out[1]);
  const mixed = fitRowWidths([900, 300], 700, 4);
  assert.ok(mixed[0] + mixed[1] + 4 <= 700);
  assert.ok(mixed[0] > mixed[1]);
});

test('크기 없는 사진은 몫을 남겨 두고, 크기 없음(0) 그대로 둔다', () => {
  const out = fitRowWidths([900, 0], 700, 4);
  assert.equal(out[1], 0);
  assert.ok(out[0] + Math.floor((700 - 4) / 2) + 4 <= 700);
});

test('줄여도 PHOTO_W_MIN 아래로 내려가지 않고, 짝이 안 맞는 입력은 그대로 돌려준다', () => {
  for (const w of fitRowWidths([2000, 2000, 2000, 2000], 120, 4)) assert.ok(w >= PHOTO_W_MIN);
  assert.deepEqual(fitRowWidths([500], 100, 4), [500]);
  assert.deepEqual(fitRowWidths([500, 500], 0, 4), [500, 500]);
});

test('서버(Edge) 사본이 앱 원본과 같다', async () => {
  const {readFileSync} = await import('node:fs');
  const app = readFileSync(new URL('../app/ed-schema.mjs', import.meta.url), 'utf8');
  const edge = readFileSync(new URL('../supabase/functions/_shared/ed-schema.mjs', import.meta.url), 'utf8');
  assert.ok(edge.endsWith(app) && edge.startsWith('// Source of truth'));
});
