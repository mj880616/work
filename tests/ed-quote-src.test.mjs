// QUOTEJUMP PR1(요청 4474, docs/design/quotejump.md): 인용 칸이 원래 글을 기억하는 저장 모양 — 원래 글 표시(quote_src {id})와 인용 칸 src.
// 저장 정리(cleanDoc)·서버 복사본·글자/한글/마크다운 내보내기에서 id가 깨지거나 글자로 새지 않는지. 합성 데이터만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanDoc, quoteSourceIds, QUOTE_ID} from '../app/ed-schema.mjs';
import {cleanDoc as serverClean} from '../supabase/functions/_shared/ed-schema.mjs';
import {toPlain, toHangul} from '../app/ed-text.mjs';
import {docToMarkdown} from '../app/ed-markdown-out.mjs';

const ID = 'qabc123def456';
const src = (t, id = ID, more = []) => ({type: 'text', text: t, marks: [...more, {type: 'quote_src', attrs: {id}}]});
const doc = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const para = (...content) => ({type: 'paragraph', attrs: {style: 'body2'}, content});
const quote = (srcId, t) => ({type: 'blockquote', ...(srcId ? {attrs: {src: srcId}} : {}), content: [para({type: 'text', text: t})]});
const sample = () => doc(para({type: 'text', text: '앞 글 '}, src('인용한 문장', ID, [{type: 'strong'}]), {type: 'text', text: ' 뒤 글'}), quote(ID, '인용한 문장'), para({type: 'text', text: '내 생각'}));

test('원래 글 표시와 인용 칸 src가 저장 정리를 그대로 지난다(다른 표시와 함께)', () => {
  const out = cleanDoc(sample()).doc.content;
  assert.deepEqual(out[0].content[1].marks, [{type: 'strong'}, {type: 'quote_src', attrs: {id: ID}}]);
  assert.deepEqual(out[1].attrs, {src: ID});
  assert.deepEqual(serverClean(sample()), cleanDoc(sample()));
  // 두 번 정리해도 같다.
  assert.deepEqual(cleanDoc(cleanDoc(sample())), cleanDoc(sample()));
});

test('모양이 다른 id는 버린다(글자는 남고 예전 인용처럼)', () => {
  for (const bad of ['', 'x1234567', 'Q123456', 'q12', 'q' + 'a'.repeat(30), 'q1234567"><b>', 42, null]) {
    const out = cleanDoc(doc(para(src('글', bad)), quote(bad, '글'))).doc.content;
    assert.equal(out[0].content[0].text, '글');
    assert.equal(out[0].content[0].marks, undefined, String(bad));
    assert.equal(out[1].type, 'blockquote');
    assert.equal(out[1].attrs, undefined, String(bad));
  }
  assert.ok(QUOTE_ID.test(ID));
});

test('남아 있는 원래 글 표시 id 모으기: 글자가 지워지면 빠진다', () => {
  assert.deepEqual(quoteSourceIds(cleanDoc(sample()).doc.content), {[ID]: true});
  const gone = cleanDoc(doc(para({type: 'text', text: '앞 글 뒤 글'}), quote(ID, '인용한 문장'))).doc.content;
  assert.deepEqual(quoteSourceIds(gone), {});
});

test('내보내기(글자·한글·마크다운)에 id가 새지 않고 글자는 그대로', () => {
  const v = sample();
  for (const out of [toPlain(v), toHangul(v), docToMarkdown(v)]) {
    const text = typeof out === 'string' ? out : JSON.stringify(out);
    assert.ok(text.includes('인용한 문장'));
    assert.ok(!text.includes(ID), text);
    assert.ok(!text.includes('quote_src'));
  }
});
