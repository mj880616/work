// BOARD-다시실행(2026-11-28 사용자 결정 "없으면 만들고 ctrl + y로 해"): 공용 되돌리기 기록의 다시 실행 칸.
// Ctrl+Y·Ctrl+Shift+Z(맥 ⌘⇧Z) = 방금 되돌린 일을 다시, 다시 한 일은 또 되돌릴 수 있고, 새 일이 오면 다시 실행 칸은 빈다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {recordUndo, clearUndo, undoLast, redoLast, undoLabels, redoLabels, isUndoKey, isRedoKey, redoResultLine} from '../app/small-notice.js';

test('다시 실행 키: Ctrl+Y·⌘Y·Ctrl+Shift+Z·⌘⇧Z — Ctrl+Z·Alt 섞인 키는 아님', () => {
  const k = (key, o = {}) => ({key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o});
  assert.equal(isRedoKey(k('y', {ctrlKey: true})), true);
  assert.equal(isRedoKey(k('Y', {metaKey: true})), true);
  assert.equal(isRedoKey(k('Z', {ctrlKey: true, shiftKey: true})), true);
  assert.equal(isRedoKey(k('z', {metaKey: true, shiftKey: true})), true);
  assert.equal(isRedoKey(k('z', {ctrlKey: true})), false);
  assert.equal(isRedoKey(k('y')), false);
  assert.equal(isRedoKey(k('y', {ctrlKey: true, altKey: true})), false);
  assert.equal(isRedoKey(k('y', {ctrlKey: true, shiftKey: true})), false);
  assert.equal(isUndoKey(k('z', {ctrlKey: true, shiftKey: true})), false); // 되돌리기와 겹치지 않음
});

test('되돌린 일만 다시 실행 칸에 오르고, 다시 하면 되돌리기 칸 맨 위로 돌아온다(같은 undo·redo)', async () => {
  clearUndo();
  const ran = [];
  recordUndo({label: '상자 만들기', undo: () => { ran.push('undo'); }, redo: () => { ran.push('redo'); }});
  assert.deepEqual(redoLabels(), []);
  assert.equal(await undoLast(), true);
  assert.deepEqual(undoLabels(), []); assert.deepEqual(redoLabels(), ['상자 만들기']);
  assert.equal(await redoLast(), true);
  assert.deepEqual(undoLabels(), ['상자 만들기']); assert.deepEqual(redoLabels(), []);
  assert.equal(await undoLast(), true); assert.equal(await redoLast(), true);
  assert.deepEqual(ran, ['undo', 'redo', 'undo', 'redo']);
  assert.equal(await redoLast(), false);
});

test('새 일을 하면 다시 실행 칸은 빈다', async () => {
  clearUndo();
  recordUndo({label: '가', undo: () => {}, redo: () => {}});
  await undoLast(); assert.deepEqual(redoLabels(), ['가']);
  recordUndo({label: '나', undo: () => {}, redo: () => {}});
  assert.deepEqual(redoLabels(), []);
  assert.equal(await redoLast(), false);
});

test('redo가 없는 기록·실패한 되돌리기는 다시 실행 칸에 오르지 않는다', async () => {
  clearUndo();
  recordUndo({label: '옛 기록', undo: () => {}});
  await undoLast(); assert.deepEqual(redoLabels(), []);
  recordUndo({label: '실패', undo: () => ({status: 'failed'}), redo: () => {}});
  await undoLast(); assert.deepEqual(redoLabels(), []);
  recordUndo({label: '바뀜', undo: () => ({status: 'stale'}), redo: () => {}});
  await undoLast(); assert.deepEqual(redoLabels(), []);
});

test('다시 하기가 실패하면 되돌리기 칸에 다시 올리지 않는다', async () => {
  clearUndo();
  recordUndo({label: '선 휘기', undo: () => {}, redo: () => ({status: 'failed'})});
  await undoLast(); await redoLast();
  assert.deepEqual(undoLabels(), []); assert.deepEqual(redoLabels(), []);
  assert.deepEqual(redoResultLine('선 휘기', true), {text: '다시 했어요: 선 휘기', error: false});
  assert.deepEqual(redoResultLine('선 휘기', {status: 'conflict'}), {text: '다른 곳에서 바뀌어 다시 하지 않았어요: 선 휘기', error: true});
});

test('undo·redo는 차례로: 되돌리기가 서버 답을 기다리는 동안 누른 다시 실행은 버리지 않고 끝난 뒤에 돈다', async () => {
  clearUndo();
  let release; const gate = new Promise(r => { release = r; });
  const ran = [];
  recordUndo({label: '옮기기', undo: async () => { await gate; ran.push('undo'); }, redo: () => { ran.push('redo'); }});
  const first = undoLast(), second = redoLast();
  await Promise.resolve(); assert.deepEqual(ran, []);
  release(); await first; await second;
  assert.deepEqual(ran, ['undo', 'redo']);
  assert.deepEqual(undoLabels(), ['옮기기']);
});
