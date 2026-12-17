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
  assert.equal(readClip(JSON.stringify({ ...clip.data, items: [{ p: null, body: '' }] }))?.items[0].body, ''); // BOARD-빈상자: 빈 상자도 복사
  assert.equal(readClip(JSON.stringify({ ...clip.data, items: [{ p: null, body: '  ' }] })), null);
  const odd = readClip(JSON.stringify({ ...clip.data, items: [{ p: null, body: '칸', x: -5, y: 1e9, color: 99, font: 9, shape: '<b>', workspace_id: 'x', id: 'x' }] }));
  assert.deepEqual([odd.items[0].x, odd.items[0].y, odd.items[0].color, odd.items[0].font, odd.items[0].shape], [-5, 1000000, undefined, 2, 'round']);
  assert.equal('workspace_id' in odd.items[0] || 'id' in odd.items[0], false);
});
test('붙일 자리: 맨 위 상자들의 왼쪽 위를 그 자리로, 모두 같은 만큼 옮김', () => {
  const items = [{ p: null, x: 100, y: 200 }, { p: 0, x: 0, y: 0 }, { p: null, x: 500, y: 60 }];
  assert.deepEqual(clipOrigin(items), { x: 100, y: 60 });
  assert.deepEqual(placeClip(items, { x: 124, y: 84 }).map(it => [it.x, it.y]), [[124, 224], [24, 24], [524, 84]]);
});

