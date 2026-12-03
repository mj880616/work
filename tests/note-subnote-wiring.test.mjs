// NOTE-하위노트: 화면 연결 정적 확인 — 폴더 목록·나무는 하위 노트를 빼고(찾는 중 제외) 읽고, 칸이 서버에 없으면 기능만 빠지고 읽기·저장은 지금 칸으로 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const notes = read('app/basket-notes.js'), data = read('app/basket-data.js'), blocks = read('app/ed-blocks.js'), editor = read('app/ed-editor.js'), css = read('app/basket.css');

test('폴더 나무·목록은 listed()로 읽는다(하위 노트 제외, 찾는 중은 모두)', () => {
  assert.match(notes, /const listed = \(\) => \(query \|\| !noteParentReady\(\) \? notes : listedNotes\(notes\)\)/);
  for (const fn of ['treeRows', 'paneRows', 'recentRows', 'paneHead']) {
    assert.doesNotMatch(notes, new RegExp(`${fn}\\(\\{folders, notes,`), `${fn}는 notes 그대로 읽지 않는다`);
    assert.match(notes, new RegExp(`${fn}\\(\\{folders, notes:listed\\(\\)`), `${fn}는 listed()로 읽는다`);
  }
  assert.match(notes, /listed\(\)\.filter\(n => folderOf\(n\) === null\)/);
});
test('읽기 화면: 상위 노트 줄·하위 노트 목록 자리와 칸이 없을 때 숨김', () => {
  assert.match(notes, /data-note-crumb aria-label="상위 노트" hidden/);
  assert.match(notes, /data-note-subs aria-label="하위 노트" hidden/);
  assert.match(notes, /const ready = noteParentReady\(\) && !!selected;/);
  assert.match(notes, /paintRelatedNow\(\); paintSubs\(\);/);
  assert.match(notes, /selected = withSubTitles\(notes\.find\(n => n\.id === id\)\)/);
  assert.match(css, /\.note-crumb-up/);
  assert.match(css, /\.note-sub-row/);
});
test('/ 메뉴 하위 노트는 칸이 준비됐을 때만(subnote null이면 항목 없음), 만들기는 기존 노트 저장 길(createNoteDoc)로', () => {
  assert.match(notes, /subnote:noteParentReady\(\) \? \(\) => makeSubnote\(id\) : null/);
  assert.match(notes, /createNoteDoc\(newSubnote\(parent\), rt\)/);
  assert.match(blocks, /it\[0\] !== 'subnote' \|\| !!insert\.subnote/);
  assert.match(editor, /subnote: noteLinks\?\.subnote \? async \(\) =>/);
});
test('서버에 칸이 없으면 지금 칸으로 읽고 보내지 않는다(깨지지 않음), 칸이 있으면 모든 읽기·저장 답에 같이 받는다', () => {
  assert.match(data, /let parentColumn = null;/);
  assert.match(data, /catch \(error\) \{ if \(!missingParentColumn\(error\)\) throw error; parentColumn = false; \}/);
  assert.match(data, /uuid\(parent_note_id\) && parentColumn \?/);
  assert.doesNotMatch(data, /select=\$\{NOTE_FIELDS\}/, '저장·읽기 답은 noteFields()로(상위 노트 칸 포함)');
  assert.match(data, /const noteFields = \(\) => \(parentColumn \? NOTE_FIELDS \+ ',parent_note_id' : NOTE_FIELDS\);/);
});
