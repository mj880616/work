import test from 'node:test';
import assert from 'node:assert/strict';
// TRASH-화면2: 담당조직·사업 보고 [삭제]의 공용 동작(trash-actions.js). 서버는 가짜 runtime으로 흉내 낸다. 이름은 모두 가짜다.
import {deleteToTrash, deleteManyToTrash, readTrashKind} from '../app/trash-actions.js';

function fakeRuntime({oldFunction = false, landed = true, listFails = false} = {}) {
  const calls = [];
  const rows = [];
  return {
    calls,
    rows,
    api: async (path, options = {}) => {
      calls.push({path, method: options.method || 'GET', body: options.body});
      if (path.endsWith('app_trash_list')) {
        if (listFails) throw Object.assign(new Error('boom'), {status: 500});
        if (oldFunction) throw Object.assign(new Error('TRASH_KIND_UNKNOWN'), {status: 400, code: '22023'});
        return rows.map((id) => ({kind: options.body.p_kind, id, name: '합성', deleted_at: '2026-10-25T00:00:00Z'}));
      }
      if (options.method === 'DELETE') { if (landed) rows.push('x1'); return null; }
      return {ok: true};
    },
  };
}
const deletes = (rt) => rt.calls.filter((c) => c.method === 'DELETE');

test('DB 적용 전(옛 함수): 준비 중을 알리고 확인창도 DELETE 요청도 없다', async () => {
  const rt = fakeRuntime({oldFunction: true});
  const said = []; let asked = 0;
  const result = await deleteToTrash({kind: 'organization', id: 'x1', name: '합성', rt, ask: () => { asked++; return true; }, notify: (m) => said.push(m), remove: () => rt.api('/rest/v1/app_suborganizations?id=eq.x1', {method: 'DELETE'})});
  assert.equal(result.status, 'blocked');
  assert.equal(asked, 0);
  assert.deepEqual(deletes(rt), []);
  assert.match(said[0], /담당조직 휴지통은 준비 중입니다/);
});

test('목록을 읽지 못하면(일시 실패) 삭제하지 않고 다시 시도하라고 알린다', async () => {
  const rt = fakeRuntime({listFails: true});
  const said = [];
  const result = await deleteToTrash({kind: 'report', id: 'x1', name: '합성', rt, ask: () => true, notify: (m) => said.push(m), remove: () => rt.api('/x', {method: 'DELETE'})});
  assert.equal(result.status, 'blocked');
  assert.deepEqual(deletes(rt), []);
  assert.match(said[0], /확인하지 못해 삭제하지 않았어요/);
});

test('확인창에서 취소하면 DELETE 요청이 없다', async () => {
  const rt = fakeRuntime();
  const asks = [];
  const result = await deleteToTrash({kind: 'report', id: 'x1', name: '합성 보고', rt, ask: (t) => { asks.push(t); return false; }, remove: () => rt.api('/x', {method: 'DELETE'})});
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(deletes(rt), []);
  assert.match(asks[0], /“합성 보고” 사업 보고를 휴지통으로 옮길까요/);
});

test('휴지통에 도착한 것을 목록으로 확인한 뒤에만 moved, 그 뒤 화면 다시 읽기', async () => {
  const rt = fakeRuntime();
  const order = [];
  const result = await deleteToTrash({kind: 'organization', id: 'x1', name: '합성', rt, ask: () => true,
    remove: async () => { order.push('delete'); return rt.api('/rest/v1/app_suborganizations?id=eq.x1', {method: 'DELETE'}); },
    closeBefore: () => order.push('close'), afterChange: async () => { order.push('reload'); }});
  assert.equal(result.status, 'moved');
  assert.deepEqual(order, ['delete', 'close', 'reload']);
  assert.equal(deletes(rt).length, 1);
  const lists = rt.calls.filter((c) => c.path.endsWith('app_trash_list'));
  assert.equal(lists.length, 2, '삭제 전 확인 1번, 삭제 뒤 확인 1번');
  assert.ok(lists.every((c) => c.body.p_kind === 'organization'));
});

test('삭제 뒤 목록에 없으면 휴지통에 들어갔다고 말하지 않는다', async () => {
  const rt = fakeRuntime({landed: false});
  const said = [];
  const result = await deleteToTrash({kind: 'report', id: 'x1', name: '합성', rt, ask: () => true, notify: (m) => said.push(m), remove: () => rt.api('/x', {method: 'DELETE'})});
  assert.equal(result.status, 'unconfirmed');
  assert.match(said[0], /휴지통에서 확인하지 못했어요/);
  assert.doesNotMatch(said.join(), /옮겼습니다/);
});

