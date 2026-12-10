// NOTE-칸세로선(요청 3681): 좌우 칸(columns) 저장 모양 정리와 글자·markdown·한글 내보내기. 합성 데이터만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanDoc, COLS_SPLIT_MIN, COLS_SPLIT_MAX} from '../app/ed-schema.mjs';
import {cleanDoc as serverClean} from '../supabase/functions/_shared/ed-schema.mjs';
import {toPlain, toHangul} from '../app/ed-text.mjs';
import {docToMarkdown} from '../app/ed-markdown-out.mjs';

const p = t => ({type: 'paragraph', content: [{type: 'text', text: t}]});
const cols = (split, ...columns) => ({type: 'columns', ...(split == null ? {} : {attrs: {split}}), content: columns.map(c => ({type: 'column', content: c}))});
const doc = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const texts = col => col.content.map(b => b.content?.[0]?.text ?? '');

test('좌우 칸: 칸 둘·왼쪽 몫이 남고, 반반·이상한 값은 버리거나 끝값으로', () => {
  const out = cleanDoc(doc(cols(30, [p('왼')], [p('오')]))).doc.content[0];
  assert.equal(out.type, 'columns');
  assert.deepEqual(out.attrs, {split: 30});
  assert.deepEqual(out.content.map(texts), [['왼'], ['오']]);
  assert.equal(cleanDoc(doc(cols(50, [p('a')], [p('b')]))).doc.content[0].attrs, undefined);
  assert.equal(cleanDoc(doc(cols('x', [p('a')], [p('b')]))).doc.content[0].attrs, undefined);
  assert.deepEqual(cleanDoc(doc(cols(5, [p('a')], [p('b')]))).doc.content[0].attrs, {split: COLS_SPLIT_MIN});
  assert.deepEqual(cleanDoc(doc(cols(99, [p('a')], [p('b')]))).doc.content[0].attrs, {split: COLS_SPLIT_MAX});
});

test('좌우 칸: 늘 칸 둘(하나면 빈 오른쪽, 셋이면 셋째를 오른쪽 끝에) · 빈 칸은 빈 줄 · 칸 없으면 사라짐', () => {
  const one = cleanDoc(doc(cols(null, [p('혼자')]))).doc.content[0];
  assert.equal(one.content.length, 2);
  assert.equal(one.content[1].content[0].type, 'paragraph');
  const three = cleanDoc(doc(cols(null, [p('1')], [p('2')], [p('3')]))).doc.content[0];
  assert.deepEqual(three.content.map(texts), [['1'], ['2', '3']]);
  const empty = cleanDoc(doc(cols(null, [], [p('b')]))).doc.content[0];
  assert.equal(empty.content[0].content[0].type, 'paragraph');
  assert.deepEqual(cleanDoc(doc(p('앞'), {type: 'columns', content: []})).doc.content.map(n => n.type), ['paragraph']);
});

test('좌우 칸은 맨 위에만: 칸·인용·목록 안에 온 좌우 칸은 그 자리에 블록으로 풀린다(글자·사진 그대로)', () => {
  const nested = cleanDoc(doc(cols(null, [p('왼'), cols(null, [p('속왼')], [p('속오')])], [p('오')]))).doc.content[0];
  assert.deepEqual(nested.content.map(texts), [['왼', '속왼', '속오'], ['오']]);
  const quote = cleanDoc(doc({type: 'blockquote', content: [cols(null, [p('가')], [{type: 'image', attrs: {src: 'drive:abc', alt: '사진'}}])]})).doc.content[0];
  assert.deepEqual(quote.content.map(n => n.type), ['paragraph', 'image']);
});

test('서버 사본(공유 페이지)도 같은 정리', () => {
  const v = doc(p('위'), cols(40, [p('왼')], [{type: 'image', attrs: {src: 'share:abc', alt: ''}}]));
  assert.deepEqual(serverClean(v), cleanDoc(v));
  assert.equal(serverClean(v).doc.content[1].type, 'columns');
});

test('글자·markdown·한글로 내보낼 때: 왼쪽 칸, 그다음 오른쪽 칸 차례', () => {
  const v = doc(p('위'), cols(null, [p('왼')], [p('오')]), p('아래'));
  assert.match(toPlain(v), /위[\s\S]*왼[\s\S]*오[\s\S]*아래/);
  assert.match(docToMarkdown(v), /위[\s\S]*왼[\s\S]*오[\s\S]*아래/);
  assert.match(toHangul(v).html, /위[\s\S]*왼[\s\S]*오[\s\S]*아래/);
});
