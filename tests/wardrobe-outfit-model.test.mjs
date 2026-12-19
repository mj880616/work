// 옷장 코디 계산(app/wardrobe-outfit-model.mjs) — 화면 없는 시험. 자료는 모두 가짜.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../app/wardrobe-outfit-model.mjs';
import {templateDef} from '../app/note-props-model.mjs';

const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [KNIT, SHIRT, PANTS, COAT, SHOES, BAG] = [1, 2, 3, 4, 5, 6].map(U), DAY = '2026-12-01';
const ids = rows => rows.map(r => [r.note_id, r.layer]);
const set = list => list.reduce((rows, [id, kind]) => m.addCloth(rows, id, kind), []);

test('저장 모양: 모르는 층·같은 옷 두 번·이상한 값·12벌 넘는 줄은 빠지고 설계 4-2 칸만 남는다', () => {
  const got = m.cleanOutfit([{note_id: COAT, layer: 'outer', order: 0, dx: 999, dy: 'x', hidden: 1, extra: '<img>'}, {note_id: PANTS, layer: 'bottom', tuck: true}, {note_id: PANTS, layer: 'acc'}, {note_id: 'x', layer: 'acc'}, {note_id: KNIT, layer: 'hat'}, null]);
  assert.deepEqual(got, [{note_id: PANTS, layer: 'bottom', order: 0, dx: 0, dy: 0, hidden: false, tuck: true}, {note_id: COAT, layer: 'outer', order: 0, dx: 90, dy: 0, hidden: false, tuck: false}]);
  assert.equal(m.cleanOutfit(Array.from({length: 30}, (_, i) => ({note_id: U(i + 10), layer: 'acc'}))).length, m.LAYERS_MAX); assert.deepEqual(m.cleanOutfit('x'), []);
});
test('겹치는 차례: 하의 → 안쪽 → 바깥 → 겉옷 → 신발 → 소품, 넣어 입기면 하의가 안쪽 상의 위, 뺀 옷은 안 그림, ⇅는 두 벌 자리만 바꿈', () => {
  const rows = set([[COAT, '겉옷'], [SHIRT, '상의'], [BAG, '소품'], [KNIT, '니트'], [SHOES, '신발'], [PANTS, '하의']]);
  assert.deepEqual(ids(m.drawOrder(rows)), [[PANTS, 'bottom'], [SHIRT, 'top_in'], [KNIT, 'top_out'], [COAT, 'outer'], [SHOES, 'shoes'], [BAG, 'acc']]);
  assert.deepEqual(m.drawOrder(m.toggleTuck(rows)).map(r => r.note_id), [SHIRT, PANTS, KNIT, COAT, SHOES, BAG]); assert.equal(m.drawOrder(m.toggleHidden(rows, COAT)).length, 5);
  const chips = m.chipRows(rows); assert.deepEqual(chips.map(r => r.note_id), [COAT, KNIT, SHIRT, PANTS, SHOES, BAG]); assert.deepEqual(chips.map(r => r.swap), [null, SHIRT, null, null, null, null]);
  const turned = m.swapOrder(m.toggleHidden(rows, KNIT), KNIT, SHIRT); assert.equal(turned.find(r => r.note_id === KNIT).layer, 'top_in'); assert.equal(turned.find(r => r.note_id === KNIT).hidden, true);
  assert.equal(m.layerName('top_in', set([[SHIRT, '상의']])), '상의'); assert.equal(m.layerName('top_in', rows), '안쪽 상의');
  assert.equal(m.swapCloth(rows, KNIT, SHIRT), rows); assert.equal(m.swapCloth(rows, KNIT, U(9)).find(r => r.layer === 'top_out').note_id, U(9));
});
test('새 코디에서 누르기: 하의는 한 벌로 바뀌고 상의는 두 벌까지, 다시 누르면 빠짐', () => {
  let rows = m.pickCloth([], PANTS, '하의'); rows = m.pickCloth(rows, U(30), '하의'); assert.deepEqual(ids(rows), [[U(30), 'bottom']]);
  for (const id of [SHIRT, KNIT, U(31)]) rows = m.pickCloth(rows, id, '상의'); assert.deepEqual(ids(rows), [[U(30), 'bottom'], [SHIRT, 'top_in'], [U(31), 'top_out']]);
  assert.deepEqual(ids(m.pickCloth(rows, SHIRT, '상의')), [[U(30), 'bottom'], [U(31), 'top_out']]);
});
test('자리: 그림 속 옷 크기가 달라도 목선·길이가 같고, 총장이 있으면 길이를 따르며, 사람이 맞춘 값은 범위 안에서만', () => {
  const at = (box, more) => { const p = m.placeGarment({layer: 'top_in', box, ...more}); return {top: p.top + box.y * p.height, h: box.h * p.height, mid: p.left + (box.x + box.w / 2) * p.width}; };
  const big = {x: .1, y: .1, w: .8, h: .8, ratio: 1}, small = {x: .3, y: .25, w: .4, h: .4, ratio: 1};
  for (const b of [big, small]) { const p = at(b); assert.ok(Math.abs(p.top - 40) < .01 && Math.abs(p.mid - 90) < .01 && Math.abs(p.h - at(big).h) < .01); }
  assert.ok(at(big, {length: 80}).h > at(big, {length: 60}).h); assert.equal(at(big, {length: 900}).h, at(big, {length: 100}).h);
  const moved = at(big, {place: {x: 5, y: -3, k: 1.1}}); assert.ok(Math.abs(moved.top - 37) < .01 && Math.abs(moved.mid - 95) < .01 && Math.abs(moved.h / at(big).h - 1.1) < .001);
  assert.deepEqual(m.cleanPlace({x: 9999, y: NaN, k: 50}), {x: m.PLACE.x, y: 0, k: m.PLACE.max}); assert.equal(m.cleanPlace({x: 0, y: 0, k: 1}), null); assert.equal(m.cleanPlace('x'), null);
  const alpha = new Uint8Array(100); for (const i of [23, 24, 33, 34]) alpha[i] = 255; assert.deepEqual(m.opaqueBox(alpha, 10), {x: .3, y: .2, w: .2, h: .2, ratio: 1}); assert.equal(m.opaqueBox(new Uint8Array(100), 10).w, 1);
});
test('입은 날: 코디가 적은 날만 코디에서 빠지고, 따로 적은 날과 다른 코디가 적은 날은 남는다', () => {
  const a = U(50), b = U(51), own = {worn: [DAY]};
  assert.equal(m.putWorn(own, DAY, true, a), null); assert.equal(m.putWorn(own, DAY, false, a), null);
  const one = m.putWorn({}, DAY, true, a); assert.deepEqual(one, {worn: [DAY], worn_by: {[DAY]: [a]}}); const two = m.putWorn(one, DAY, true, b); assert.deepEqual(two.worn_by[DAY], [a, b]);
  assert.deepEqual(m.putWorn(two, DAY, false, a), {worn: [DAY], worn_by: {[DAY]: [b]}}); assert.deepEqual(m.putWorn(one, DAY, false, a), {worn: [], worn_by: {}});
  assert.deepEqual(m.putWorn(two, DAY, false), {worn: [], worn_by: {}}); assert.equal(m.putWorn({}, 'x', true), null);
  assert.deepEqual(m.restoreDay({worn: ['2026-12-02'], worn_by: {}}, DAY, two), {worn: [DAY, '2026-12-02'], worn_by: {[DAY]: [a, b]}});
});