// BOARD-복붙 넓힘(사용자 2026-11-28 21:27·21:28): 카드(같은 노트를 한 번 더 놓을 자리만)·선(고른 칸끼리·점 끝)도 함께.
import { placeAll } from '../app/note-board-paste-model.mjs';
import { cardNode } from '../app/note-board-mindmap-model.mjs';
const CARDS = [{ id: 'n1', place: { x: 40, y: 640, r: 1, z: 3, w: 160 } }];
const LINKS = [
  { id: 'L1', board_id: 'b1', from_text: 'A', to_note: 'n1', from_note: null, to_text: null, shape: 'elbow', dash: 'dashed', ends: 'both' },
  { id: 'L2', board_id: 'b1', from_text: 'A', to_text: 'D', from_note: null, to_note: null, shape: 'line' },
  { id: 'L3', board_id: 'b1', from_x: 10, from_y: 20, to_x: 90, to_y: 20, shape: 'line', color: 3, width: 4 },
  { id: 'L4', board_id: 'b1', from_x: 5, from_y: 5, to_text: 'A', shape: 'line' },
];
test('복사: 카드는 노트 id와 자리만, 선은 두 끝이 실린 칸·점인 것만(한쪽만 고른 선은 빼고, 두 끝이 점인 선은 고른 것만)', () => {
  const clip = copyBoxes({ ids: ['A'], cards: CARDS, links: LINKS, tree, byId, rectOf: id => rects.get(id), cardTitle: () => '가 노트' });
  assert.deepEqual(clip.data.cards, [{ n: 'n1', x: 40, y: 640, r: 1, z: 3, w: 160 }]);
  assert.deepEqual(clip.data.lines.map(l => [l.from, l.to]), [[{ t: 0 }, { c: 0 }], [{ x: 5, y: 5 }, { t: 0 }]]);
  assert.equal(clip.data.lines[0].shape, 'elbow');
  assert.equal(clip.text, '가 노트\n위 상자\n아래 가지\n손자');
  const one = copyBoxes({ lineIds: ['L3'], links: LINKS, tree, byId });
  assert.deepEqual(one.data.lines, [{ from: { x: 10, y: 20 }, to: { x: 90, y: 20 }, shape: 'line', color: 3, width: 4 }]);
  const lone = copyBoxes({ lineIds: ['L2'], links: LINKS, tree, byId });
  assert.deepEqual([lone.data, lone.skipped], [null, 1]); // 끝이 고른 것 밖인 고른 선
});
test('복사: 카드만 골라도 카드 아래 가지는 카드 번호를 단 뿌리로', () => {
  const nodes = [...NODES, node('K', '카드 가지', { parent_id: 'n1', parent_card: true })];
  const t2 = buildTree([...nodes, cardNode('n1', CARDS[0].place)]), b2 = new Map(nodes.map(n => [n.id, n]));
  assert.equal((t2.kids.get('n1') || []).length, 1);
  const clip = copyBoxes({ cards: CARDS, tree: t2, byId: b2 });
  assert.deepEqual(clip.data.items.map(it => [it.body, it.p, it.pc]), [['카드 가지', null, 0]]);
});
test('읽기: 카드·선도 다시 거른다(자리 범위·끝 번호·선 칸), 틀리면 통째로 받지 않음', () => {
  const clip = copyBoxes({ ids: ['A'], cards: CARDS, links: LINKS, tree, byId, rectOf: id => rects.get(id) });
  const got = readClip(JSON.stringify(clip.data));
  assert.deepEqual(got.cards, [{ n: 'n1', x: 40, y: 640, r: 1, z: 3, w: 160 }]);
  assert.equal(got.lines.length, 2);
  assert.equal(readClip(JSON.stringify({ ...clip.data, cards: [{ n: 'n1', x: -1000001, y: 0, r: 0, z: 0 }] })), null);
  assert.equal(readClip(JSON.stringify({ ...clip.data, cards: [{ n: 7, x: 1, y: 0, r: 0, z: 0 }] })), null);
  assert.equal(readClip(JSON.stringify({ ...clip.data, lines: [{ from: { t: 99 }, to: { c: 0 } }] })), null);
  assert.equal(readClip(JSON.stringify({ ...clip.data, lines: [{ from: { t: 0 }, to: { t: 0 } }] })), null); // 같은 칸끼리
  assert.equal(readClip(JSON.stringify({ ...clip.data, items: [{ p: null, pc: 5, body: '칸' }] })), null);
  const odd = readClip(JSON.stringify({ ...clip.data, lines: [{ from: { x: 1, y: 2 }, to: { x: 3, y: 4 }, shape: '<x>', color: 99, width: 50, board_id: 'x', from_note: 'zz' }] }));
  assert.deepEqual(odd.lines[0], { from: { x: 1, y: 2 }, to: { x: 3, y: 4 }, shape: 'line', dash: 'solid', ends: 'end' });
  const cardsOnly = readClip(JSON.stringify({ v: clip.data.v, c: 'k', items: [], cards: clip.data.cards, lines: [] }));
  assert.equal(cardsOnly.cards.length, 1);
});
test('붙일 자리: 상자·카드·점 끝 모두 같은 만큼(기준점 = 그 모두의 왼쪽 위)', () => {
  const clip = { items: [{ p: null, x: 100, y: 200 }], cards: [{ n: 'n1', x: 40, y: 640, r: 0, z: 0 }], lines: [{ from: { x: 30, y: 700 }, to: { t: 0 } }] };
  assert.deepEqual(clipOrigin(clip.items, clip), { x: 30, y: 200 });
  const got = placeAll(clip, { x: 130, y: 300 });
  assert.deepEqual([got.items[0].x, got.items[0].y, got.cards[0].x, got.cards[0].y, got.lines[0].from], [200, 300, 140, 740, { x: 130, y: 800 }]);
  assert.deepEqual(got.lines[0].to, { t: 0 });
});
test('붙일 자리: 큰 판(S71-52) — 음수·±1,000,000 자리도 그대로 옮기고 범위 밖은 끝에 맞춘다', () => {
  const clip = { items: [{ p: null, x: -500, y: -300 }], cards: [{ n: 'n1', x: -400, y: 100, r: 0, z: 0 }], lines: [{ from: { x: -900, y: 50 }, to: { t: 0 } }] };
  const got = placeAll(clip, { x: -1000, y: -2000 });
  assert.deepEqual([got.items[0].x, got.items[0].y], [-600, -2000]);
  assert.ok(got.cards[0].x < 0 && got.cards[0].y < 0 && got.lines[0].from.x < 0);
  const far = placeAll({ items: [{ p: null, x: 0, y: 0 }], cards: [], lines: [] }, { x: 5000000, y: -5000000 });
  assert.deepEqual([far.items[0].x, far.items[0].y], [1000000, -1000000]);
  const edge = readClip(JSON.stringify({ v: 'workon-board-1', c: 'k', items: [], cards: [], lines: [{ from: { x: -1000000, y: 1000000 }, to: { x: -5, y: 7 } }] }));
  assert.deepEqual(edge.lines[0].from, { x: -1000000, y: 1000000 });
  assert.equal(readClip(JSON.stringify({ v: 'workon-board-1', c: 'k', items: [], cards: [], lines: [{ from: { x: 1000001, y: 0 }, to: { x: 1, y: 1 } }] })), null);
});