test('삭제 요청이 실패하면 failed로 알린다', async () => {
  const rt = fakeRuntime();
  const result = await deleteToTrash({kind: 'report', id: 'x1', name: '합성', rt, ask: () => true, remove: async () => { throw new Error('권한 없음'); }});
  assert.equal(result.status, 'failed');
  assert.equal(result.error.message, '권한 없음');
});

test('readTrashKind: 배열이면 ready, 종류 거절이면 missing', async () => {
  assert.equal((await readTrashKind('report', fakeRuntime())).state, 'ready');
  assert.equal((await readTrashKind('report', fakeRuntime({oldFunction: true}))).state, 'missing');
  assert.equal((await readTrashKind('report', fakeRuntime({listFails: true}))).state, 'failed');
});

test('업무 자료 폴더: 확인창에 아래 폴더·자료 수가 실리고, 휴지통 목록으로 확인한 뒤에만 이동 안내와 되돌리기를 낸다', async () => {
  const rt = fakeRuntime();
  let confirmText = ''; const removed = [];
  const result = await deleteToTrash({kind: 'library_folder', id: 'x1', name: '합성 폴더', detail: {folders: 2, files: 3}, rt,
    ask: (t) => { confirmText = t; return true; }, notify: () => {}, remove: async () => { removed.push('x1'); await rt.api('/rest/v1/app_library_folders?id=eq.x1', {method: 'DELETE'}); }});
  assert.equal(result.status, 'moved');
  assert.match(confirmText, /“합성 폴더” 폴더를 휴지통으로 옮길까요\?\n아래 폴더 2개·자료 3개도 함께 들어가고/);
  assert.deepEqual(removed, ['x1']);
  assert.ok(rt.calls.filter((c) => c.path.endsWith('app_trash_list')).every((c) => c.body.p_kind === 'library_folder'));
  assert.equal(rt.calls.filter((c) => c.path.endsWith('app_trash_list')).length, 2);
});

test('업무 자료 폴더: DB 적용 전(옛 함수)이면 준비 중만 알리고 확인창도 DELETE도 없다', async () => {
  const rt = fakeRuntime({oldFunction: true});
  const said = []; let asked = 0;
  const result = await deleteToTrash({kind: 'library_folder', id: 'x1', name: '합성 폴더', rt, ask: () => { asked++; return true; }, notify: (m) => said.push(m), remove: () => rt.api('/x', {method: 'DELETE'})});
  assert.equal(result.status, 'blocked');
  assert.equal(asked, 0);
  assert.deepEqual(deletes(rt), []);
  assert.match(said[0], /업무 자료 폴더 휴지통은 준비 중입니다/);
});

// 요청 3885(UI-바로반영) 4묶음: hide·show를 주면 확인 뒤 곧바로 줄을 빼고, 서버 일은 뒤에서(공용 quick-act.js).
test('바로 반영: 확인 뒤 지우기 요청이 끝나기 전에 줄이 빠지고 결과가 먼저 돌아온다, 서버 확인 뒤 목록 다시 읽기', async () => {
  const rt = fakeRuntime();
  let release; const gate = new Promise((r) => { release = r; });
  const seen = []; let reloads = 0;
  const result = await deleteToTrash({kind: 'organization', id: 'x1', name: '합성', rt, ask: () => true,
    hide: () => seen.push('hide'), show: () => seen.push('show'), afterChange: async () => { reloads++; },
    remove: async () => { await gate; return rt.api('/rest/v1/app_suborganizations?id=eq.x1', {method: 'DELETE'}); }});
  assert.equal(result.status, 'moved');
  assert.deepEqual(seen, ['hide']);
  assert.equal(deletes(rt).length, 0, '아직 서버 답을 기다리지 않았다');
  release();
  assert.equal(await result.sent, 'landed');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(deletes(rt).length, 1);
  assert.deepEqual(seen, ['hide']);
  assert.equal(reloads, 1);
});

test('바로 반영: 서버가 거절하면 줄을 다시 보이고(show) 결과는 rejected', async () => {
  const rt = fakeRuntime({landed: false});
  const seen = [];
  const result = await deleteToTrash({kind: 'report', id: 'x1', name: '합성', rt, ask: () => true,
    hide: () => seen.push('hide'), show: () => seen.push('show'),
    remove: async () => { throw Object.assign(new Error('denied'), {status: 403}); }});
  assert.equal(result.status, 'moved');
  assert.equal(await result.sent, 'rejected');
  assert.deepEqual(seen, ['hide', 'show']);
});

