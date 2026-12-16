// FOLDSORT2: '정한 순서' 폴더(item_sort='manual')의 바로 안 파일·노트 줄 순서 — 저장한 값 순, 값 없는 줄(정리 뒤 새로 들어온 것)은 맨 위 날짜 최신순.
// 정리하지 않은 폴더는 지금처럼 날짜 최신순. 노트 줄과 파일 줄이 한 줄로 섞인다(같은 정렬). 순수 함수(node --test).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildTree, sortManualFiles} from '../app/library-tree.js';

const doc = (id, date, extra = {}) => ({id, title: id, document_date: date, created_at: date, ...extra});
const sortKey = d => String((d.note ? d.updated_at : d.document_date) || '').slice(0, 10);
const files = (list, id) => list.find(n => n.id === id).files.map(d => d.id);

test('정한 순서 폴더: 값 순 · 값 없는 줄은 맨 위 날짜 최신순 · 노트와 파일이 섞임', () => {
  const folders = [{id: 'm', name: '가상 정리됨', sort_order: 1024, item_sort: 'manual'}, {id: 'd', name: '가상 날짜순', sort_order: 2048, item_sort: null}];
  const docs = [doc('a', '2026-12-01'), doc('b', '2026-12-05'), doc('c', '2026-11-01'), doc('new1', '2026-10-01'), doc('new2', '2026-12-10'),
    {id: 'n1', note: true, title: '노트', updated_at: '2026-12-07T00:00:00Z', order: 2048}, doc('x', '2026-12-01'), doc('y', '2026-12-09')];
  const items = [...['a', 'b', 'c', 'new1', 'new2'].map(id => ({document_id: id, folder_id: 'm'})), {document_id: 'n1', folder_id: 'm'},
    {document_id: 'x', folder_id: 'd'}, {document_id: 'y', folder_id: 'd'}];
  const order = new Map([['a', 3072], ['b', 1024], ['c', 4096], ['x', 1024], ['y', 2048]]);
  const orderOf = d => d.note ? d.order : order.get(d.id) ?? null;
  const tree = buildTree({groupBy: 'folder', docs, folders, items, sortKey, orderOf});
  assert.deepEqual(files(tree, 'm'), ['new2', 'new1', 'b', 'n1', 'a', 'c']);
  assert.deepEqual(files(tree, 'd'), ['y', 'x'], '정리하지 않은 폴더는 값이 있어도 날짜 최신순 그대로');
  // orderOf를 주지 않으면(옛 부름) 정한 순서 폴더도 날짜순 — 화면이 갑자기 바뀌지 않는다.
  assert.deepEqual(files(buildTree({groupBy: 'folder', docs, folders, items, sortKey}), 'm'), ['new2', 'n1', 'b', 'a', 'c', 'new1']);
});

test('sortManualFiles: 같은 값이면 날짜 순서, 숫자가 아닌 값은 값 없음으로', () => {
  const list = [doc('p', '2026-01-01'), doc('q', '2026-02-01'), doc('r', '2026-03-01'), doc('s', '2026-04-01')];
  const v = {p: 5, q: 5, r: 'x', s: null};
  assert.deepEqual(sortManualFiles(list, sortKey, d => v[d.id]).map(d => d.id), ['s', 'r', 'q', 'p']);
});
