import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// 2026-12-05 사용자 결정: 주간 보고의 '넣지 못한 임시저장 칸' 알림줄·펼침 영역은 화면에 두지 않는다.
// 값(store.keep)은 지우지 않고 저장 때 그대로 되돌려 보낸다(화면 표시만 제거).
const src = readFileSync('app/journal-hwpx.js', 'utf8');
const css = readFileSync('app/journal.css', 'utf8');
test('넣지 못한 임시저장 칸 안내를 그리지 않는다', () => {
  assert.ok(!src.includes('넣지 못한 임시저장'));
  assert.ok(!src.includes('hwpxUnplaced'));
  assert.ok(!src.includes('unplacedBox'));
  assert.ok(!css.includes('data-hwpx-unplaced'));
});
test('임시저장 값(keep)은 저장 경로에 그대로 남는다', () => {
  assert.match(src, /keep:s\.store\?\.keep \?\? \[\]/);
  assert.match(src, /s\.store\.keep = placed\.unplaced/);
});
test('칸이 있는 정상 경로의 충돌 안내는 그대로 그린다', () => {
  assert.match(src, /parts\.push\(conflictBox\(s\)\)/);
});
