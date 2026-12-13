import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
// NPSHEET-1: 공용 아래 판 모양은 ui-standard.css 한 곳. 화면마다 판의 touch-action·손잡이를 덮어쓰지 않는다(AGENTS 4절 '땜질 금지, 구조로 고친다').
const css = readdirSync('app').filter(f => f.endsWith('.css'));
test('공용 판 한 곳 밖에서 .bottom-sheet·손잡이의 touch-action·손잡이 모양을 덮어쓰지 않는다', () => {
  for (const f of css) {
    if (f === 'ui-standard.css') continue;
    const src = readFileSync(`app/${f}`, 'utf8');
    assert.doesNotMatch(src, /\.bottom-sheet[^{]*\{[^}]*touch-action/, `${f}: 판 touch-action 덮어쓰기`);
    assert.doesNotMatch(src, /\.bottom-sheet-handle[^{]*\{/, `${f}: 판 손잡이 덮어쓰기`);
  }
});
test('공용 판: 넘치는 판은 pan-y, 손잡이는 touch-action:none과 넓은 누르는 칸, JS는 넘침 판정으로 손잡이 밀기만 받는다', () => {
  const ui = readFileSync('app/ui-standard.css', 'utf8'), js = readFileSync('app/bottom-sheet.js', 'utf8');
  assert.match(ui, /\.bottom-sheet\.is-scroll\{ touch-action:pan-y; \}/);
  assert.match(ui, /\.bottom-sheet \.bottom-sheet-handle\{[^}]*padding:8px 0[^}]*touch-action:none/);
  assert.match(js, /is-scroll/);
  assert.match(js, /closest\?\.\('\.bottom-sheet-handle'\)/);
});
