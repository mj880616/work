// FOLDER-순서·색 ③-1(S49-47): app/library-folder-data.js — 폴더 읽기(color 칸이 없는 옛 서버면 칸 없이 다시 읽음)와 색 쓰기(서버 함수, 1~8·null만). 네트워크 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readLibraryFolders,setLibraryFolderColor,readLibraryFolderItems,setFolderItemOrder} from '../app/library-folder-data.js';

test('읽기: color 칸 포함으로 먼저 읽고, 칸이 없어 400이면 칸 없이 다시 읽는다. 그 밖의 오류는 그대로 던진다', async () => {
  const urls = [];
  const rows = [{id: 'a'}];
  const ok = await readLibraryFolders(async url => { urls.push(url); return [{id: 'a', color: 3}]; }, 'ws 1');
  assert.deepEqual(ok, [{id: 'a', color: 3}]);
  assert.match(urls[0], /workspace_id=eq\.ws%201&select=id,project_id,parent_id,name,sort_order,created_at,color,item_sort&order=sort_order\.asc,created_at\.asc/);
  urls.length = 0;
  // FOLDSORT2: item_sort 칸이 아직 없으면(적용 전) color까지만, color도 없으면 칸 없이.
  const mid = await readLibraryFolders(async url => { urls.push(url); if (/item_sort/.test(url)) throw Object.assign(new Error('column app_library_folders.item_sort does not exist'), {status: 400, code: '42703'}); return rows; }, 'w');
  assert.deepEqual(mid, rows);
  assert.equal(urls.length, 2);
  assert.match(urls[1], /select=id,project_id,parent_id,name,sort_order,created_at,color&/);
  urls.length = 0;
  const old = await readLibraryFolders(async url => { urls.push(url); if (/,color/.test(url)) throw Object.assign(new Error('column does not exist'), {status: 400, code: '42703'}); return rows; }, 'w');
  assert.deepEqual(old, rows);
  assert.equal(urls.length, 3);
  assert.doesNotMatch(urls[2], /color/);
  await assert.rejects(readLibraryFolders(async () => { throw Object.assign(new Error('network down'), {status: 503}); }, 'w'), /network down/);
});

test('색 쓰기: 서버 함수 한 번(owner 판정은 서버), 1~8 또는 null만, 응답이 ok가 아니면 실패', async () => {
  const calls = [];
  const api = async (path, opt) => { calls.push({path, body: opt.body, method: opt.method, singleFlight: opt.singleFlight}); return {ok: true}; };
  assert.equal(await setLibraryFolderColor(api, 'f1', 4), 4);
  assert.equal(await setLibraryFolderColor(api, 'f1', null), null);
  assert.deepEqual(calls[0], {path: '/rest/v1/rpc/app_library_folder_set_color', body: {p_id: 'f1', p_color: 4}, method: 'POST', singleFlight: false});
  for (const bad of [0, 9, 1.5, '3', undefined, NaN]) await assert.rejects(setLibraryFolderColor(api, 'f1', bad), /폴더 색을 확인하지 못했어요/);
  assert.equal(calls.length, 2, '틀린 값은 서버로 보내지 않는다');
  await assert.rejects(setLibraryFolderColor(async () => ({ok: false}), 'f1', 2), /저장하지 못했어요/);
  await assert.rejects(setLibraryFolderColor(async () => null, 'f1', 2), /저장하지 못했어요/);
});

test('FOLDSORT2 연결 줄 읽기: 순서 값(sort_order)까지 읽고, 칸이 없는 서버(400)면 처음부터 칸 없이 다시 읽는다', async () => {
  const urls = [];
  const rows = await readLibraryFolderItems(async url => { urls.push(url); return [{document_id: 'd1', folder_id: 'f1', sort_order: 1024}]; }, 'w');
  assert.deepEqual(rows, [{document_id: 'd1', folder_id: 'f1', sort_order: 1024}]);
  assert.match(urls[0], /select=document_id,folder_id,sort_order&/);
  urls.length = 0;
  const old = await readLibraryFolderItems(async url => { urls.push(url); if (/sort_order&/.test(url)) throw Object.assign(new Error('column app_library_folder_items.sort_order does not exist'), {status: 400, code: '42703'}); return [{document_id: 'd1', folder_id: 'f1'}]; }, 'w');
  assert.deepEqual(old, [{document_id: 'd1', folder_id: 'f1'}]);
  assert.equal(urls.length, 2);
  assert.match(urls[1], /select=document_id,folder_id&.*offset=0$/);
  await assert.rejects(readLibraryFolderItems(async () => { throw Object.assign(new Error('network down'), {status: 503}); }, 'w'), /network down/);
});

test('FOLDSORT2 순서 쓰기: 서버 함수 한 번(폴더 표시 + 그 폴더 파일 순서 값), null은 값 비움, 응답이 ok가 아니면 실패', async () => {
  const calls = [];
  const api = async (path, opt) => { calls.push({path, body: opt.body, method: opt.method}); return {ok: true, updated: 2}; };
  await setFolderItemOrder(api, 'f1', true, [{document_id: 'd1', sort_order: 1024}, {document_id: 'd2'}]);
  assert.deepEqual(calls[0], {path: '/rest/v1/rpc/app_library_folder_order', method: 'POST', body: {p_id: 'f1', p_manual: true, p_items: [{document_id: 'd1', sort_order: 1024}, {document_id: 'd2', sort_order: null}]}});
  await assert.rejects(setFolderItemOrder(async () => ({ok: false}), 'f1', false, []), /저장하지 못했어요/);
});
