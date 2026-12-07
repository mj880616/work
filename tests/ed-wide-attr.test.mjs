// 글 폭 넘게 보기(이슈 3698): 블록 속성 wide는 사진·사진 묶음·표에만 남고, 사진 옆 글·묶음 안 사진·모르는 값은 버린다. 읽기 부품이 .ed-wide 클래스를 붙인다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanDoc} from '../app/ed-schema.mjs';

const para = {type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text: '가'}]};
const pic = (id, attrs = {}) => ({type: 'image', attrs: {src: `share:${id}`, alt: '', ...attrs}});
const cell = {type: 'table_cell', content: [para]};
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const top = (...content) => cleanDoc(ed1(...content)).doc.content;

test('사진·사진 묶음·표의 wide는 true일 때만 남는다', () => {
  const out = top(pic('a', {wide: true}), pic('b', {wide: 'yes'}), {type: 'photo_row', attrs: {wide: true}, content: [pic('c'), pic('d')]}, {type: 'table', attrs: {wide: true}, content: [{type: 'table_row', content: [cell]}]}, {type: 'table', content: [{type: 'table_row', content: [cell]}]});
  assert.equal(out[0].attrs.wide, true);
  assert.equal(out[1].attrs.wide, undefined);
  assert.equal(out[2].attrs.wide, true);
  assert.equal(out[3].attrs.wide, true);
  assert.equal(out[4].attrs, undefined);
});

test('사진 옆 글(wrap)·묶음 안 사진의 wide는 버린다, 위아래 묶음의 칸 크기(tile)와 같이 남는다', () => {
  const out = top(pic('a', {wrap: 'left', wide: true}),
    {type: 'photo_row', attrs: {wide: true}, content: [pic('b', {wide: true}), pic('c', {wide: true})]},
    {type: 'photo_row', attrs: {wide: true, tile: 300}, content: [pic('d', {row: 0}), pic('e', {row: 1})]});
  assert.equal(out[0].attrs.wide, undefined);
  assert.deepEqual(out[1].attrs, {wide: true});
  assert.ok(out[1].content.every(k => k.attrs.wide === undefined));
  assert.deepEqual(out[2].attrs, {tile: 300, wide: true});
});

test('코드·글에는 wide가 남지 않는다', () => {
  const out = top({type: 'code_block', attrs: {wide: true}, content: [{type: 'text', text: 'a'}]}, {...para, attrs: {style: 'body2', wide: true}});
  assert.equal(out[0].attrs, undefined);
  assert.equal(out[1].attrs.wide, undefined);
});
