// TGN1(요청 #4017): 접기 안쪽 줄도 블록 — 접기 안 접기 3단 상한, 소제목 → 안쪽 접기 묶음 범위. 브라우저 없이: 정리(cleanDoc, Edge 사본 같음)·
// 글(toPlain·한글)·마크다운·메뉴 표. 합성 자료만.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc, TOGGLE_DEPTH_MAX} from '../app/ed-schema.mjs';
import {toPlain, toHangul} from '../app/ed-text.mjs';
import {docToMarkdown} from '../app/ed-markdown-out.mjs';
import {sectionEnd, canFoldAt} from '../app/ed-block-menu-model.mjs';

const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const h = (level, text) => ({type: 'heading', attrs: {level}, content: [{type: 'text', text}]});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const fold = (head, ...rest) => ({type: 'toggle', content: [head, ...rest]});
const foldsDeep = node => node?.type === 'toggle' ? 1 + Math.max(0, ...node.content.map(foldsDeep)) : Math.max(0, ...(node?.content || []).map(foldsDeep));

test('상한은 3단', () => {
  assert.equal(TOGGLE_DEPTH_MAX, 3);
  assert.equal(canFoldAt(0), true); assert.equal(canFoldAt(2), true); assert.equal(canFoldAt(3), false);
});

test('정리: 3단 접기는 그대로 남는다', () => {
  const three = ed1(fold(p('1단'), fold(p('2단'), fold(h(3, '3단'), p('안쪽')))));
  const out = cleanDoc(three);
  assert.deepEqual(out, cleanDoc(out));
  assert.equal(foldsDeep(out.doc), 3);
  assert.equal(toPlain(out), toPlain(three));
});

test('정리: 4단째 접기는 그 자리에서 펼친다(머리 줄·안쪽 줄 차례 그대로, 글자 잃지 않음)', () => {
  const four = ed1(fold(p('1단'), fold(p('2단'), fold(p('3단'), p('앞'), fold(h(2, '4단'), p('4단 안쪽'), fold(p('5단'), p('5단 안쪽'))), p('뒤')))));
  const out = cleanDoc(four);
  assert.equal(foldsDeep(out.doc), 3);
  const third = out.doc.content[0].content[1].content[1];
  assert.equal(third.type, 'toggle');
  assert.deepEqual(third.content.map(n => n.type), ['paragraph', 'paragraph', 'heading', 'paragraph', 'paragraph', 'paragraph', 'paragraph']);
  assert.equal(toPlain(out).replace(/\s+/g, ' '), '1단 2단 3단 앞 4단 4단 안쪽 5단 5단 안쪽 뒤');
});

test('정리: 인용·목록 안 접기도 같은 수로 센다', () => {
  const item = t => ({type: 'bullet_list', content: [{type: 'list_item', content: [p('줄'), t]}]});
  const out = cleanDoc(ed1(fold(p('1'), fold(p('2'), fold(p('3'), item(fold(p('4'), p('4 안')))))))); 
  assert.equal(foldsDeep(out.doc), 3);
  assert.match(toPlain(out), /4 안/);
});

test('Edge 사본(_shared/ed-schema.mjs)도 같은 상한으로 정리한다', () => {
  const app = readFileSync('app/ed-schema.mjs', 'utf8'), edge = readFileSync('supabase/functions/_shared/ed-schema.mjs', 'utf8');
  assert.ok(edge.endsWith(app), 'Edge 사본이 앱 파일과 다르다');
  assert.match(app, /TOGGLE_DEPTH_MAX = 3/);
});

test('소제목 묶음 범위: 다음 같은 급·더 높은 급 제목 앞까지(낮은 급은 안쪽으로)', () => {
  // [본문, 제목2(나), 본문, 제목3, 본문, 제목2, 본문]
  const levels = [0, 2, 0, 3, 0, 2, 0];
  assert.equal(sectionEnd(levels, 1), 5);
  assert.equal(sectionEnd(levels, 3), 5); // 제목3은 다음 제목2 앞까지
  assert.equal(sectionEnd([0, 1, 0, 2, 0], 1), 5); // 끝까지
  assert.equal(sectionEnd([3, 3], 0), 1); // 바로 다음이 같은 급 → 제목 하나만
  assert.equal(sectionEnd([0, 0], 0), 1); // 제목이 아니면 그 줄만
});

test('글·한글·마크다운 내보내기: 안쪽 접기의 머리 줄·안쪽 줄이 다 나온다', () => {
  const doc = ed1(p('앞'), fold(p('바깥 접기'), p('바깥 안쪽'), fold(h(3, '안쪽 접기'), p('안쪽 접기 내용'), fold(p('셋째'), p('셋째 내용')))));
  const plain = toPlain(doc);
  for (const t of ['바깥 접기', '바깥 안쪽', '안쪽 접기', '안쪽 접기 내용', '셋째', '셋째 내용']) assert.ok(plain.includes(t), t);
  const md = docToMarkdown(doc);
  for (const t of ['바깥 안쪽', '### 안쪽 접기', '안쪽 접기 내용', '셋째 내용']) assert.ok(md.includes(t), t);
  const hw = JSON.stringify(toHangul(doc));
  for (const t of ['안쪽 접기', '셋째 내용']) assert.ok(hw.includes(t), t);
});
