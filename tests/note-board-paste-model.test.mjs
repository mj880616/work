// S71-49 NOTE-보드붙여넣기: 붙여넣은 글자 다듬기와 붙일 자리(app/note-board-paste-model.mjs). 글은 지어낸 것.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pastedText, pastePlace, nextPastePlace, PASTE_STEP } from '../app/note-board-paste-model.mjs';
import { TEXT_MAX } from '../app/note-board-links-model.mjs';

test('글자: 줄바꿈은 그대로(CRLF → LF), 탭은 빈칸, 제어 문자는 빼고 앞뒤 빈 줄은 지운다', () => {
  assert.deepEqual(pastedText('\r\n  첫 줄\r\n둘째\t줄\u0007  \n\n'), { body: '첫 줄\n둘째 줄', cut: false });
  assert.deepEqual(pastedText('가\n\n나'), { body: '가\n\n나', cut: false });
  assert.equal(pastedText(''), null);
  assert.equal(pastedText(' \n\t\n'), null);
  assert.equal(pastedText(null), null);
});

test('글자: 칸 한도(TEXT_MAX자)를 넘으면 앞부분만, cut 표시(글자 단위 — 한글·그림 문자도 한 자)', () => {
  const long = pastedText('가'.repeat(TEXT_MAX + 50));
  assert.equal([...long.body].length, TEXT_MAX); assert.equal(long.cut, true);
  const emoji = pastedText('😀'.repeat(TEXT_MAX + 1));
  assert.equal([...emoji.body].length, TEXT_MAX); assert.equal(emoji.cut, true);
  assert.equal(pastedText('가'.repeat(TEXT_MAX)).cut, false);
});

test('붙일 자리: 누른 자리가 보이는 판 안이면 그 자리, 밖이거나 없으면 null(→ 판 가운데)', () => {
  const area = { x: 100, y: 50, w: 800, h: 600 };
  assert.deepEqual(pastePlace({ x: 300, y: 200 }, area), { x: 300, y: 200 });
  assert.equal(pastePlace({ x: 50, y: 200 }, area), null);
  assert.equal(pastePlace({ x: 300, y: 700 }, area), null);
  assert.equal(pastePlace(null, area), null);
  assert.equal(pastePlace({ x: NaN, y: 1 }, area), null);
  assert.deepEqual(nextPastePlace({ x: 10, y: 20 }), { x: 10 + PASTE_STEP, y: 20 + PASTE_STEP });
});

// BOARD-키지우기·복붙: 고른 상자와 그 아래 가지를 클립보드 자료로, 다시 읽을 때는 아는 칸만·서버 범위만.
import { copyBoxes, readClip, clipOrigin, placeClip } from '../app/note-board-paste-model.mjs';
import { buildTree, nodeShape } from '../app/note-board-mindmap-model.mjs';
const node = (id, body, row = {}) => nodeShape({ id, board_id: 'b1', body, x: row.x ?? 0, y: row.y ?? 0 }, row);
const NODES = [node('A', '위 상자', { x: 100, y: 200, color: 3, font: 3, shape: 'rect', stroke: 2 }), node('B', '아래 가지', { parent_id: 'A', ord: 1 }), node('C', '손자', { parent_id: 'B' }), node('D', '딴 상자', { x: 500, y: 60 })];
const byId = new Map(NODES.map(n => [n.id, n])), tree = buildTree(NODES);
const rects = new Map([['A', { x: 100, y: 200 }], ['B', { x: 300, y: 210 }], ['D', { x: 500, y: 60 }]]);

test('복사: 고른 상자 + 아래 가지째(부모가 앞 줄), 고른 가지가 고른 위 상자 아래면 한 번만, 보통 글자는 상자 글', () => {
  const clip = copyBoxes({ ids: ['B', 'A'], tree, byId, rectOf: id => rects.get(id), board: 'b1', seed: 0.123456 });
  assert.equal(clip.data.items.length, 3);
  assert.deepEqual(clip.data.items.map(it => [it.body, it.p]), [['위 상자', null], ['아래 가지', 0], ['손자', 1]]);
  assert.equal(clip.text, '위 상자\n아래 가지\n손자');
  assert.equal(clip.data.board, 'b1');
  assert.deepEqual([clip.data.items[0].color, clip.data.items[0].font, clip.data.items[0].shape, clip.data.items[0].stroke], [3, 3, 'rect', 2]);
});
test('복사: 가지만 고르면 그 가지가 지금 보이는 자리의 혼자 선 상자(뿌리)로', () => {
  const clip = copyBoxes({ ids: ['B'], tree, byId, rectOf: id => rects.get(id) });
  assert.deepEqual(clip.data.items[0], { ...clip.data.items[0], p: null, x: 300, y: 210, side: null, pinned: false });
  assert.equal(copyBoxes({ ids: ['없음'], tree, byId }), null);
});
test('읽기: 같은 모양이면 그대로, 모양이 다르거나 부모 번호·글이 틀리면 통째로 받지 않는다', () => {
  const clip = copyBoxes({ ids: ['A', 'D'], tree, byId, rectOf: id => rects.get(id), board: 'b1' });
  const got = readClip(JSON.stringify(clip.data));
  assert.equal(got.items.length, 4);
  assert.deepEqual(got.items.map(it => it.p), [null, 0, 1, null]);
  assert.equal(readClip('글자'), null);
  assert.equal(readClip(JSON.stringify({ v: 'other', items: [] })), null);
  assert.equal(readClip(JSON.stringify({ ...clip.data, items: [{ p: 0, body: '자기 부모' }] })), null);
  assert.equal(readClip(JSON.stringify({ ...clip.data, items: [{ p: null, body: '벨\u0007' }] })), null);
  assert.equal(readClip(JSON.stringify({ ...clip.data, items: [{ p: null, body: '' }] })), null);
  const odd = readClip(JSON.stringify({ ...clip.data, items: [{ p: null, body: '칸', x: -5, y: 1e9, color: 99, font: 9, shape: '<b>', workspace_id: 'x', id: 'x' }] }));
  assert.deepEqual([odd.items[0].x, odd.items[0].y, odd.items[0].color, odd.items[0].font, odd.items[0].shape], [0, 100000, undefined, 2, 'round']);
  assert.equal('workspace_id' in odd.items[0] || 'id' in odd.items[0], false);
});
test('붙일 자리: 맨 위 상자들의 왼쪽 위를 그 자리로, 모두 같은 만큼 옮김', () => {
  const items = [{ p: null, x: 100, y: 200 }, { p: 0, x: 0, y: 0 }, { p: null, x: 500, y: 60 }];
  assert.deepEqual(clipOrigin(items), { x: 100, y: 60 });
  assert.deepEqual(placeClip(items, { x: 124, y: 84 }).map(it => [it.x, it.y]), [[124, 224], [24, 24], [524, 84]]);
});
