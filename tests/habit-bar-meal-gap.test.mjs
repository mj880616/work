import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// PILL-B(요청 #4390 묶음 B·#4378): 습관 구분은 왼쪽 세로 막대(기준값만), 식사 창은 사진 아래 간격(기준 간격 토큰).
const css = readFileSync(new URL('../app/journal.css', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../app/theme-tokens.css', import.meta.url), 'utf8');
const rule = sel => { const i = css.indexOf(sel + '{'); assert.ok(i >= 0, sel); return css.slice(i, css.indexOf('}', i)); };
// HABITAPPLY(확정 시안 12/15): 습관 카드 = 왼쪽 막대(모양별 색 --hc-ink, 굵기는 기준값) + 오른쪽 둥근 모서리(기준값). 위쪽 선·알약 없음.
test('습관 카드는 왼쪽 막대(모양별 색), 위쪽 선·알약 없음, 값은 기준값만', () => {
  const r = rule('.hv .hv-card');
  assert.match(r, /border-left:var\(--ds-habit-bar-width\) solid var\(--hc-ink\)/);
  assert.match(r, /border-radius:0 var\(--ds-habit-card-radius\) var\(--ds-habit-card-radius\) 0/);
  assert.doesNotMatch(r, /border-top|999px/);
  assert.doesNotMatch(r, /\d+px/);
  for (const shape of ['meal', 'drink', 'distance', 'sets', 'check', 'read']) assert.match(css, new RegExp(`\\.hv \\.hv-card\\[data-shape=${shape}\\]\\{--hc-ink:var\\(--ds-kind-[a-z]+-ink\\)`), shape);
});
test('막대 기준값이 토큰에 있다', () => {
  for (const t of ['--ds-habit-bar-width', '--ds-habit-bar-color', '--ds-habit-bar-gap', '--ds-meal-pic-gap']) assert.ok(tokens.includes(t + ':'), t);
});
test('식사 창 사진 줄 아래 간격', () => {
  assert.match(css, /\.hrp-meal-e\{ padding-bottom:var\(--ds-meal-pic-gap\); \}/);
  // MEALPASTE(요청 4483): 사진 '계산 중' 자리(.hrp-meal-wait)는 사진 AI 계산과 함께 걷어 냈다.
  assert.equal(css.includes('.hrp-meal-wait'), false);
});
