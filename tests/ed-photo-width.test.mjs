// 노트 그림 크기 조절: 저장 모양(ed1)의 image.width 정리 규칙. DOM 없이 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc, PHOTO_W_MIN, PHOTO_W_MAX} from '../app/ed-schema.mjs';

const ed1 = (...nodes) => ({v: 'ed1', doc: {type: 'doc', content: nodes}});
const pic = attrs => ({type: 'image', attrs: {src: 'share:a', alt: '', ...attrs}});
const width = w => cleanDoc(ed1(pic({width: w}))).doc.content[0].attrs.width;

test('image.width: 정수이고 허용 범위 안일 때만 남는다', () => {
  assert.equal(width(300), 300);
  assert.equal(width(PHOTO_W_MIN), PHOTO_W_MIN);
  assert.equal(width(PHOTO_W_MAX), PHOTO_W_MAX);
});

test('image.width: 숫자 아닌 값·소수·음수·0·너무 작거나 큰 값은 버린다(크기 지정 없음)', () => {
  for (const bad of ['300', '300px', null, undefined, NaN, Infinity, 300.5, -1, 0, PHOTO_W_MIN - 1, PHOTO_W_MAX + 1, 1e9, {}, [300], true]) {
    assert.equal(width(bad), undefined, String(bad));
  }
});

test('width 없는 옛 그림은 그대로(width 키가 생기지 않는다), 다른 속성은 영향 없음', () => {
  assert.deepEqual(cleanDoc(ed1(pic({}))).doc.content, [{type: 'image', attrs: {src: 'share:a', alt: ''}}]);
  assert.deepEqual(cleanDoc(ed1(pic({width: 200, align: 'center'}))).doc.content[0].attrs, {src: 'share:a', alt: '', align: 'center', width: 200});
});

test('사진 나란히 안의 그림도 같은 규칙', () => {
  const out = cleanDoc(ed1({type: 'photo_row', content: [pic({width: 120}), pic({width: 'x'})]})).doc.content[0].content;
  assert.equal(out[0].attrs.width, 120);
  assert.equal('width' in out[1].attrs, false);
});

test('서버(Edge) 사본이 앱 원본과 같다', () => {
  const app = readFileSync(new URL('../app/ed-schema.mjs', import.meta.url), 'utf8');
  const edge = readFileSync(new URL('../supabase/functions/_shared/ed-schema.mjs', import.meta.url), 'utf8');
  assert.ok(edge.endsWith(app) && edge.startsWith('// Source of truth'));
});

test('image.align: 사진은 왼쪽·가운데·오른쪽을 따로 저장하고, 값 없는 옛 사진은 그대로 값 없음', () => {
  const al = a => cleanDoc(ed1(pic({align: a}))).doc.content[0].attrs.align;
  assert.equal(al('left'), 'left');
  assert.equal(al('center'), 'center');
  assert.equal(al('right'), 'right');
  for (const bad of ['justify', 'diagonal', null, undefined, 1, {}]) assert.equal(al(bad), undefined, String(bad));
  // 글 줄의 왼쪽은 여전히 값 없음으로 저장된다
  assert.equal(cleanDoc(ed1({type: 'paragraph', attrs: {style: 'body2', align: 'left'}, content: [{type: 'text', text: 'a'}]})).doc.content[0].attrs.align, undefined);
});
