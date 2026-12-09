// 사진 보이는 부분·전체 보이기(NOTE-사진위치, 이슈 3703): 사진 마디 속성 posx·posy(0~100, 50은 저장 안 함)·whole(가로÷세로 ×1000)은 모양이 맞을 때만 남는다.
// 읽기 부품(ed-render)이 같은 값으로 변수·클래스를 붙이고, 서버 쪽 복사본(supabase/functions/_shared)도 같은 값을 통과시킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc} from '../app/ed-schema.mjs';
import {cleanDoc as cleanDocServer} from '../supabase/functions/_shared/ed-schema.mjs';

const pic = (id, attrs = {}) => ({type: 'image', attrs: {src: `share:${id}`, alt: '', ...attrs}});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const first = (clean, doc) => clean(doc).doc.content[0].content[0].attrs;
const row = (...pics) => ed1({type: 'photo_row', content: pics});

test('posx·posy는 0~100 정수만 남고 50(가운데)은 저장하지 않는다', () => {
  const a = first(cleanDoc, row(pic('a', {posx: 30, posy: 0}), pic('b')));
  assert.equal(a.posx, 30);
  assert.equal(a.posy, 0);
  const c = first(cleanDoc, row(pic('a', {posx: 50, posy: 50}), pic('b')));
  assert.equal(c.posx, undefined);
  assert.equal(c.posy, undefined);
  for (const bad of [-1, 101, 20.5, '20', null, NaN]) {
    const d = first(cleanDoc, row(pic('a', {posy: bad}), pic('b')));
    assert.equal(d.posy, undefined, String(bad));
  }
});

test('whole은 100~10000 정수만 남는다', () => {
  assert.equal(first(cleanDoc, row(pic('a', {whole: 667}), pic('b'))).whole, 667);
  for (const bad of [0, 99, 10001, 66.7, true, '667', -5]) assert.equal(first(cleanDoc, row(pic('a', {whole: bad}), pic('b'))).whole, undefined, String(bad));
});

test('값이 없는 옛 사진은 속성이 늘지 않는다(지금 모양 그대로)', () => {
  assert.deepEqual(first(cleanDoc, row(pic('a'), pic('b'))), {src: 'share:a', alt: ''});
});

test('위아래 묶음·사진 옆 글 사진에도 남고, 묶음 정리(tidy)가 지우지 않는다', () => {
  const stack = cleanDoc(ed1({type: 'photo_row', attrs: {tile: 200}, content: [pic('a', {row: 0, posy: 10, whole: 667}), pic('b', {row: 1})]})).doc.content[0];
  assert.deepEqual([stack.content[0].attrs.posy, stack.content[0].attrs.whole, stack.attrs.tile], [10, 667, 200]);
  const wrap = cleanDoc(ed1(pic('a', {wrap: 'left', posx: 70, whole: 1500}))).doc.content[0].attrs;
  assert.deepEqual([wrap.posx, wrap.whole], [70, 1500]);
});

test('서버 복사본도 같은 값을 통과시킨다(저장 때 값이 사라지지 않는다)', () => {
  const doc = row(pic('a', {width: 200, posx: 12, posy: 88, whole: 667}), pic('b', {posy: 50}));
  assert.deepEqual(cleanDocServer(doc), cleanDoc(doc));
  assert.equal(cleanDocServer(doc).doc.content[0].content[0].attrs.posy, 88);
});

test('서버 복사본은 배너 아래가 앱 원본과 글자까지 같다', () => {
  const app = readFileSync(new URL('../app/ed-schema.mjs', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../supabase/functions/_shared/ed-schema.mjs', import.meta.url), 'utf8');
  assert.ok(server.endsWith(app) || server.includes(app.slice(app.indexOf('\n') + 1)), '복사본이 원본과 달라졌어요');
});

// 칸에 맞춰 자르기(이슈 3663): zoom(확대 %, 101~400 정수)만 남고 100은 저장하지 않으며, 전체 보이기를 켠 사진에서는 버린다. 서버 복사본(공유 페이지 share-page-read)도 같다.
test('zoom은 101~400 정수만 남고 100·범위 밖·소수는 버린다', () => {
  assert.equal(first(cleanDoc, row(pic('a', {zoom: 250, posx: 0, posy: 100}), pic('b'))).zoom, 250);
  for (const bad of [100, 99, 401, 150.5, '200', true, null]) assert.equal(first(cleanDoc, row(pic('a', {zoom: bad}), pic('b'))).zoom, undefined, String(bad));
});
test('전체 보이기(whole)를 켠 사진의 zoom은 버린다(잘리지 않으니 뜻이 없다)', () => {
  const a = first(cleanDoc, row(pic('a', {zoom: 200, whole: 667}), pic('b')));
  assert.equal(a.zoom, undefined); assert.equal(a.whole, 667);
});
test('zoom도 서버 복사본이 같은 값을 통과시킨다(공유 페이지에서 자른 모양)', () => {
  const doc = row(pic('a', {zoom: 180, posx: 10, posy: 90}), pic('b', {zoom: 400}));
  assert.deepEqual(cleanDocServer(doc), cleanDoc(doc));
  assert.equal(cleanDocServer(doc).doc.content[0].content[1].attrs.zoom, 400);
});
