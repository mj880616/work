// BOARD-사진붙이기 ①(요청 #3673): 보드 사진 카드 위아래 붙이기(묶음) 계산(app/note-board-stack-model.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stackIdsOf, stackZone, stackPlan, pullPlan, closeGap, applyStack, stackFrame, newStackId, fitHeight, stackIdOk, STACK_EDGE} from '../app/note-board-stack-model.mjs';
import {placeShape, placeFields} from '../app/note-board-model.mjs';

const P = (x, y, w, h, extra = {}) => ({x, y, r:0, z:0, w, h, ...extra});
const places = obj => new Map(Object.entries(obj));
const seq = () => { let i = 0; return () => ((i++ * 7) % 36) / 36; };

test('자리 값 모양: 묶음 표시 stack은 s + 6~12자만 받고 저장 값에도 남는다', () => {
  assert.equal(placeShape({x:1, y:2, r:0, z:0, stack:'sabc1234'}).stack, 'sabc1234');
  assert.equal(placeShape({x:1, y:2, r:0, z:0, stack:'bad id'}).stack, undefined);
  assert.equal(placeShape({x:1, y:2, r:0, z:0, stack:'s1'}).stack, undefined);
  assert.equal(placeFields({x:1, y:2, r:0, z:0, stack:'sabc1234', saved:true}).stack, 'sabc1234');
  assert.ok(stackIdOk(newStackId(new Map(), seq())));
});

test('가장자리: 칸 높이의 1/4 위 = before, 아래 = after, 가운데·칸 밖 = null', () => {
  const r = {x:0, y:0, w:200, h:100};
  assert.equal(STACK_EDGE, 0.25);
  assert.equal(stackZone(r, {x:100, y:10}), 'before');
  assert.equal(stackZone(r, {x:100, y:25}), 'before');
  assert.equal(stackZone(r, {x:100, y:50}), null);
  assert.equal(stackZone(r, {x:100, y:90}), 'after');
  assert.equal(stackZone(r, {x:300, y:90}), null);
});

test('아래에 붙이기: 같은 폭, 높이는 사진 비율대로, 붙는 카드는 제자리·새 묶음 표시', () => {
  const pl = places({A:P(100, 100, 200, 100), B:P(500, 400, 100, 80)});
  const plan = stackPlan(pl, ['B'], 'A', 'after', {random:seq()});
  assert.ok(stackIdOk(plan.stack));
  assert.deepEqual(plan.order, ['A', 'B']);
  assert.deepEqual(plan.changes.get('A'), {x:100, y:100, w:200, h:100, stack:plan.stack});
  assert.deepEqual(plan.changes.get('B'), {x:100, y:200, w:200, h:160, stack:plan.stack}); // 100×80 → 폭 200이면 높이 160
});

test('위에 붙이기: 끄는 카드가 붙는 카드 바로 위에(붙는 카드는 제자리)', () => {
  const pl = places({A:P(100, 300, 200, 100), B:P(0, 0, 400, 200)});
  const plan = stackPlan(pl, ['B'], 'A', 'before', {random:seq()});
  assert.deepEqual(plan.order, ['B', 'A']);
  assert.deepEqual(plan.changes.get('B'), {x:100, y:200, w:200, h:100, stack:plan.stack});
  assert.equal(plan.changes.get('A').y, 300);
});

test('묶음 가운데에 끼우기: 그 아래 카드는 밀리고, 묶음 표시는 그대로 쓴다', () => {
  const s = 'sstack01';
  const pl = places({A:P(0, 0, 100, 50, {stack:s}), B:P(0, 50, 100, 50, {stack:s}), C:P(0, 100, 100, 50, {stack:s}), D:P(400, 400, 100, 100)});
  assert.deepEqual(stackIdsOf(pl, 'B'), ['A', 'B', 'C']);
  const plan = stackPlan(pl, ['D'], 'A', 'after');
  assert.equal(plan.stack, s);
  assert.deepEqual(plan.order, ['A', 'D', 'B', 'C']);
  assert.deepEqual([...plan.order].map(id => plan.changes.get(id).y), [0, 50, 150, 200]);
});

