// BOARD-자리바꾸기(요청 #3675): 칸 하나를 다른 칸 위에 놓으면 자리를 맞바꾸고 선도 맞바꿔 이어받는 계산(app/note-board-swap-model.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canSwap, swapPlan} from '../app/note-board-swap-model.mjs';

const card = (id, x, y, w = 200, h = 40) => ({id, card:true, rect:{x, y, w, h}, parent:null, own:true});
const box = (id, x, y, w = 80, h = 26, extra = {}) => ({id, card:false, rect:{x, y, w, h}, parent:null, parentCard:false, ord:null, side:null, pinned:false, own:true, ...extra});
const line = (id, from, to, extra = {}) => ({id, from_note:null, from_text:null, to_note:null, to_text:null, ...from, ...to, from_side:'right', to_side:'left', ...extra});
const byId = list => Object.fromEntries(list.map(it => [it.id, it.patch || it]));

test('카드 ↔ 카드: 가운데 맞춤으로 자리 맞바꿈(크기가 달라도), 선 끝 id 맞바꿈·변 그대로', () => {
  const a = card('A', 0, 0, 200, 40), b = card('B', 500, 300, 100, 100);
  const links = [line('l1', {from_note:'A'}, {to_note:'X'}), line('l2', {from_text:'T'}, {to_note:'B'}, {from_side:'bottom', to_side:'top'})];
  const plan = swapPlan(a, b, {links});
  const c = byId(plan.cards);
  // A 가운데(100,20) → B 가운데(550,350): A의 왼쪽 위 = 450,330. B 가운데 → (100,20): 50,-30.
  assert.deepEqual(c.A, {id:'A', x:450, y:330});
  assert.deepEqual(c.B, {id:'B', x:50, y:-30});
  assert.equal(plan.texts.length, 0);
  const l = byId(plan.links);
  assert.deepEqual(l.l1, {from_note:'B', from_text:null});
  assert.deepEqual(l.l2, {to_note:'A', to_text:null}); // 변(to_side)·꾸미기는 patch에 없어 그대로 이어받는다
});

test('상자 ↔ 카드(뿌리 상자): 자리·선, 아래 가지도 자리를 따라감(카드 아래 가지 ↔ 상자 아래 가지)', () => {
  const a = box('T', 10, 10), b = card('N', 400, 400);
  const kids = {T:['k1'], N:['k2']};
  const plan = swapPlan(a, b, {kidsOf:id => kids[id] || [], links:[line('l', {from_text:'T'}, {to_text:'Z'})]});
  const t = byId(plan.texts);
  assert.equal(t.T.parent_id, null); assert.equal(t.T.side, null);
  assert.equal(Math.round(t.T.x + 40), 500); assert.equal(Math.round(t.T.y + 13), 420); // 카드 가운데로
  assert.deepEqual(t.k1, {parent_id:'N', parent_card:true});
  assert.deepEqual(t.k2, {parent_id:'T', parent_card:false});
  assert.deepEqual(byId(plan.links).l, {from_note:'N', from_text:null});
});

test('가지 ↔ 가지: 부모·순서·쪽을 맞바꾸고 자동 배치 가지는 x·y를 보내지 않음', () => {
  const a = box('a', 0, 0, 80, 26, {parent:'r1', ord:0, side:1, own:false}), b = box('b', 300, 0, 80, 26, {parent:'r2', ord:2, side:-1, own:false});
  const plan = swapPlan(a, b, {kidsOf:id => ({a:['a1'], b:['b1', 'b2']})[id] || []});
  const t = byId(plan.texts);
  assert.deepEqual(t.a, {parent_id:'r2', parent_card:false, ord:2, side:-1, pinned:false});
  assert.deepEqual(t.b, {parent_id:'r1', parent_card:false, ord:0, side:1, pinned:false});
  assert.deepEqual(t.a1, {parent_id:'b', parent_card:false});
  assert.deepEqual(t.b1, {parent_id:'a', parent_card:false});
  assert.deepEqual(t.b2, {parent_id:'a', parent_card:false});
});

