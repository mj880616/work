// PHOTO-폰폴더나무: 폰 폴더(평평한 relative_path 목록) → 원드라이브와 같은 모양의 나무, 같은 걷기(walkFolderTree).
import test from 'node:test';
import assert from 'node:assert/strict';
import {phoneFolderTree, phoneTreeTotal, phonePickRows, PHONE_TREE_TOP} from '../app/phone-folders-model.mjs';
import {walkFolderTree, photoSubfolders} from '../app/photos-model.mjs';

const rows = tree => { const out = []; walkFolderTree(tree, tree.top.id, (f, depth) => { out.push(`${'  '.repeat(depth)}${f.name}${f.group ? '(묶음)' : `:${f.count}`}`); return true; }); return out; };

test('경로로 나무: 중간 폴더는 묶음 줄(장수 비움), 순서는 앱 순서', () => {
  const t = phoneFolderTree([{id:'Pictures/A/B/', name:'B', count:3}, {id:'DCIM/Camera/', name:'Camera', count:9}, {id:'Pictures/A/B/C/', name:'C', count:2}, {id:'Download/', name:'Download', count:1}]);
  assert.equal(t.src, 'ph');
  assert.deepEqual(rows(t), ['Pictures(묶음)', '  A(묶음)', '    B:3', '      C:2', 'DCIM(묶음)', '  Camera:9', 'Download:1']);
  assert.equal(t.folders.find(f => f.id === 'Pictures/').count, null);
  assert.equal(phoneTreeTotal(t.folders, 'Pictures/A/'), 5);
});
test('사진이 든 폴더가 다른 폴더의 상위면 그 폴더 줄 하나(묶음 줄을 따로 만들지 않음)', () => {
  const t = phoneFolderTree([{id:'Pictures/A/B/', name:'B', count:1}, {id:'Pictures/A/', name:'A', count:4}]);
  assert.deepEqual(rows(t), ['Pictures(묶음)', '  A:4', '    B:1']);
});
test('옛 앱(경로 모양이 아닌 id)·빈 id는 한 층 그대로', () => {
  const t = phoneFolderTree([{id:'Camera', name:'Camera', count:2}, {id:'', name:'폰', count:1}, {id:'Screenshots', name:'스크린샷', count:5}]);
  assert.deepEqual(rows(t), ['Camera:2', '폰:1', '스크린샷:5']);
  assert.ok(t.folders.every(f => f.parent_id === PHONE_TREE_TOP));
});
test('폰 나무는 이름순으로 다시 정렬하지 않는다(지금 폰 폴더 순서 그대로)', () => {
  const t = phoneFolderTree([{id:'Z/', name:'Z', count:1}, {id:'A/', name:'A', count:1}]);
  assert.deepEqual(photoSubfolders(t, PHONE_TREE_TOP).map(f => f.id), ['Z/', 'A/']);
});
test('옮길 곳 목록에 경로 중간 폴더도 들어간다', () => {
  const ids = phonePickRows([{id:'Pictures/A/B/'}]).map(r => r.id);
  assert.deepEqual(ids, ['DCIM/', 'Pictures/', 'Pictures/A/', 'Pictures/A/B/']);
});
// PHOTO-폴더장수합계(요청 4223번): 폴더 줄 장수 = 그 폴더 + 하위 폴더 전체(묶음 줄도 합계, 0으로 보이지 않게).
test('줄마다 total = 그 폴더 + 하위 합계(묶음 포함), 옛 앱 id는 그 폴더 장수 그대로', () => {
  const t = phoneFolderTree([{id:'Pictures/A/B/', name:'B', count:3}, {id:'Pictures/A/', name:'A', count:4}, {id:'Pictures/A/B/C/', name:'C', count:2}, {id:'DCIM/Camera/', name:'Camera', count:9}]);
  const total = id => t.folders.find(f => f.id === id).total;
  assert.equal(total('Pictures/'), 9); assert.equal(total('Pictures/A/'), 9); assert.equal(total('Pictures/A/B/'), 5); assert.equal(total('Pictures/A/B/C/'), 2);
  assert.equal(total('DCIM/'), 9); assert.equal(total('DCIM/Camera/'), 9);
  const old = phoneFolderTree([{id:'Camera', name:'Camera', count:2}, {id:'Camera2', name:'Camera2', count:5}, {id:'X', name:'X'}]);
  assert.deepEqual(old.folders.map(f => f.total), [2, 5, null]);
});
