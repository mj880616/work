// NOTE-하위노트: 상위 노트 칸을 읽는 순수 계산(app/note-subnote-model.mjs) + 화면 연결 정적 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parentIdOf, isSubnote, listedNotes, childrenOf, pathOf, newSubnote, syncSubnoteTitles, subnoteLine, SUBNOTE_TITLE} from '../app/note-subnote-model.mjs';
import {noteLinkHref, noteLinkId} from '../app/note-link-model.mjs';
import {cleanDoc, safeHref} from '../app/ed-schema.mjs';

const id = n => `a7000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const note = (n, parent = null, extra = {}) => ({id: id(n), title: '노트' + n, created_at: `2026-12-0${n}T00:00:00Z`, parent_note_id: parent ? id(parent) : null, ...extra});
const BASE = 'https://work.bokdoong.com/app/';

test('하위 노트 판정: 읽은 목록 안에 상위가 있으면 하위, 상위가 없으면(휴지통·못 읽음) 최상위', () => {
  const notes = [note(1), note(2, 1), note(3, 2), note(4, 99)];
  assert.deepEqual(notes.map(n => isSubnote(n, notes)), [false, true, true, false]);
  assert.deepEqual(listedNotes(notes).map(n => n.id), [id(1), id(4)]);
  assert.equal(parentIdOf({parent_note_id: 'x'}), '');
  assert.equal(parentIdOf({}), '');
  const plain = [note(1), note(2)];
  assert.equal(listedNotes(plain), plain, '하위 노트가 없으면 같은 배열 그대로');
});
test('순환 값이 와도 멈추고 최상위로 본다(서버가 막지만 화면은 안전하게)', () => {
  const loop = [note(1, 2), note(2, 1)];
  assert.deepEqual(loop.map(n => isSubnote(n, loop)), [false, false]);
  assert.deepEqual(pathOf(loop, id(1)).map(p => p.id), [id(2)]);
  const self = [note(1, 1)];
  assert.equal(isSubnote(self[0], self), false);
  assert.deepEqual(childrenOf(self, id(1)), []);
});
test('하위 노트 목록은 만든 순서, 경로는 맨 위부터 바로 위까지, 못 읽는 상위에서 멈춘다', () => {
  const notes = [note(1), note(3, 1), note(2, 1), note(4, 3), note(5, 99)];
  assert.deepEqual(childrenOf(notes, id(1)).map(n => n.id), [id(2), id(3)]);
  assert.deepEqual(pathOf(notes, id(4)).map(p => p.title), ['노트1', '노트3']);
  assert.deepEqual(pathOf(notes, id(1)), []);
  assert.deepEqual(pathOf(notes, id(5)), []);
  assert.deepEqual(pathOf(notes, id(4), {titleOf: n => (n.id === id(1) ? '' : '글')}).map(p => p.title), ['제목 없음', '글']);
});
test('새 하위 노트 재료: 기본 이름, 상위 노트의 폴더를 이어받는다', () => {
  const folder = 'a7100000-0000-4000-8000-000000000001';
  const made = newSubnote(note(1, null, {metadata: {folder_id: folder, folder: ' 회의 '}}));
  assert.deepEqual(made, {parent_note_id: id(1), title: SUBNOTE_TITLE, raw_text: SUBNOTE_TITLE, folder: {id: folder, name: '회의'}});
  assert.equal(newSubnote(note(1)).folder, undefined);
  assert.equal(newSubnote(note(1, null, {metadata: {folder_id: 'x', folder: '가'}})).folder, undefined);
});
test('하위 노트 줄: 보통 링크 하나(편집기 링크 규칙 통과), 저장된 글에 넣어도 그대로 남는다', () => {
  const line = subnoteLine(id(2), '회의 결과', BASE);
  const href = line.content[0].marks[0].attrs.href;
  assert.equal(href, noteLinkHref(id(2), BASE));
  assert.equal(safeHref(href), href);
  assert.equal(noteLinkId(href), id(2));
  const saved = cleanDoc({v: 'ed1', doc: {type: 'doc', content: [line]}});
  assert.equal(saved.doc.content[0].content[0].marks[0].attrs.href, href);
  assert.equal(subnoteLine(id(2), '', 'file:///x'), null);
});
test('제목 맞추기: 하위 노트로 가는 링크 글자만 지금 제목으로, 다른 링크·글은 그대로', () => {
  const doc = {v: 'ed1', doc: {type: 'doc', content: [
    subnoteLine(id(2), '옛 제목', BASE),
    subnoteLine(id(3), '다른 노트', BASE),
    {type: 'paragraph', content: [{type: 'text', text: '보통 링크', marks: [{type: 'link', attrs: {href: 'https://example.com/'}}]}]},
    {type: 'bullet_list', content: [{type: 'list_item', content: [subnoteLine(id(2), '옛 제목', BASE)]}]}]}};
  const titles = {[id(2)]: '새 제목', [id(3)]: '다른 노트'};
  const out = syncSubnoteTitles(doc, [id(2)], key => titles[key]);
  assert.equal(out.changed, 2);
  assert.equal(out.doc.doc.content[0].content[0].text, '새 제목');
  assert.equal(out.doc.doc.content[1].content[0].text, '다른 노트');
  assert.equal(out.doc.doc.content[2].content[0].text, '보통 링크');
  assert.equal(out.doc.doc.content[3].content[0].content[0].content[0].text, '새 제목');
  assert.equal(doc.doc.content[0].content[0].text, '옛 제목', '원본은 바꾸지 않는다');
  const same = syncSubnoteTitles(out.doc, [id(2)], key => titles[key]);
  assert.equal(same.changed, 0);assert.equal(same.doc, out.doc);
  assert.equal(syncSubnoteTitles(null, [id(2)], () => 'x').changed, 0);
  assert.equal(syncSubnoteTitles(doc, [], () => 'x').changed, 0);
});
