// NOTE-보드폴더: 보드 폴더 나무 순수 규칙(app/note-boards-tree-model.mjs)과 DB migration 파일의 약속. 가짜 이름만 쓴다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as m from '../app/note-boards-tree-model.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const F1 = '00000000-0000-4000-8000-000000000001', F2 = '00000000-0000-4000-8000-000000000002', F3 = '00000000-0000-4000-8000-000000000003';
const folders = () => [{id: F1, name: '가 폴더', parent_id: null, sort_order: 1024}, {id: F2, name: '나 폴더', parent_id: F1, sort_order: 1024}, {id: F3, name: '다 폴더', parent_id: null, sort_order: 2048}];
const b = (id, name, folder_id = null, sort_order = 1024) => ({id, name, folder_id, sort_order, bg: null});

test('서버 행: 틀린 행·겹친 id·없는 폴더는 정리하고 100개까지', () => {
  const fs = m.parseFolderRows([...folders(), {id: F1, name: '겹침'}, {id: 'x', name: 'x'}, {id: '00000000-0000-4000-8000-0000000000aa', name: '', parent_id: null}]);
  assert.equal(fs.length, 3);
  assert.equal(m.parseFolderRows([{id: F2, name: '고아', parent_id: F1}])[0].parent_id, null);
  const rows = [{id: 'baaaaaaaa', name: '가', folder_id: F1, sort_order: '2048', bg: 'sky'}, {id: 'baaaaaaaa', name: '겹침'}, {id: 'B1', name: 'x'}, {id: 'bbbbbbbbb', name: ''}, {id: 'bccccccccc', name: '가'.repeat(21)},
    {id: 'bddddddddd', name: '나', folder_id: F2, bg: 'red'}];
  const bs = m.parseBoardRows(rows, fs);
  assert.deepEqual(bs.map(x => x.id), ['bddddddddd', 'baaaaaaaa']);
  assert.equal(bs.find(x => x.id === 'baaaaaaaa').bg, 'sky');
  assert.equal(bs.find(x => x.id === 'bddddddddd').bg, null);
  assert.equal(m.parseBoardRows(rows, []).every(x => x.folder_id === null), true);
  const many = Array.from({length: 130}, (_, i) => ({id: 'b' + String(i).padStart(8, '0'), name: '보드' + i, sort_order: i}));
  assert.equal(m.parseBoardRows(many).length, m.BOARD_TREE_LIMITS.count);
  assert.deepEqual(m.parseBoardRows(null), []); assert.deepEqual(m.parseFolderRows({}), []);
});
test('나무 줄: 폴더 안 폴더·보드, 닫힌 폴더 안은 숨김, 순서 값 순', () => {
  const bs = [b('b0000001a', '맨위 둘', null, 2048), b('b0000001b', '맨위 하나', null, 1024), b('b0000002a', '안', F1, 1024), b('b0000003a', '깊이', F2, 1024)];
  const closed = m.boardRows({folders: folders(), boards: bs}).map(r => r.type + ':' + (r.board?.name || r.name));
  assert.deepEqual(closed, ['folder:가 폴더', 'folder:다 폴더', 'board:맨위 하나', 'board:맨위 둘']);
  const open = m.boardRows({folders: folders(), boards: bs, open: new Set([F1, F2])});
  assert.deepEqual(open.filter(r => r.type === 'board').map(r => r.board.name), ['깊이', '안', '맨위 하나', '맨위 둘']);
  const depthOf = name => open.find(r => (r.board?.name || r.name) === name).depth;
  assert.equal(depthOf('가 폴더'), 0); assert.equal(depthOf('나 폴더'), 1); assert.equal(depthOf('깊이'), 2); assert.equal(depthOf('안'), 1);
  assert.equal(m.folderBoardCount(folders(), bs, F1), 2);
  assert.equal(m.folderBoardCount(folders(), bs, F3), 0);
});
test('열 때 펼침: 지금 보는 보드가 든 폴더들만', () => {
  const bs = [b('b0000003a', '깊이', F2), b('b0000004a', '다른', F3)];
  assert.deepEqual([...m.openFolderIds(folders(), bs, 'b0000003a')].sort(), [F1, F2].sort());
  assert.equal(m.openFolderIds(folders(), bs, 'bnone0000').size, 0);
  assert.equal(m.boardPathText(folders(), bs, 'b0000003a'), '가 폴더 › 나 폴더 › 깊이');
});
test('보드 만들기·이름·옮기기·지우기·100개 한도', () => {
  let state = {boards: [b('b0000001a', '가')], folders: folders()};
  const made = m.addBoardTo(state, '  새   보드 ', F1, () => 0.5);
  assert.equal(made.board.name, '새 보드'); assert.equal(made.board.folder_id, F1); assert.match(made.board.id, /^b[0-9a-z]{8}$/); assert.equal(made.board.sort_order, 1024);
  assert.throws(() => m.addBoardTo(state, '가'), /같은 이름/);
  assert.throws(() => m.addBoardTo(state, '', null), /입력/);
  assert.throws(() => m.addBoardTo(state, '나'.repeat(21)), /20자/);
  assert.throws(() => m.addBoardTo(state, '나', '00000000-0000-4000-8000-0000000000ff'), /폴더를 찾지/);
  const full = {boards: Array.from({length: 100}, (_, i) => b('b' + String(i).padStart(8, '0'), '보드' + i)), folders: []};
  assert.throws(() => m.addBoardTo(full, '더'), /100개까지/);
  assert.equal(m.renameBoardIn(state.boards, 'b0000001a', '바뀜')[0].name, '바뀜');
  assert.throws(() => m.renameBoardIn([...state.boards, b('b0000009a', '둘')], 'b0000009a', '가'), /같은 이름/);
  const moved = m.moveBoardTo({boards: [...state.boards, made.board], folders: folders()}, 'b0000001a', F1);
  assert.equal(moved.board.folder_id, F1); assert.equal(moved.board.sort_order, made.board.sort_order + 1024);
  assert.equal(m.moveBoardTo(state, 'b0000001a', null), null);
  assert.throws(() => m.moveBoardTo(state, 'bnone0000', null), /보드를 찾지/);
  assert.deepEqual(m.removeBoardFrom(state.boards, 'b0000001a'), []);
});
test('폴더 만들기·이름·옮기기·지우기(안의 것은 한 단 위로)', () => {
  const fs = folders();
  const made = m.addFolderTo(fs, '새', F3, '00000000-0000-4000-8000-0000000000b1');
  assert.equal(made.folder.parent_id, F3);
  assert.throws(() => m.addFolderTo(fs, '다 폴더'), /같은 이름/);
  assert.equal(m.addFolderTo(fs, '다 폴더', F1, '00000000-0000-4000-8000-0000000000b2').folder.parent_id, F1, '다른 상위 안이면 같은 이름 가능');
  assert.throws(() => m.addFolderTo(fs, '나'.repeat(41)), /40자/);
  assert.equal(m.renameFolderIn(fs, F3, '라')[2].name, '라');
  assert.throws(() => m.moveFolderTo(fs, F1, F2), /옮길 수 없어요/);
  assert.throws(() => m.moveFolderTo(fs, F1, F1), /옮길 수 없어요/);
  assert.equal(m.moveFolderTo(fs, F1, null), null);
  assert.equal(m.moveFolderTo(fs, F3, F1).find(f => f.id === F3).parent_id, F1);
  const gone = m.removeFolderFrom({folders: fs, boards: [b('b0000002a', '안', F2), b('b0000003a', '위', F1)]}, F1);
  assert.deepEqual(gone.folders.map(f => [f.id, f.parent_id]), [[F2, null], [F3, null]]);
  assert.deepEqual(gone.boards.map(x => x.folder_id), [F2, null]);
  const deep = Array.from({length: 100}, (_, i) => ({id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, name: 'f' + i, parent_id: i ? `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` : null, sort_order: 1024}));
  assert.throws(() => m.addFolderTo(deep, '아래', deep[99].id, '00000000-0000-4000-8000-0000000000c1'), /100단/);
});
test('처음 열 보드와 서버 거절 문구', () => {
  const bs = [b('b0000001a', '아래', F1, 1024), b('b0000002a', '맨위', null, 1024)];
  assert.equal(m.pickBoardIn('b0000001a', bs, folders()), 'b0000001a');
  assert.equal(m.pickBoardIn('all', bs, folders()), 'b0000001a', '나무 맨 위 보드(폴더 안이 먼저)');
  assert.equal(m.pickBoardIn(null, [], []), null);
  assert.match(m.boardErrorText({message: 'BOARD_LIMIT: a workspace can hold 100 boards'}), /100개/);
  assert.match(m.boardErrorText({message: 'BOARD_FOLDER_DEPTH: folders are limited to 100 levels'}), /100단/);
  assert.match(m.boardErrorText({message: 'BOARD_FOLDER_CYCLE: x'}), /자기 안/);
  assert.match(m.boardErrorText({message: 'BOARD_SCOPE: x'}), /찾지 못/);
  assert.match(m.boardErrorText(new Error('boom')), /저장하지 못/);
});
test('migration·짝 파일: 약속(권한·한도·확인 SQL 규칙)', () => {
  const stem = '20261205140000_note_boards_folders';
  const sql = read('supabase/migrations/' + stem + '.sql').replace(/--.*$/gm, '');
  assert.match(sql, /alter table public\.app_note_boards enable row level security/);
  assert.match(sql, /alter table public\.app_note_board_folders enable row level security/);
  assert.doesNotMatch(sql, /\bto (anon|public)\b|security definer|\bforce\b|disable row level/i);
  const grants = [...sql.matchAll(/^grant [^;]*;/gim)].map(x => x[0]);
  assert.ok(grants.length && grants.every(g => /to authenticated;$/.test(g.replace(/\s+/g, ' '))), 'grant는 authenticated만');
  assert.match(sql, /private\.app_is_workspace_owner\(workspace_id\)/);
  assert.match(sql, />= 100/);
  assert.match(sql, /check \(id ~ '\^b\[0-9a-z\]\{6,12\}\$'\)/, '보드 id 모양은 옛 화면 기억·board_id 검사와 같다');
  const pre = read('docs/' + stem + '.precheck.sql');
  assert.match(pre, /^-- expect: recent migrations = 기록$/m);
  for (const k of ['precheck.sql', 'snapshot.sql', 'postcheck.sql', 'rollback.sql', 'summary.md']) assert.ok(read('docs/' + stem + '.' + k).length > 50, k);
  const lines = read('docs/' + stem + '.summary.md').trim().split('\n');
  assert.equal(lines.length, 3);
  ['무엇이 바뀌나:', '잘못되면:', '되돌리는 법:'].forEach((p, i) => assert.ok(lines[i].startsWith(p)));
  assert.match(read('docs/migration-history.md'), /20261205140000_note_boards_folders\.sql/);
});
test('끌어 순서 바꾸기: 사이 값 하나만 바꾸고, 사이가 없으면 다시 매김', () => {
  const items = [b('b0000001a', '가', null, 1024), b('b0000002a', '나', null, 2048), b('b0000003a', '다', null, 3072)];
  assert.deepEqual(m.placeAmong(items, 'b0000003a', 'b0000002a', false), [{id: 'b0000003a', sort_order: 1536}]);
  assert.deepEqual(m.placeAmong(items, 'b0000001a', 'b0000003a', true), [{id: 'b0000001a', sort_order: 4096}]);
  assert.deepEqual(m.placeAmong(items, 'b0000003a', 'b0000001a', false), [{id: 'b0000003a', sort_order: 512}]);
  const tight = [b('b0000001a', '가', null, 1), b('b0000002a', '나', null, 2), b('b0000003a', '다', null, 3)];
  const changes = m.placeAmong(tight, 'b0000003a', 'b0000002a', false);
  assert.deepEqual(changes.map(c => c.id).sort(), ['b0000001a', 'b0000002a', 'b0000003a'].sort());
  assert.equal(changes.find(c => c.id === 'b0000003a').sort_order < changes.find(c => c.id === 'b0000002a').sort_order, true);
  assert.deepEqual(m.placeAmong(items, 'b0000001a', 'bmissing00', false), []);
  assert.deepEqual(m.placeAmong([b('b0000001a', '가')], 'b0000009a', 'b0000001a', true), [{id: 'b0000009a', sort_order: 2048}]);
});
