// BOARD-화면이동(2026-11-28 사용자 결정 "쉬프트 스크롤 좌우 이동도 안 됨 돼야 함, 위아래 스크롤은 현재 됨"): 휠 한 번이 판을 얼마나 옮기나.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wheelPan } from '../app/note-board-coord.mjs';

test('휠 = 위아래, Shift+휠(세로 값만) = 좌우, 트랙패드 가로 밀기 = 좌우', () => {
  assert.deepEqual(wheelPan({ deltaY: 100 }), { x: 0, y: 100 });
  assert.deepEqual(wheelPan({ deltaY: 100, shiftKey: true }), { x: 100, y: 0 });
  assert.deepEqual(wheelPan({ deltaX: 80 }), { x: 80, y: 0 });
  assert.deepEqual(wheelPan({ deltaX: 80, deltaY: 0, shiftKey: true }), { x: 80, y: 0 }); // 브라우저가 이미 가로로 준 값(맥)은 그대로
  assert.deepEqual(wheelPan({ deltaX: 5, deltaY: 30 }), { x: 5, y: 30 });
});

test('줄·쪽 단위 휠은 px로', () => {
  assert.deepEqual(wheelPan({ deltaY: 3, deltaMode: 1 }), { x: 0, y: 48 });
  assert.deepEqual(wheelPan({ deltaY: 1, deltaMode: 2 }, 600), { x: 0, y: 600 });
  assert.deepEqual(wheelPan({ deltaY: 3, deltaMode: 1, shiftKey: true }), { x: 48, y: 0 });
});