test('부모 ↔ 바로 아래 가지: 맞바꾼 id로 풀려 고리가 생기지 않음', () => {
  const r = box('r', 0, 0), k = box('k', 200, 0, 80, 26, {parent:'r', ord:0, side:1, own:false});
  const kids = {r:['k', 'k2'], k:['kk']};
  const plan = swapPlan(r, k, {kidsOf:id => kids[id] || []});
  const t = byId(plan.texts);
  assert.equal(t.k.parent_id, null); // 아래 가지였던 k가 뿌리 자리로
  assert.equal(t.r.parent_id, 'k');  // 뿌리였던 r은 k 아래(옛 k 자리)
  assert.deepEqual(t.k2, {parent_id:'k', parent_card:false});
  assert.deepEqual(t.kk, {parent_id:'r', parent_card:false});
  assert.equal(t.k.x, 200 + 0 - 200 + 0); // 뿌리 자리 가운데 맞춤(같은 크기면 옛 뿌리 자리)
  for (const [id, p] of Object.entries(t)) assert.notEqual(p.parent_id, id);
});

test('손으로 둔 가지 자리로 오면 pinned·x·y를 함께, 생각 지도 칸이 없는 서버(map false)면 x·y만', () => {
  const a = box('a', 0, 0), b = box('b', 500, 100, 80, 26, {parent:'r', ord:1, side:1, pinned:true, own:true});
  const t = byId(swapPlan(a, b).texts);
  assert.deepEqual(t.a, {parent_id:'r', parent_card:false, ord:1, side:1, pinned:true, x:500, y:100});
  assert.deepEqual(t.b, {parent_id:null, parent_card:false, side:null, pinned:false, x:0, y:0});
  const plain = byId(swapPlan(box('a', 0, 0), box('b', 100, 50), {map:false}).texts);
  assert.deepEqual(plain.a, {x:100, y:50}); assert.deepEqual(plain.b, {x:0, y:0});
});

test('선: A↔B 사이 선은 방향이 뒤집혀 같은 자리, 겹치는 짝(X→A·X→B, A→B·B→A)은 그대로 둠', () => {
  const a = card('A', 0, 0), b = card('B', 400, 0);
  const one = swapPlan(a, b, {links:[line('ab', {from_note:'A'}, {to_note:'B'})]});
  assert.deepEqual(byId(one.links).ab, {from_note:'B', from_text:null, to_note:'A', to_text:null});
  const pair = swapPlan(a, b, {links:[line('xa', {from_note:'X'}, {to_note:'A'}), line('xb', {from_note:'X'}, {to_note:'B'}), line('ab', {from_note:'A'}, {to_note:'B'}), line('ba', {from_note:'B'}, {to_note:'A'}), line('p', {from_x:1, from_y:2}, {to_note:'A'})]});
  assert.deepEqual(pair.links.map(l => l.id), ['p']); // 점 끝 선은 그대로 맞바꿈
  assert.deepEqual(byId(pair.links).p, {to_note:'B', to_text:null});
});

test('canSwap: 가지 상자 ↔ 카드는 안 바꿈, 가지를 다시 다는데 서버 칸이 없으면 안 바꿈, 같은 칸 안 바꿈', () => {
  assert.equal(canSwap(card('A', 0, 0), card('B', 9, 9)), true);
  assert.equal(canSwap(card('A', 0, 0), card('A', 0, 0)), false);
  assert.equal(canSwap(box('t', 0, 0, 80, 26, {parent:'r'}), card('B', 9, 9)), false);
  assert.equal(canSwap(card('B', 9, 9), box('t', 0, 0, 80, 26, {parent:'r'})), false);
  assert.equal(canSwap(box('t', 0, 0), card('B', 9, 9)), true);
  assert.equal(canSwap(box('a', 0, 0, 80, 26, {parent:'r'}), box('b', 9, 9), {canMap:false}), false);
  assert.equal(canSwap(card('A', 0, 0), card('B', 9, 9), {canMap:false, kidsOf:id => (id === 'A' ? ['k'] : [])}), false);
  assert.equal(canSwap(box('a', 0, 0), box('b', 9, 9), {canMap:false}), true);
  assert.equal(canSwap(null, card('B', 0, 0)), false);
});
