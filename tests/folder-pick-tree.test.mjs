// NFD1(요청 4248): 펼침 목록 안 폴더 고르기 나무(app/folder-pick-tree.mjs)의 순수 부분 시험. 이름은 모두 지어낸 것.
import test from 'node:test';
import assert from 'node:assert/strict';
import {pickTreeHtml, pickTreeOpen, pickTreeTwist} from '../app/folder-pick-tree.mjs';

const F = [
  {id: 'a', name: '가상 위', parent_id: null, sort_order: 1},
  {id: 'a1', name: '가상 아래', parent_id: 'a', sort_order: 1},
  {id: 'a11', name: '가상 맨아래', parent_id: 'a1', sort_order: 1},
  {id: 'b', name: '가상 옆', parent_id: null, sort_order: 2},
];
const names = html => [...html.matchAll(/class="ft-name" title="([^"]*)"/g)].map(m => m[1]);

test('처음 펼침: 고른 폴더까지의 위 폴더만(고른 폴더 자신은 접힘), 안 골랐으면 모두 접힘', () => {
  assert.deepEqual([...pickTreeOpen(F, 'a11')], ['a', 'a1']);
  assert.deepEqual([...pickTreeOpen(F, 'a1')], ['a']);
  assert.deepEqual([...pickTreeOpen(F, 'a')], []);
  assert.deepEqual([...pickTreeOpen(F, null)], []);
  assert.deepEqual([...pickTreeOpen(F, '없음')], []);
});

test('나무: 접힌 폴더의 하위 줄은 없고, 하위가 있는 줄만 꺾쇠(aria-expanded), 맨 위 \'전체\' 줄은 꺾쇠 없음', () => {
  const closed = pickTreeHtml({folders: F, open: new Set(), current: null, pickAttr: 'data-p', twistAttr: 'data-t'});
  assert.match(closed, /^<div class="ft-pick-tree" role="tree" aria-label="폴더">/);
  assert.deepEqual(names(closed), ['전체', '가상 위', '가상 옆']);
  assert.match(closed, /data-t="a" aria-expanded="false" aria-label="가상 위 펼치기"/);
  assert.doesNotMatch(closed, /data-t="b"/); // 하위 없는 폴더는 꺾쇠 자리만
  assert.match(closed, /data-p="" aria-current="true"/); // '전체'가 고른 줄
  const opened = pickTreeHtml({folders: F, open: pickTreeOpen(F, 'a11'), current: 'a11', pickAttr: 'data-p', twistAttr: 'data-t'});
  assert.deepEqual(names(opened), ['전체', '가상 위', '가상 아래', '가상 맨아래', '가상 옆']);
  assert.match(opened, /data-t="a1" aria-expanded="true" aria-label="가상 아래 접기"/);
  assert.match(opened, /role="treeitem"[^>]*>/);
  assert.match(opened, /aria-selected="true"[^>]*role="treeitem"><span class="ft-tog ft-tog-none" aria-hidden="true"><\/span><button type="button" class="ft-btn ft-main" data-p="a11" aria-current="true"/);
});

test('꺾쇠 누르기 = 펼침 Set만 바꿈(앞 Set은 그대로)', () => {
  const a = new Set(['a']);
  const b = pickTreeTwist(a, 'a1');
  assert.deepEqual([...a], ['a']);
  assert.deepEqual([...b].sort(), ['a', 'a1']);
  assert.deepEqual([...pickTreeTwist(b, 'a')], ['a1']);
});

test('이름은 이스케이프, lead는 고른 줄에만 on', () => {
  const html = pickTreeHtml({folders: [{id: 'x', name: '<가>', parent_id: null}], current: 'x', lead: on => (on ? '<i>V</i>' : '<i></i>')});
  assert.match(html, /&lt;가&gt;/);
  assert.equal((html.match(/<i>V<\/i>/g) || []).length, 1);
});