test('묶음째 붙이기와 일부만 끌어오기: 남은 묶음은 빈틈을 메우고 1장만 남으면 묶음 표시를 지운다', () => {
  const s = 'sstack02', t = 'sstack03';
  const pl = places({A:P(0, 0, 100, 50, {stack:s}), B:P(0, 50, 100, 50, {stack:s}), X:P(300, 0, 100, 40, {stack:t}), Y:P(300, 40, 100, 40, {stack:t})});
  const whole = stackPlan(pl, ['A', 'B'], 'Y', 'after');
  assert.deepEqual(whole.order, ['X', 'Y', 'A', 'B']);
  assert.equal(whole.changes.get('A').stack, t);
  const one = stackPlan(pl, ['A'], 'Y', 'after');
  assert.equal(one.changes.get('B').stack, null); // A가 빠져 B 혼자 → 묶음 아님
  assert.equal(one.changes.get('B').y, 0); // 묶음 맨 위 자리로
});

test('붙일 수 없음: 자기 자신·사진 아닌 카드·모르는 zone', () => {
  const pl = places({A:P(0, 0, 100, 50), B:P(0, 100, 100, 50)});
  assert.equal(stackPlan(pl, ['A'], 'A', 'after'), null);
  assert.equal(stackPlan(pl, ['A'], 'B', 'middle'), null);
  assert.equal(stackPlan(pl, ['A'], 'B', 'after', {isPhoto:id => id !== 'B'}), null);
});

test('한 장 빼기: 뺀 사진은 크기 그대로 묶음 표시 없이, 남은 사진은 빈틈 없이', () => {
  const s = 'sstack04';
  const pl = places({A:P(0, 0, 100, 50, {stack:s}), B:P(0, 50, 100, 60, {stack:s}), C:P(0, 110, 100, 40, {stack:s})});
  const plan = pullPlan(pl, 'B');
  assert.deepEqual(plan.get('B'), {x:124, y:50, w:100, h:60, stack:null}); // 묶음 오른쪽 옆
  assert.deepEqual(plan.get('A'), {x:0, y:0, w:100, h:50, stack:s});
  assert.deepEqual(plan.get('C'), {x:0, y:50, w:100, h:40, stack:s});
  assert.deepEqual(pullPlan(pl, 'A', {to:{x:500, y:600}}).get('A'), {x:500, y:600, w:100, h:50, stack:null});
  assert.equal(pullPlan(places({Z:P(0, 0, 10, 10)}), 'Z'), null);
});

test('묶음 판정: 1장뿐인 표시·사진 아닌 카드는 묶음이 아니다, 테두리·입히기', () => {
  const s = 'sstack05';
  const pl = places({A:P(0, 0, 100, 50, {stack:s}), B:P(0, 50, 100, 50, {stack:s})});
  assert.deepEqual(stackIdsOf(pl, 'A', id => id === 'A'), ['A']);
  assert.deepEqual(stackFrame(pl, 'A'), {x:0, y:0, w:100, h:100});
  assert.equal(stackFrame(places({A:P(0, 0, 100, 50, {stack:s})}), 'A'), null);
  assert.equal(applyStack({x:0, y:0, r:0, z:0, stack:s}, {stack:null}).stack, undefined);
  assert.equal(fitHeight({w:100, h:1000}, 600), 1200); // 높이 범위 안으로
  assert.deepEqual(closeGap(pl, ['A', 'B'], ['A', 'B']), new Map());
});

// ---- ② 크기(사진 비율 유지·묶음 함께) ----
import {photoHandles, ratioResize, stackResize, PHOTO_HANDLES} from '../app/note-board-stack-model.mjs';
const LIM = {wMin:60, wMax:600, hMin:30, hMax:1200};

test('손잡이: 사진 아님 = 8개, 혼자 사진 = 네 모서리, 묶음 = 맨 아래 사진 오른쪽 아래 하나', () => {
  const s = 'sstack10', all = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const pl = places({A:P(0, 0, 100, 50, {stack:s}), B:P(0, 50, 100, 50, {stack:s}), C:P(300, 0, 100, 100), N:P(0, 400, 200, 40)});
  const photo = id => id !== 'N';
  assert.deepEqual(photoHandles(pl, 'N', photo, all), all);
  assert.deepEqual(photoHandles(pl, 'C', photo, all), PHOTO_HANDLES);
  assert.deepEqual(photoHandles(pl, 'A', photo, all), []);
  assert.deepEqual(photoHandles(pl, 'B', photo, all), ['se']);
});

test('비율 그대로 크기: 더 많이 끈 쪽을 따르고 반대 모서리는 제자리, 범위 안', () => {
  const start = {x:100, y:100, w:200, h:100};
  assert.deepEqual(ratioResize(start, 'se', 100, 0, LIM), {x:100, y:100, w:300, h:150});
  assert.deepEqual(ratioResize(start, 'se', 10, 100, LIM), {x:100, y:100, w:400, h:200}); // 세로로 더 많이
  assert.deepEqual(ratioResize(start, 'nw', 100, 0, LIM), {x:200, y:150, w:100, h:50}); // 오른쪽 아래 고정
  assert.deepEqual(ratioResize(start, 'se', -1000, 0, LIM), {x:100, y:100, w:60, h:30}); // 최소(비율 유지)
  assert.deepEqual(ratioResize(start, 'se', 5000, 0, LIM), {x:100, y:100, w:600, h:300}); // 최대 폭
});

