// S87-05: 올리는 중 사진 자리(image.wait)의 저장·채우기·한 장만 지우기. 합성 데이터만.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc} from '../app/ed-schema.mjs';
import {waitTokens, fillWaitPhotos} from '../app/ed-wait-model.mjs';

const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const wait = token => ({type: 'image', attrs: {src: null, wait: token}});
const photo = id => ({type: 'image', attrs: {src: 'drive:' + id}});
const value = content => ({v: 'ed1', doc: {type: 'doc', content}});

test('저장된 글은 사진 주소가 없는 자리의 올리는 중 표(wait)를 그대로 지킨다', () => {
  const saved = cleanDoc(value([para('위'), wait('tok1aaaa'), photo('p1')]));
  assert.deepEqual(waitTokens(saved), ['tok1aaaa']);
  assert.equal(saved.doc.content[1].attrs.src, null);
});
test('주소가 이미 있는 사진의 표는 버리고, 기기 주소(blob)는 어떤 경우에도 저장되지 않는다', () => {
  const saved = cleanDoc(value([{type: 'image', attrs: {src: 'blob:http://a/1', wait: 'tok1aaaa'}}, {type: 'image', attrs: {src: 'drive:p', wait: 'tok2bbbb'}}, wait('x')]));
  assert.deepEqual(waitTokens(saved), ['tok1aaaa']);
  assert.doesNotMatch(JSON.stringify(saved), /blob:|tok2bbbb/);
});
test('다 올라간 사진은 그 자리의 주소만 채워지고 표는 없어진다(다른 사진·글은 그대로)', () => {
  const v = cleanDoc(value([para('위'), {type: 'photo_row', content: [wait('tok1aaaa'), photo('p1'), wait('tok2bbbb')]}, para('아래')]));
  const out = fillWaitPhotos(v, new Map([['tok1aaaa', 'drive:n1']]));
  assert.equal(out.changed, 1);
  const row = out.value.doc.content[1];
  assert.deepEqual(row.content.map(c => c.attrs.src), ['drive:n1', 'drive:p1', null]);
  assert.deepEqual(waitTokens(out.value), ['tok2bbbb']);
});
test('올리지 못해 지우는 사진은 그 한 장만 빠지고 묶음의 나머지는 그대로다', () => {
  const v = cleanDoc(value([{type: 'photo_row', content: [photo('p1'), wait('tok1aaaa'), photo('p2')]}]));
  const out = fillWaitPhotos(v, new Map([['tok1aaaa', null]]));
  assert.deepEqual(out.value.doc.content[0].content.map(c => c.attrs.src), ['drive:p1', 'drive:p2']);
});
test('묶음에 그 한 장뿐이면 묶음도 같이 빠지고, 둘 중 하나가 빠지면 남은 한 장은 묶음 없이 한 장이 된다', () => {
  const one = fillWaitPhotos(cleanDoc(value([para('a'), {type: 'photo_row', content: [wait('tok1aaaa'), wait('tok2bbbb')]}])), new Map([['tok1aaaa', null], ['tok2bbbb', null]]));
  assert.deepEqual(one.value.doc.content.map(n => n.type), ['paragraph']);
  const two = fillWaitPhotos(cleanDoc(value([{type: 'photo_row', content: [photo('p1'), wait('tok1aaaa')]}])), new Map([['tok1aaaa', null]]));
  assert.deepEqual(two.value.doc.content.map(n => n.type), ['image']);
});
test('채울 표가 글에 없으면(그사이 지웠다) 아무것도 바꾸지 않는다', () => {
  const v = cleanDoc(value([para('a'), wait('tok1aaaa')]));
  const out = fillWaitPhotos(v, new Map([['nothing1', 'drive:z']]));
  assert.equal(out.changed, 0); assert.equal(out.value, v);
});
test('공유 쪽(Edge) 스키마 사본은 앱 파일과 같다(표 속성을 같이 안다)', () => {
  const app = readFileSync(new URL('../app/ed-schema.mjs', import.meta.url), 'utf8');
  const edge = readFileSync(new URL('../supabase/functions/_shared/ed-schema.mjs', import.meta.url), 'utf8');
  assert.equal(edge.split('\n').slice(2).join('\n'), app);
});
