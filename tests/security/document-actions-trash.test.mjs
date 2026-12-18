import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
// TRASH-자료실자료 ②: 파일을 Drive 휴지통으로 보내고 자료 행을 지우는 길은 휴지통 자료의 영구 삭제(action 'purge')로 옮겼다. [삭제]는 휴지통 표시만(document-actions-document-trash.test.mjs).
import { harness } from '../fixtures/document-actions-harness.mjs';

const drive = calls => calls.filter(c => c.path.includes('googleapis.com/drive/v3/files/'));
const recordDeletes = calls => calls.filter(c => c.method === 'DELETE' && c.path.includes('/rest/v1/'));

test('moves Drive file to trash before removing the library record, with no Drive DELETE', async () => {
  const h = harness();
  assert.equal((await h.purge()).status, 200);
  assert.deepEqual(drive(h.calls).map(c => c.method), ['GET', 'PATCH']);
  assert.deepEqual(JSON.parse(drive(h.calls)[1].body), { trashed: true });
  assert.equal(drive(h.calls).filter(c => c.method === 'DELETE').length, 0);
  assert.equal(recordDeletes(h.calls).length, 2);
  assert.ok(h.calls.indexOf(drive(h.calls)[1]) < h.calls.indexOf(recordDeletes(h.calls)[0]));
});

test('failed trash move leaves the library record and returns an error', async () => {
  const h = harness({ patchStatus: 503 });
  const result = await h.purge();
  assert.equal(result.status, 400);
  assert.equal(result.body.code, 'RESULT_UNKNOWN');
  assert.equal(result.body.drive_result, 'unknown');
  assert.equal(recordDeletes(h.calls).length, 0);
  assert.equal(drive(h.calls).filter(c => c.method === 'DELETE').length, 0);
});

test('already trashed file removes only the library record', async () => {
  const h = harness({ trashed: true });
  assert.equal((await h.purge()).status, 200);
  assert.deepEqual(drive(h.calls).map(c => c.method), ['GET']);
  assert.equal(recordDeletes(h.calls).length, 2);
});

test('missing Drive file at lookup removes the library record without Drive DELETE', async () => {
  const h = harness({ getStatus: 404 });
  assert.equal((await h.purge()).status, 200);
  assert.deepEqual(drive(h.calls).map(c => c.method), ['GET']);
  assert.equal(drive(h.calls).filter(c => c.method === 'DELETE').length, 0);
  assert.equal(recordDeletes(h.calls).length, 2);
});

test('missing Drive file at trash move removes the library record', async () => {
  const h = harness({ patchStatus: 404 });
  assert.equal((await h.purge()).status, 200);
  assert.deepEqual(drive(h.calls).map(c => c.method), ['GET', 'PATCH']);
  assert.equal(recordDeletes(h.calls).length, 2);
});

for (const getStatus of [500, 403]) test(`Drive lookup ${getStatus} leaves the library record`, async () => {
  const h = harness({ getStatus });
  const result = await h.purge();
  assert.equal(result.status, 400);
  assert.equal(result.body.code, 'FAILED');
  assert.equal(recordDeletes(h.calls).length, 0);
});

test('non-owner cannot touch Drive or remove a record', async () => {
  const h = harness({ role: 'member' });
  assert.equal((await h.purge()).status, 400);
  assert.equal(drive(h.calls).length, 0);
  assert.equal(recordDeletes(h.calls).length, 0);
});

// TRASH-자료실자료 ③: 화면의 자료 [삭제]는 모두 휴지통 길(library-trash.js) 하나다. 영구 삭제(purge)는 휴지통 줄의 공용 길(trash-rpc.js)에서만 부른다.
test('every screen deletes documents through the trash path; purge is called only from the shared trash rpc', () => {
  const read = p => readFileSync(new URL(`../../app/${p}`, import.meta.url), 'utf8');
  for (const p of ['library-upload.js', 'meeting-round-detail.js']) {
    assert.match(read(p), /import\('\.\/library-trash\.js'\)/, p);
    assert.doesNotMatch(read(p), /document-actions'[^;]*action:'(delete|delete-many|purge)'/, p);
  }
  assert.match(read('library-trash.js'), /action: 'delete-many'/);
  const callers = readdirSync(new URL('../../app/', import.meta.url)).filter(f => /\.m?js$/.test(f) && /document-actions/.test(read(f)) && /action: ?'purge'/.test(read(f)));
  assert.deepEqual(callers, ['trash-rpc.js']);
});
