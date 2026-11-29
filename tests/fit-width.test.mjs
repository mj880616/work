// WEEKLY-일정수정한줄(weekly-tidy.md ⑤ B2): 글만큼 옆으로 늘어나는 공용 칸(app/fit-width.js)·날짜 칸 짧은 글(app/date-field.js dateShortLabel).
// 실제 폭·한 줄·아래 줄로 내려감은 tests/app-e2e/journal.spec.mjs 'WEEKLY-일정수정한줄'.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {textEm, fallbackWidth} from '../app/fit-width.js';
import {dateShortLabel} from '../app/date-field.js';

test('textEm: 한글 1em, 숫자·영문 0.6em', () => {
  assert.equal(textEm(''), 0);
  assert.equal(textEm('장소'), 2);
  assert.equal(textEm('14:00'), 3);
  assert.equal(textEm('가상 A'), 3.2);
});

test('fallbackWidth: 빈 칸은 자리표시 폭, 글이 있으면 글 폭', () => {
  assert.equal(fallbackWidth({value: '', placeholder: '장소'}), 'calc(2em + var(--fit-width-edge, 16px) + 2px)');
  assert.equal(fallbackWidth({value: '가상 별관', placeholder: '장소'}), 'calc(4.6em + var(--fit-width-edge, 16px) + 2px)');
});

test('dateShortLabel: 요일 없이 끝에 점, 다른 해는 연도', () => {
  assert.equal(dateShortLabel('2026-12-03', {today: '2026-11-29'}), '12.3.');
  assert.equal(dateShortLabel('2027-01-04', {today: '2026-11-29'}), '2027.1.4.');
  assert.equal(dateShortLabel('bad', {today: '2026-11-29'}), '');
});

test('공용 CSS 한 곳: [data-fit-width] field-sizing:content · 최대 폭 상자 폭', () => {
  const css = readFileSync(new URL('../app/ui-standard.css', import.meta.url), 'utf8');
  assert.match(css, /\[data-fit-width\]\{ field-sizing:content; min-width:0; max-width:100%; \}/);
});

test('조직 기록 줄 수정 상자(공용 .row-edit-box)는 이 규칙 밖 — 공용 틀 규칙은 그대로', () => {
  const base = readFileSync(new URL('../app/base-ui.css', import.meta.url), 'utf8');
  assert.doesNotMatch(base.match(/\.row-edit-box\{[^}]*\}/)[0], /field-sizing|contain/);
  const rw = readFileSync(new URL('../app/record-window-view.js', import.meta.url), 'utf8');
  assert.doesNotMatch(rw, /fitWidthField|data-fit-width/);
});
