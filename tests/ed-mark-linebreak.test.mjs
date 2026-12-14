// EDMARK111(요청 #4433): 줄바꿈(Shift+Enter) 뒤 줄·번호 목록 줄까지 걸친 형광펜·글자색이 저장 정리(cleanDoc)를 거쳐도 그대로다. 합성 데이터만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanDoc} from '../app/ed-schema.mjs';

const hl = {type: 'highlight', attrs: {color: 'pink'}}, co = {type: 'color', attrs: {color: 'blue'}};
const t = (text, marks) => ({type: 'text', text, marks});
const p = (...c) => ({type: 'paragraph', attrs: {style: 'body2'}, content: c});
const doc = (...c) => ({v: 'ed1', doc: {type: 'doc', content: c}});
const top = d => cleanDoc(d).doc.content;

test('줄바꿈 노드가 든 표시(형광펜·글자색)가 저장 정리 뒤에도 남는다', () => {
  const src = doc(p(t('앞줄', [hl, co]), {type: 'hard_break', marks: [hl, co]}, t('뒷줄', [hl, co])));
  const kids = top(src)[0].content;
  assert.deepEqual(kids.map(k => k.type), ['text', 'hard_break', 'text']);
  for (const k of kids) assert.deepEqual(k.marks.map(m => m.type).sort(), ['color', 'highlight'], k.type);
});

test('번호 목록 줄 안의 표시와 줄바꿈 표시도 같다, 알 수 없는 표시는 줄바꿈에서도 빠진다', () => {
  const li = {type: 'list_item', content: [p(t('첫째', [hl]), {type: 'hard_break', marks: [hl, {type: 'bogus'}]}, t('이어짐', [hl]))]};
  const kids = top(doc({type: 'ordered_list', content: [li]}))[0].content[0].content[0].content;
  assert.deepEqual(kids[1].marks, [hl]);
});

test('표시 없는 줄바꿈은 그대로 표시 칸이 없다', () => {
  assert.deepEqual(top(doc(p(t('가'), {type: 'hard_break'}, t('나'))))[0].content[1], {type: 'hard_break'});
});
