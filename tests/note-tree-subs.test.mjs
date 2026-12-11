// NTR1 노트 나무(docs/design/note-tree-records.md 1단계): 하위 노트 펼침 줄·끌어 넣기 판정의 순수 계산.
import test from 'node:test';
import assert from 'node:assert/strict';
import {heightOf, canNestUnder, subsFor} from '../app/note-subnote-model.mjs';
import {treeRows, paneRows} from '../app/note-tree.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F = id(900);
const note = (n, parent = null) => ({id: id(n), title: '노트' + n, created_at: `2026-12-0${n % 9 + 1}T00:00:00Z`, parent_note_id: parent ? id(parent) : null, metadata: {folder_id: F, folder: '가상'}});
const folders = [{id: F, parent_id: null, name: '가상', sort_order: 1}];
const folderOf = n => n.metadata?.folder_id || null;

test('heightOf: 하위가 없으면 1, 하위·하위의 하위까지 세고, 순환이 와도 멈춘다', () => {
  const notes = [note(1), note(2, 1), note(3, 2), note(4)];
  assert.equal(heightOf(notes, id(1)), 3);
  assert.equal(heightOf(notes, id(2)), 2);
  assert.equal(heightOf(notes, id(4)), 1);
  const loop = [{...note(5), parent_note_id: id(6)}, note(6, 5)];
  assert.ok(heightOf(loop, id(5)) <= 3);
});

test('canNestUnder: 자기·자기 아래로는 안 됨, 세 단계 넘으면 안 됨, 이미 그 아래면 안 됨', () => {
  const notes = [note(1), note(2, 1), note(3, 2), note(4), note(5), note(6, 5)];
  assert.equal(canNestUnder(notes, [id(4)], id(1)), true); // 4 → 1 아래(2단계)
  assert.equal(canNestUnder(notes, [id(4)], id(2)), true); // 4 → 2 아래(3단계)
  assert.equal(canNestUnder(notes, [id(4)], id(3)), false); // 4단계
  assert.equal(canNestUnder(notes, [id(5)], id(2)), false); // 5(높이 2) → 2 아래 = 4단계
  assert.equal(canNestUnder(notes, [id(5)], id(1)), true); // 5(높이 2) → 1 아래 = 3단계
  assert.equal(canNestUnder(notes, [id(1)], id(3)), false); // 자기 아래
  assert.equal(canNestUnder(notes, [id(1)], id(1)), false); // 자기
  assert.equal(canNestUnder(notes, [id(2)], id(1)), false); // 이미 그 아래
  assert.equal(canNestUnder(notes, [id(4), id(6)], id(1)), true); // 여럿
  assert.equal(canNestUnder(notes, [id(4)], id(99)), false); // 없는 노트
  assert.equal(canNestUnder(notes, [], id(1)), false);
});

test('treeRows subs: 하위 노트가 있는 노트는 hasSubs, 펼치면 바로 아래 한 칸 들여 하위 노트 줄(parentNote)', () => {
  const all = [note(1), note(2, 1), note(3, 2), note(4)];
  const listed = [all[0], all[3]];
  const open = new Set();
  const rows = () => treeRows({folders, notes: listed, folderOf, root: F, subs: subsFor(all, x => open.has(x))}).filter(r => r.type === 'note');
  let got = rows();
  assert.deepEqual(got.map(r => [r.id, r.hasSubs, r.open]), [[id(1), true, false], [id(4), false, false]]);
  open.add(id(1));
  got = rows();
  assert.deepEqual(got.map(r => r.id), [id(1), id(2), id(4)]);
  assert.equal(got[1].depth, got[0].depth + 1);
  assert.equal(got[1].parentNote, id(1));
  assert.equal(got[1].hasSubs, true);
  open.add(id(2));
  assert.deepEqual(rows().map(r => r.id), [id(1), id(2), id(3), id(4)]);
  // subs가 없으면 지금 모양 그대로(hasSubs 칸 없음)
  assert.equal(Object.hasOwn(treeRows({folders, notes: listed, folderOf, root: F}).find(r => r.type === 'note'), 'hasSubs'), false);
});

test('paneRows subs: PC 오른쪽 칸·폰 \'폴더 없음\'에서도 같은 펼침, 찾는 중에는 쓰지 않음', () => {
  const all = [note(1), note(2, 1), note(4)];
  const rows = paneRows({folders, notes: [all[0], all[2]], folderOf, at: F, subs: subsFor(all, () => true)}).filter(r => r.type === 'note');
  assert.deepEqual(rows.map(r => r.id), [id(1), id(2), id(4)]);
  const found = paneRows({folders, notes: all, folderOf, at: F, matches: () => true, subs: subsFor(all, () => true)});
  assert.equal(found.filter(r => r.type === 'note').length, 3);
  assert.equal(found.some(r => r.hasSubs), false);
});
