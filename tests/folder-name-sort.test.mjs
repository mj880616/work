// FOLDSORT112: 폴더 ⋯ [이름 순으로 정리] — 자연 정렬 계산·메뉴 줄·저장 길(순서 칸 sort_order, 새 표 없음).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nameSortPlan, naturalNameCompare} from '../app/folder-name-sort.mjs';
import {folderRowItems, FOLDER_ROW_LABEL} from '../app/folder-row-menu.mjs';
import {menuRuleIssues, MENU_WORDS} from '../app/menu-words.mjs';

const F = (id, name, sort_order) => ({id, name, sort_order});
const applied = (sibs, plan) => sibs.map(f => ({...f, sort_order: plan.find(p => p.id === f.id)?.sort_order ?? f.sort_order})).sort((a, b) => a.sort_order - b.sort_order).map(f => f.name);

test("자연 정렬: '2차' < '10차', 숫자·한글·영문이 섞여도 사람이 읽는 순서", () => {
  const sibs = [F('a', '가상 10차', 1024), F('b', '가상 2차', 2048), F('c', '가상 1차', 3072), F('d', '가상 하나', 4096), F('e', 'Alpha 가상', 5120)];
  assert.deepEqual(applied(sibs, nameSortPlan(sibs)), ['가상 1차', '가상 2차', '가상 10차', '가상 하나', 'Alpha 가상']);
  assert.ok(naturalNameCompare('2차', '10차') < 0);
  assert.ok(naturalNameCompare('file9', 'file10') < 0);
  assert.equal(naturalNameCompare('ABC', 'abc'), 0, '대소문자는 같게');
});

test('이미 이름 순이면 저장할 것이 없다 · 같은 이름은 지금 순서 유지 · 값은 1024 간격 한 벌', () => {
  assert.deepEqual(nameSortPlan([F('a', '가', 1024), F('b', '나', 2048)]), []);
  assert.deepEqual(nameSortPlan([F('a', '가', 5), F('b', '나', 5)]), [], '순서 값이 같아도 차례가 이미 이름 순이면 바꾸지 않는다');
  const same = [F('x', '같음', 1024), F('y', '같음', 2048), F('z', '가', 3072)];
  assert.deepEqual(nameSortPlan(same), [{id: 'z', sort_order: 1024}, {id: 'x', sort_order: 2048}, {id: 'y', sort_order: 3072}]);
});

test('메뉴: 색 선택… 아래에 [이름 순으로 정리] 한 줄, 켠 화면에서만', () => {
  assert.equal(MENU_WORDS.nameSort, '이름 순으로 정리');
  const on = folderRowItems({newFolder: true, rename: true, move: true, color: true, nameSort: true, delete: true});
  assert.deepEqual(on.map(x => x.label), ['새 폴더', '이름 바꾸기', '폴더로 옮기기…', '색 선택…', '이름 순으로 정리', '삭제']);
  assert.equal(folderRowItems({color: true, delete: true}).some(x => x.key === 'nameSort'), false);
  assert.equal(FOLDER_ROW_LABEL.nameSort, '이름 순으로 정리');
  assert.deepEqual(menuRuleIssues(on), []);
});

test('저장 길: 끌어서 순서 바꾸기와 같은 sort_order PATCH뿐(새 저장소 없음), 되돌리기 있음', () => {
  const lib = readFileSync('app/library-folders.js', 'utf8');
  const fn = lib.slice(lib.indexOf('async function nameSortFolder'), lib.indexOf('async function dragMoveFolder'));
  assert.match(fn, /api\(T_FOLDERS\+where\(p\.id\),\{method:'PATCH',prefer:'return=minimal',body:\{sort_order:p\.sort_order\}\}\)/);
  assert.match(fn, /이름 순으로 정리했어요 ·/);
  assert.match(fn, /undo:/);
  assert.doesNotMatch(fn, /localStorage|\/rest\/v1\/(?!app_library_folders)/);
  assert.match(lib, /action==='namesort'\)void nameSortFolder\(id\)/);
});
