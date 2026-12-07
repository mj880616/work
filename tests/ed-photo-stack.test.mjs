// 사진 묶음 위아래 붙임(S87-03): 줄 번호(image.row)·칸 크기(photo_row.tile) 정리 규칙. DOM 없이 본다. 합성 데이터만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanDoc, stackLines, PHOTO_TILE_MIN, PHOTO_TILE_MAX, PHOTO_STACK_LINES} from '../app/ed-schema.mjs';

const im = (i, row) => ({type: 'image', attrs: {src: `share:p${i}`, alt: '', ...(row == null ? {} : {row})}});
const one = n => cleanDoc({v: 'ed1', doc: {type: 'doc', content: [n]}}).doc.content[0];
const rowsOf = n => n.content.map(c => c.attrs.row ?? null);

test('stackLines: 값이 바뀌는 곳마다 새 줄, 0부터 빈틈없이', () => {
  assert.deepEqual(stackLines([5, 5, 9, 9, 2]), [0, 0, 1, 1, 2]);
  assert.deepEqual(stackLines([null, null, 3]), [0, 0, 1]);
  assert.deepEqual(stackLines([]), []);
  assert.equal(PHOTO_STACK_LINES, 4);
});

test('줄 번호가 있으면 위아래 묶음: 줄 번호를 이어 다시 매기고 칸 크기를 지킨다', () => {
  const g = one({type: 'photo_row', attrs: {tile: 200}, content: [im(1, 5), im(2, 5), im(3, 9)]});
  assert.deepEqual(rowsOf(g), [0, 0, 1]);
  assert.equal(g.attrs.tile, 200);
});

test('줄 번호가 하나도 없으면 옛 한 줄 묶음: 칸 크기는 버린다', () => {
  const g = one({type: 'photo_row', attrs: {tile: 200}, content: [im(1), im(2)]});
  assert.deepEqual(rowsOf(g), [null, null]);
  assert.equal(g.attrs, undefined);
});

test('칸 크기는 최소~최대 안의 정수만, 밖이면 버린다', () => {
  const t = tile => one({type: 'photo_row', attrs: {tile}, content: [im(1, 0), im(2, 1)]}).attrs?.tile ?? null;
  assert.equal(t(PHOTO_TILE_MIN), PHOTO_TILE_MIN);
  assert.equal(t(PHOTO_TILE_MAX), PHOTO_TILE_MAX);
  assert.equal(t(PHOTO_TILE_MIN - 1), null);
  assert.equal(t(PHOTO_TILE_MAX + 1), null);
  assert.equal(t(150.5), null);
  assert.equal(t('150'), null);
});

test('묶음 밖 사진과 한 장만 남은 묶음에는 줄 번호가 없다', () => {
  assert.equal(one(im(1, 3)).attrs.row, undefined);
  const solo = one({type: 'photo_row', attrs: {tile: 150}, content: [im(1, 0)]});
  assert.equal(solo.type, 'image');
  assert.equal(solo.attrs.row, undefined);
});

test('일부 사진만 줄 번호가 있으면 없는 사진끼리 한 줄로 묶어 모두 줄 번호를 갖는다', () => {
  const g = one({type: 'photo_row', content: [im(1, 0), im(2), im(3), im(4, 7)]});
  assert.deepEqual(rowsOf(g), [0, 1, 1, 2]);
});

test('같은 정리를 두 번 해도 같다(멱등)', () => {
  const d = {v: 'ed1', doc: {type: 'doc', content: [{type: 'photo_row', attrs: {tile: 180}, content: [im(1, 4), im(2, 4), im(3, 8), im(4, 8), im(5, 8)]}]}};
  const once = cleanDoc(d);
  assert.deepEqual(cleanDoc(once), once);
});
