import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// PILL-B(요청 #4390 묶음 B·#4378): 습관 구분은 왼쪽 세로 막대(기준값만), 식사 창은 사진 아래 간격(기준 간격 토큰).
const css = readFileSync(new URL('../app/journal.css', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../app/theme-tokens.css', import.meta.url), 'utf8');
const rule = sel => { const i = css.indexOf(sel + '{'); assert.ok(i >= 0, sel); return css.slice(i, css.indexOf('}', i)); };
test('습관 카드·습관 줄은 왼쪽 막대, 위쪽 선·알약 없음', () => {
  for (const sel of ['.hrp-cards .hrp-card', '.hrp-it']) {
    const r = rule(sel);
    assert.match(r, /border-left:var\(--ds-habit-bar-width\) solid var\(--ds-habit-bar-color\)/, sel);
    assert.doesNotMatch(r, /border-top|999px|radius/, sel);
    assert.doesNotMatch(r, /\d+px/, sel);
  }
});
test('막대 기준값이 토큰에 있다', () => {
  for (const t of ['--ds-habit-bar-width', '--ds-habit-bar-color', '--ds-habit-bar-gap', '--ds-meal-pic-gap']) assert.ok(tokens.includes(t + ':'), t);
});
test('식사 창 사진 줄 아래 간격', () => {
  assert.match(css, /\.hrp-meal-e\{ padding-bottom:var\(--ds-meal-pic-gap\); \}/);
  assert.match(rule('#appView :is(#homeView,.hrp-bsheet,.hrp-panel) .hrp-meal-wait'), /margin-bottom:var\(--ds-meal-pic-gap\)/);
});
