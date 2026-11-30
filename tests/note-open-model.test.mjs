// NOTE-펼침기억: 노트 폴더 펼침을 서버 view_prefs.note_open으로 읽고 쓰는 계산(app/note-open-model.mjs). 가짜 폴더 id만.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readNoteOpen, noteOpenValue, noteOpenOk, NOTE_OPEN_MAX} from '../app/note-open-model.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = id(1), B = id(2), GONE = id(99);
const known = new Set([A, B]), isFolder = x => known.has(x);

test('읽기: 지금 있는 폴더만 펼친다(지운 폴더 id·모양이 틀린 값은 버림)', () => {
  const got = readNoteOpen({tree: [GONE, A, 'abc', 7], pane: [B, GONE]}, isFolder);
  assert.deepEqual([...got.tree], [A]);
  assert.deepEqual([...got.pane], [B]);
  for (const bad of [null, undefined, 'x', [A], {tree: A}]) { const g = readNoteOpen(bad, isFolder); assert.equal(g.tree.size + g.pane.size, 0, JSON.stringify(bad)); }
});

test('쓰기: 폴더가 아닌 줄(폴더 없음·최근)·지운 폴더는 넣지 않고, 비면 null(칸 지움)', () => {
  assert.equal(noteOpenValue(new Set(), new Set(), isFolder), null);
  assert.equal(noteOpenValue(new Set(['__outside__', 'recent', GONE]), new Set(), isFolder), null);
  assert.deepEqual(noteOpenValue(new Set([A]), new Set([B]), isFolder), {tree: [A], pane: [B]});
  assert.deepEqual(noteOpenValue(new Set([A]), new Set(), isFolder), {tree: [A]});
});

test('넘치면 나중에 펼친 것을 남기고, 만든 값은 늘 서버 검사 모양에 맞는다', () => {
  const ids = Array.from({length: NOTE_OPEN_MAX + 5}, (_, i) => id(i + 1));
  const value = noteOpenValue(new Set(ids), new Set(ids), () => true);
  assert.equal(value.tree.length, NOTE_OPEN_MAX);
  assert.deepEqual(value.tree, ids.slice(-NOTE_OPEN_MAX));
  assert.equal(noteOpenOk(value), true);
  // 서버 값 → 화면 → 다시 서버 값이 같다.
  const back = readNoteOpen(value, () => true);
  assert.deepEqual(noteOpenValue(back.tree, back.pane, () => true), value);
});