test('묶음 크기: 모두 같은 새 폭, 높이는 각 비율, 맨 위 왼쪽 제자리, 빈틈 없음', () => {
  const s = 'sstack11';
  const pl = places({A:P(10, 20, 200, 100, {stack:s}), B:P(10, 120, 200, 200, {stack:s})});
  const ch = stackResize(pl, ['A', 'B'], 100, 0, LIM);
  assert.deepEqual(ch.get('A'), {x:10, y:20, w:300, h:150, stack:s});
  assert.deepEqual(ch.get('B'), {x:10, y:170, w:300, h:300, stack:s});
  // 어느 사진도 높이 1200을 넘지 않게 폭이 멈춘다(B: 높이 = 폭).
  const big = stackResize(pl, ['A', 'B'], 5000, 0, LIM);
  assert.equal(big.get('A').w, 600); assert.equal(big.get('B').h, 600);
  const tall = places({A:P(0, 0, 100, 400, {stack:s}), B:P(0, 400, 100, 50, {stack:s})});
  assert.equal(stackResize(tall, ['A', 'B'], 5000, 0, LIM).get('A').h, 1200); // 4배 비율 → 폭 300에서 멈춤
});

// ---- ③ 자르기(원본 그대로, 자른 자리만) ----
import {cropPlan} from '../app/note-board-stack-model.mjs';
import {cropOk, rectToCrop, cropToRect, sameCrop} from '../app/note-image-crop-model.mjs';

test('자른 자리 비율: 꽉 찬 틀 = null, 비율 4자리, 되돌리면 같은 틀, 모양 검사', () => {
  assert.equal(rectToCrop({x:0, y:0, w:400, h:200}, 400, 200), null);
  assert.deepEqual(rectToCrop({x:100, y:0, w:200, h:200}, 400, 200), {x:0.25, y:0, w:0.5, h:1});
  assert.deepEqual(cropToRect({x:0.25, y:0, w:0.5, h:1}, 400, 200), {x:100, y:0, w:200, h:200});
  assert.deepEqual(cropToRect(null, 400, 200), {x:0, y:0, w:400, h:200});
  assert.equal(cropOk({x:0.5, y:0, w:0.6, h:1}), false); // 사진 밖
  assert.equal(cropOk({x:0, y:0, w:0, h:1}), false);
  assert.ok(sameCrop(null, undefined)); assert.ok(!sameCrop(null, {x:0, y:0, w:0.5, h:0.5}));
  // 카드 자리 값에 저장·검사
  assert.deepEqual(placeShape({x:1, y:2, r:0, z:0, crop:{x:0.25, y:0, w:0.5, h:1}}).crop, {x:0.25, y:0, w:0.5, h:1});
  assert.equal(placeShape({x:1, y:2, r:0, z:0, crop:{x:2, y:0, w:0.5, h:1}}).crop, undefined);
  assert.deepEqual(placeFields({x:1, y:2, r:0, z:0, crop:{x:0.25, y:0, w:0.5, h:1}}).crop, {x:0.25, y:0, w:0.5, h:1});
  assert.equal(applyStack({x:0, y:0, r:0, z:0, crop:{x:0.25, y:0, w:0.5, h:1}}, {crop:null}).crop, undefined);
});

test('자르기 뒤 크기: 폭 그대로 높이만, 묶음 안이면 아래 사진이 따라 내려간다', () => {
  const s = 'sstack12', c = {x:0.25, y:0, w:0.5, h:1};
  const one = cropPlan(places({A:P(10, 20, 200, 100)}), 'A', c, 1);
  assert.deepEqual(one.get('A'), {x:10, y:20, w:200, h:200, crop:c});
  const pl = places({A:P(0, 0, 200, 100, {stack:s}), B:P(0, 100, 200, 50, {stack:s})});
  const st = cropPlan(pl, 'A', c, 1);
  assert.deepEqual(st.get('A'), {x:0, y:0, w:200, h:200, stack:s, crop:c});
  assert.deepEqual(st.get('B'), {x:0, y:200, w:200, h:50, stack:s});
  assert.equal(cropPlan(pl, 'A', null, 4).get('A').crop, null); // 원래대로
});
