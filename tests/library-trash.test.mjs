// TRASH-자료실자료 ③(이슈 3636): 업무 자료 휴지통의 화면 쪽 규칙 — 공용 trash-actions(여럿 한 요청)·trash-rpc(서버 영구 삭제)·project-trash-model(글). 서버는 가짜 runtime, 이름은 모두 가짜.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deleteManyToTrash} from '../app/trash-actions.js';
import {purgeDocuments, purgeFromTrashKind, PURGE_CHUNK} from '../app/trash-rpc.js';
import {normalizeTrashRows, otherDeleteText, restoredText, purgeConfirmText, otherDeleteBlockedText, TRASH_STATE} from '../app/project-trash-model.mjs';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
function fakeServer({known = true, fail = [], purge = null} = {}) {
  const calls = [], trash = new Set();
  return {calls, trash, api: async (path, o = {}) => {
    calls.push({path, body: o.body});
    if (path.endsWith('app_trash_list')) {
      if (!known) throw Object.assign(new Error('TRASH_KIND_UNKNOWN'), {status: 400});
      return [...trash].map(id => ({kind: 'document', id, title: '가짜 ' + id, deleted_at: '2026-12-18T00:00:00Z'}));
    }
    if (path.endsWith('app_trash_restore')) { trash.delete(o.body.p_id); return {ok: true}; }
    if (o.body?.action === 'purge') return purge ? purge(o.body.document_ids) : {ok: true, results: o.body.document_ids.map(id => ({id, ok: true}))};
    throw new Error('unexpected ' + path);
  }, move: ids => { for (const id of ids) if (!fail.includes(id)) trash.add(id); }};
}

test('휴지통을 모르는 서버(DB 적용 전)면 지우기 요청을 보내지 않고 준비 중을 알린다', async () => {
  const rt = fakeServer({known: false}), said = []; let sent = 0;
  const r = await deleteManyToTrash({kind: 'document', ids: ['a'], rt, notify: t => said.push(t), removeMany: async () => { sent++; }});
  assert.equal(r.status, 'blocked'); assert.equal(sent, 0);
  assert.match(said[0], /업무 자료 휴지통은 준비 중입니다/);
  assert.equal(said[0], otherDeleteBlockedText('document', TRASH_STATE.MISSING));
});

test('여럿은 removeMany 한 번으로 보내고, 휴지통 목록에서 확인된 것만 옮긴 것으로 본다', async () => {
  const rt = fakeServer({fail: ['b']}), sent = []; let reloads = 0;
  const r = await deleteManyToTrash({kind: 'document', ids: ['a', 'b', 'a', 'c'], rt, removeMany: async ids => { sent.push(ids); rt.move(ids); }, afterChange: async () => { reloads++; }});
  assert.deepEqual(sent, [['a', 'b', 'c']]);
  assert.equal(r.status, 'moved'); assert.deepEqual(r.moved, ['a', 'c']); assert.equal(reloads, 1);
});

test('요청이 실패로 보여도 휴지통에 들어갔으면 옮긴 것, 하나도 안 들어갔으면 실패', async () => {
  const lost = fakeServer();
  assert.equal((await deleteManyToTrash({kind: 'document', ids: ['a'], rt: lost, removeMany: async ids => { lost.move(ids); throw new Error('timeout'); }})).status, 'partial');
  const refused = fakeServer(), said = [];
  const r = await deleteManyToTrash({kind: 'document', ids: ['a'], rt: refused, notify: t => said.push(t), removeMany: async () => { throw new Error('denied'); }});
  assert.equal(r.status, 'failed'); assert.deepEqual(said, []);
});

test('영구 삭제는 서버 함수로 묶어 보내고 자료마다 결과를 본다', async () => {
  const ids = Array.from({length: PURGE_CHUNK + 3}, (_, i) => 'd' + i), rt = fakeServer();
  const r = await purgeDocuments(ids, rt);
  assert.deepEqual([r.ok, r.done.length, r.message], [true, ids.length, '']);
  assert.deepEqual(rt.calls.map(c => c.body.document_ids.length), [PURGE_CHUNK, 3]);
  assert.ok(rt.calls.every(c => c.path === '/functions/v1/document-actions'), 'DB 함수 app_trash_purge를 부르지 않는다');
  const gone = fakeServer({purge: part => ({ok: true, results: part.map(id => ({id, ok: false, code: 'NOT_FOUND'}))})});
  assert.equal((await purgeFromTrashKind('document', 'x', gone)).ok, true, '이미 없는 자료는 지워진 것');
});

test('영구 삭제 실패: 된 것은 빼고 까닭을 한 줄로, 답이 없으면 결과를 모른다고 한다', async () => {
  const some = fakeServer({purge: part => ({ok: true, stopped: true, results: part.map((id, i) => i ? {id, ok: false, code: i === 1 ? 'DRIVE_AUTH' : 'SKIPPED'} : {id, ok: true})})});
  const r = await purgeDocuments(['a', 'b', 'c'], some);
  assert.deepEqual([r.ok, r.done, r.message], [false, ['a'], 'Google Drive 연결을 확인한 뒤 다시 시도해 주세요.']);
  const none = fakeServer({purge: () => { throw new Error('network'); }});
  assert.match((await purgeDocuments(['a'], none)).message, /결과를 확인하지 못했어요/);
});

test('글: 줄 이름·되살림·영구 삭제 확인', () => {
  const [a, b, c] = normalizeTrashRows([{kind: 'document', id: '1', title: ' 가짜 제목 ', file_name: 'x.pdf'}, {kind: 'document', id: '2', title: '', file_name: 'y.pdf'}, {kind: 'document', id: '3'}], 'document');
  assert.deepEqual([a.name, b.name, c.name], ['가짜 제목', 'y.pdf', '이름 없는 자료']);
  assert.equal(otherDeleteText('document').moved, '자료를 휴지통으로 옮겼어요.');
  assert.equal(restoredText('document'), '자료를 되살렸어요.');
  assert.match(purgeConfirmText(a), /^“가짜 제목” 자료를 영구 삭제할까요\?\n.*Drive 휴지통으로 가요/);
});

test('묶음 크기는 서버 한도(50)보다 작고, 화면은 공용 휴지통 창을 쓴다', () => {
  const src = read('../app/library-trash.js');
  const max = Number(read('../supabase/functions/document-actions/index.ts').match(/const DOCUMENTS_MAX = (\d+)/)[1]);
  assert.ok(Number(src.match(/TRASH_CHUNK = (\d+)/)[1]) <= max); assert.ok(PURGE_CHUNK <= max);
  assert.match(src, /createTrashSheet\(/);
});
