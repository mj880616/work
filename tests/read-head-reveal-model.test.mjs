import test from 'node:test';
import assert from 'node:assert/strict';
import { nextReveal, idleReveal, revealVisible, REVEAL_UP_PX, HIDE_DOWN_PX, JUMP_PX } from '../app/read-head-reveal-model.mjs';

// V91-RD1 읽기-머리다시보기: 붙은 때에만 보임/숨김을 정한다. 문턱 안의 흔들림에는 반응하지 않는다.

test('붙기 전(맨 위 근처)에는 늘 보인다', () => {
  let s = nextReveal(idleReveal(), { y: 0, stuck: false });
  s = nextReveal(s, { y: 300, stuck: false });
  assert.equal(s.shown, true);
});
test('붙은 뒤 아래로 문턱만큼 밀면 숨는다', () => {
  let s = nextReveal(idleReveal(), { y: 500, stuck: true });
  s = nextReveal(s, { y: 500 + HIDE_DOWN_PX - 1, stuck: true });
  assert.equal(s.shown, true, '문턱 전에는 그대로');
  s = nextReveal(s, { y: 500 + HIDE_DOWN_PX + 1, stuck: true });
  assert.equal(s.shown, false);
});
test('숨은 뒤 위로 문턱만큼 밀어야 보인다(조금 흔드는 정도로는 안 보임)', () => {
  let s = { lastY: 800, run: 0, shown: false };
  s = nextReveal(s, { y: 800 - (REVEAL_UP_PX - 2), stuck: true });
  assert.equal(s.shown, false);
  s = nextReveal(s, { y: 800 - (REVEAL_UP_PX + 2), stuck: true });
  assert.equal(s.shown, true);
});
test('방향이 바뀌면 모은 거리를 새로 센다: 위로 20 + 아래로 5 + 위로 20은 보이지 않는다', () => {
  let s = { lastY: 800, run: 0, shown: false };
  for (const y of [780, 785, 765]) s = nextReveal(s, { y, stuck: true });
  assert.equal(s.shown, false);
});
test('보이는 채로 다시 아래로 밀면 숨는다', () => {
  let s = { lastY: 800, run: 0, shown: true };
  s = nextReveal(s, { y: 800 + HIDE_DOWN_PX + 3, stuck: true });
  assert.equal(s.shown, false);
});
test('맨 위(붙지 않음)로 돌아오면 보임으로 되돌아간다', () => {
  let s = { lastY: 900, run: 40, shown: false };
  s = nextReveal(s, { y: 0, stuck: false });
  assert.equal(s.shown, true);
  assert.equal(s.run, 0);
});
test('revealVisible: 붙지 않으면 늘 보임, 글을 고르는 중에는 붙은 머리를 새로 보이지 않음', () => {
  assert.equal(revealVisible({ shown: false, stuck: false }), true);
  assert.equal(revealVisible({ shown: true, stuck: true }), true);
  assert.equal(revealVisible({ shown: false, stuck: true }), false);
  assert.equal(revealVisible({ shown: true, stuck: true, picking: true }), false);
});
test('y가 숫자가 아니면 상태를 그대로 둔다', () => {
  const s = { lastY: 10, run: 3, shown: false };
  assert.equal(nextReveal(s, { y: NaN, stuck: true }), s);
});
test('한 번에 크게 옮겨 가면(그 자리로 가기) 위로든 아래로든 머리는 비켜 준다', () => {
  let s = nextReveal({ lastY: 3000, run: 0, shown: true }, { y: 3000 - JUMP_PX - 10, stuck: true });
  assert.equal(s.shown, false);
  s = nextReveal({ lastY: 100, run: 0, shown: true }, { y: 100 + JUMP_PX, stuck: true });
  assert.equal(s.shown, false);
});