const HEAD = ['이름', '계절', '겉옷', '바깥 상의', '안쪽 상의', '하의', '신발', '소품', '이유'], CODES = new Map([['J-01', COAT], ['K-01', KNIT], ['K-02', SHIRT], ['P-01', PANTS]]);
const defs = templateDef(null, 'wardrobe'), row = (over = {}) => m.readOutfits([HEAD, HEAD.map(h => ({'이름': '가을 출근', '계절': '가을, 겨울', '겉옷': 'j-01', '바깥 상의': 'K-01', '하의': 'P-01', '이유': '차분한 색끼리', ...over})[h] ?? '')])[0];
const noteOf = got => ({id: U(99), title: got.title, props: got.props, raw_text: got.why, doc: null, metadata: {wardrobe: {outfit: got.outfit, sheet: got.sheet}}});
test('코디 탭 읽기: 제목은 이름으로, 이름 없는 줄·같은 이름은 건너뜀, 탭이 없거나 비면 빈 목록, 길이·개수 상한', () => {
  for (const none of [undefined, null, [], [[]], [HEAD], [['다른 제목'], ['x']], 'x']) assert.deepEqual(m.readOutfits(none), []);
  const got = m.readOutfits([['이유', '이름(한글)', '하의'], ['<img src=x>', ' 가을  출근 ', 'p-01, P-01，B-2'], ['', '가을 출근', 'X'], ['x', '', 'X'], ['가'.repeat(900), '나'.repeat(300), '1,2,3,4,5,6,7']]);
  assert.deepEqual(got[0], {key: '가을 출근', name: '가을 출근', season: undefined, why: '<img src=x>', slots: {bottom: ['P-01', 'B-2']}});
  assert.deepEqual([got.length, got[1].name.length, got[1].why.length, got[1].slots.bottom.length], [2, m.OUTFIT_NAME_MAX, m.WHY_MAX, 5]);
  assert.equal(m.readOutfits([HEAD, ...Array.from({length: 300}, (_, i) => ['코디' + i])]).length, m.OUTFIT_ROWS_MAX);
});
test('시트 반영: 두 번 읽어도 그대로, 사람이 바꾼 층·계절·글은 지키고 나머지는 따라가며, 모르는 코드는 그 자리만 비움', () => {
  const made = m.mergeOutfit(null, row({'신발': 'S-99'}), CODES, defs); assert.deepEqual(ids(made.outfit), [[PANTS, 'bottom'], [KNIT, 'top_out'], [COAT, 'outer']]); assert.equal(made.why, '차분한 색끼리');
  const note = JSON.parse(JSON.stringify(noteOf(made))); assert.equal(m.mergeOutfit(note, row({'신발': 'S-99'}), CODES, defs).same, true);
  const later = m.mergeOutfit(note, row({'신발': 'S-99'}), new Map([...CODES, ['S-99', SHOES]]), defs); assert.deepEqual(ids(later.outfit).at(-1), [SHOES, 'shoes']);
  // 겉옷을 사람이 뺌 + 글을 사람이 고침 → 시트가 둘 다 바꿔도 지킴, 바깥 상의는 따라감. 뺀 채 보기(hidden)는 남음.
  note.metadata.wardrobe.outfit = m.toggleHidden(m.dropCloth(note.metadata.wardrobe.outfit, COAT), PANTS); note.raw_text = '내 글';
  const next = m.mergeOutfit(note, row({'겉옷': 'K-02', '바깥 상의': 'K-02', '이유': '새 이유'}), CODES, defs);
  assert.deepEqual(ids(next.outfit), [[PANTS, 'bottom'], [SHIRT, 'top_out']]); assert.equal(next.why, '내 글'); assert.equal(next.outfit[0].hidden, true);
  // 칸은 그대로인데 옷이 휴지통에 있으면 자리를 남기고, 칸을 비우면 빠진다
  const base = noteOf(m.mergeOutfit(null, row(), CODES, defs)); assert.equal(m.mergeOutfit(base, row(), new Map([['P-01', PANTS], ['K-01', KNIT]]), defs).same, true);
  assert.deepEqual(ids(m.mergeOutfit(base, row({'겉옷': ''}), CODES, defs).outfit), [[PANTS, 'bottom'], [KNIT, 'top_out']]);
  assert.equal(m.mergeOutfit(null, row(), new Map(), defs).empty, true);
});
test('손으로 만든 같은 이름 코디: 이어지되 이미 넣은 층은 그대로, 빈 층만 채움. 이름은 늘 같은 노트 id', async () => {
  const mine = {id: U(98), title: '가을 출근', props: null, raw_text: '', metadata: {wardrobe: {outfit: set([[SHIRT, '상의'], [U(40), '하의']])}}};
  assert.deepEqual(m.planOutfits([row()], [mine]), [{item: row(), id: U(98)}]); assert.equal(m.planOutfits([row()], [mine, {...mine, id: U(97)}])[0].id, null);
  const got = m.mergeOutfit(mine, row({'안쪽 상의': 'K-01', '바깥 상의': ''}), CODES, defs); assert.deepEqual(ids(got.outfit), [[U(40), 'bottom'], [SHIRT, 'top_in'], [COAT, 'outer']]);
  const renamed = {...noteOf(got), id: U(96), title: '내 이름'}; assert.equal(m.planOutfits([row()], [renamed])[0].id, U(96));
  const id = await m.outfitId('w', 'r', '가을 출근'); assert.equal(id, await m.outfitId('w', 'r', m.outfitKey(' 가을   출근 '))); assert.notEqual(id, await m.outfitId('w', 'r', '겨울')); assert.match(m.outfitGone(id), /^OUTFIT:[0-9A-F]{12}$/);
});