test('바로 반영: 지우기 요청이 실패로 보여도 휴지통에 이미 들어갔으면 성공(다시 보내지 않음)', async () => {
  const rt = fakeRuntime();
  const seen = [];
  const result = await deleteToTrash({kind: 'library_folder', id: 'x1', name: '합성', rt, ask: () => true,
    hide: () => seen.push('hide'), show: () => seen.push('show'),
    remove: async () => { await rt.api('/x', {method: 'DELETE'}); throw new Error('network lost'); }});
  assert.equal(await result.sent, 'landed');
  assert.deepEqual(seen, ['hide']);
  assert.equal(deletes(rt).length, 1);
});

test('준비 확인은 지울 때마다 한다 — 중간에 휴지통이 없어지면(DB 되돌리기) 지우기 요청을 보내지 않는다', async () => {
  const rt = fakeRuntime();
  await deleteToTrash({kind: 'organization', id: 'x1', name: '합성', rt, ask: () => true, hide: () => {}, remove: () => rt.api('/x', {method: 'DELETE'})});
  const before = deletes(rt).length;
  const gone = fakeRuntime({oldFunction: true}); rt.api = gone.api;
  const said = [];
  const result = await deleteToTrash({kind: 'organization', id: 'x2', name: '합성', rt, ask: () => true, hide: () => {}, notify: (m) => said.push(m), remove: () => rt.api('/x', {method: 'DELETE'})});
  assert.equal(result.status, 'blocked');
  assert.equal(deletes(rt).length, before);
});

// TRASH-저장한글 + 요청 3885(UI-바로반영): 여럿 지우기도 서버를 기다리지 않고 곧바로 빼고, 휴지통에 들어가지 못한 줄만 다시 보인다.
function manyRuntime({refuse = []} = {}) {
  const calls = [], rows = [];
  return {calls, rows, api: async (path, options = {}) => {
    calls.push({path, method: options.method || 'GET'});
    if (path.endsWith('app_trash_list')) return rows.map((id) => ({kind: options.body.p_kind, id, title: '합성', deleted_at: '2026-12-12T00:00:00Z'}));
    if (options.method === 'DELETE') { const id = path.match(/id=eq\.([^&]+)/)[1]; if (refuse.includes(id)) throw Object.assign(new Error('denied'), {status: 403}); rows.push(id); return null; }
    return {ok: true};
  }};
}
test('여럿 바로 반영: 지우기 요청이 끝나기 전에 고른 줄이 모두 빠지고, 서버 확인 뒤 들어간 줄 목록이 돌아온다', async () => {
  const rt = manyRuntime();
  let release; const gate = new Promise((r) => { release = r; });
  const seen = []; let reloads = 0;
  const result = await deleteManyToTrash({kind: 'reading', ids: ['r1', 'r2'], rt, hide: (ids) => seen.push(['hide', ...ids]), show: (ids) => seen.push(['show', ...ids]),
    afterChange: async () => { reloads++; }, remove: async (id) => { await gate; return rt.api(`/rest/v1/app_reading_items?id=eq.${id}`, {method: 'DELETE'}); }});
  assert.equal(result.status, 'moved');
  assert.deepEqual(seen, [['hide', 'r1', 'r2']]);
  assert.equal(deletes(rt).length, 0, '아직 서버 답을 기다리지 않았다');
  release();
  assert.deepEqual(await result.sent, ['r1', 'r2']);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(deletes(rt).length, 2);
  assert.deepEqual(seen, [['hide', 'r1', 'r2']]);
  assert.equal(reloads, 1);
});
test('여럿 바로 반영: 일부만 거절되면 그 줄만 다시 보이고 알린다, 모두 거절이면 전부 다시 보인다', async () => {
  const rt = manyRuntime({refuse: ['r2']});
  const seen = [], said = [];
  const result = await deleteManyToTrash({kind: 'reading', ids: ['r1', 'r2'], rt, notify: (m) => said.push(m), hide: (ids) => seen.push(['hide', ...ids]), show: (ids) => seen.push(['show', ...ids]),
    remove: (id) => rt.api(`/rest/v1/app_reading_items?id=eq.${id}`, {method: 'DELETE'})});
  assert.deepEqual(await result.sent, ['r1']);
  assert.deepEqual(seen, [['hide', 'r1', 'r2'], ['show', 'r2']]);
  assert.equal(said.length, 1);
  const rt2 = manyRuntime({refuse: ['r1']}), seen2 = [];
  const all = await deleteManyToTrash({kind: 'reading', ids: ['r1'], rt: rt2, hide: (ids) => seen2.push(['hide', ...ids]), show: (ids) => seen2.push(['show', ...ids]),
    remove: (id) => rt2.api(`/rest/v1/app_reading_items?id=eq.${id}`, {method: 'DELETE'})});
  assert.deepEqual(await all.sent, []);
  assert.deepEqual(seen2, [['hide', 'r1'], ['show', 'r1']]);
});

