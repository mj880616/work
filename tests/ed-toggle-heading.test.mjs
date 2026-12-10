// TGH1(요청 #3973): 접기 블록 ▸ 줄을 제목 크기(제목 1~3)로. 저장 모양 = 접기의 첫 줄이 제목(heading, 다른 곳의 제목과 같은 노드).
// 옛 노트(첫 줄이 본문)는 그대로 읽힌다. 브라우저 없이: 정리(cleanDoc, Edge 사본 같음)·글(toPlain·한글 복사)·마크다운·블록 메뉴 표. 합성 자료만.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc} from '../app/ed-schema.mjs';
import {toPlain, toHangul} from '../app/ed-text.mjs';
import {docToMarkdown} from '../app/ed-markdown-out.mjs';
import {menuKeysFor, HEAD_TURNS} from '../app/ed-block-menu-model.mjs';

const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const h = (level, text) => ({type: 'heading', attrs: {level}, content: [{type: 'text', text}]});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const fold = (head, ...rest) => ({type: 'toggle', content: [head, ...rest]});

test('정리: 제목 접기 줄은 제목 그대로 남는다(빈 본문 줄을 앞에 끼우지 않음)', () => {
  const out = cleanDoc(ed1(fold(h(2, '쟁점 하나'), p('안쪽'))));
  const t = out.doc.content[0];
  assert.equal(t.type, 'toggle');
  assert.deepEqual(t.content.map(n => n.type), ['heading', 'paragraph']);
  assert.deepEqual(t.content[0].attrs, {level: 2});
});

test('정리: 옛 접기(첫 줄 본문)는 그대로 · 목록이 첫 자리면 전처럼 빈 본문 줄을 앞에', () => {
  const old = ed1(fold(p('옛 접기 줄'), p('안쪽')));
  assert.deepEqual(cleanDoc(old).doc.content[0], {type: 'toggle', content: [p('옛 접기 줄'), p('안쪽')]});
  const list = {type: 'bullet_list', content: [{type: 'list_item', content: [p('하나')]}]};
  assert.deepEqual(cleanDoc(ed1(fold(list))).doc.content[0].content.map(n => n.type), ['paragraph', 'bullet_list']);
  // 목록 줄(list_item)의 첫 줄은 여전히 본문만.
  const item = {type: 'bullet_list', content: [{type: 'list_item', content: [h(2, '제목')]}]};
  assert.deepEqual(cleanDoc(ed1(item)).doc.content[0].content[0].content.map(n => n.type), ['paragraph', 'heading']);
});

test('Edge 사본(_shared/ed-schema.mjs)도 같은 정리를 한다', () => {
  const app = readFileSync('app/ed-schema.mjs', 'utf8'), edge = readFileSync('supabase/functions/_shared/ed-schema.mjs', 'utf8');
  assert.ok(edge.endsWith(app), 'Edge 사본이 앱 파일과 다르다');
});

test('글로 바꾸기(검색·AI·Claude 읽기 커넥터 raw_text): 제목 접기 줄도 다른 제목과 같은 한 줄', () => {
  assert.equal(toPlain(ed1(fold(h(1, '쟁점'), p('안쪽')))), toPlain(ed1(h(1, '쟁점'), p('안쪽'))));
  assert.equal(toPlain(ed1(fold(h(1, '쟁점'), p('안쪽')))), '쟁점\n\n안쪽');
});

test('한글 복사: 제목 접기 줄은 다른 제목과 같은 크기·굵게, 옛 접기 줄은 전처럼 본문', () => {
  const {html} = toHangul(ed1(fold(h(2, '쟁점'), p('안쪽'))));
  const {html: alone} = toHangul(ed1(h(2, '쟁점')));
  assert.ok(html.startsWith(alone), html);
  assert.match(html, /font-size:14pt/);
  const {html: old} = toHangul(ed1(fold(p('옛 줄'), p('안쪽'))));
  assert.ok(old.startsWith('<p style="margin:0">옛 줄</p>'), old);
});

test('마크다운: 제목 접기 줄은 같은 단계의 # 제목', () => {
  assert.equal(docToMarkdown(ed1(fold(h(3, '쟁점'), p('안쪽')))), docToMarkdown(ed1(h(3, '쟁점'), p('안쪽'))));
  assert.match(docToMarkdown(ed1(fold(h(3, '쟁점'), p('안쪽')))), /^### 쟁점/);
});

test('블록 메뉴: 접기 블록에 ▸ 줄 크기(본문·제목 1~3) 바꾸기', () => {
  assert.deepEqual(HEAD_TURNS.map(([, name]) => name), ['본문', '제목 1', '제목 2', '제목 3']);
  const keys = menuKeysFor('toggle');
  for (const k of ['head:p', 'head:h1', 'head:h2', 'head:h3']) assert.ok(keys.includes(k), k);
  assert.equal(keys.at(-1), 'turn:p');
  assert.ok(!menuKeysFor('text').some(k => k.startsWith('head:')));
});
