// S87-05: 사진을 여러 장 잇달아 올릴 때 다음 장이 앞 사진의 글자 읽기(OCR)를 기다리지 않는다. 합성 데이터만.
import {test} from 'node:test';
import assert from 'node:assert/strict';
const mod = import('../app/basket-upload.js');
const session = {ensure: async () => true, read: () => ({access_token: 't', user: {id: 'u'}})};
const context = {read: () => ({user: {id: 'u'}, workspace: {id: 'w'}})};
const png = id => ({drive_file_id: id, file_name: id + '.png', mime_type: 'image/png', size_bytes: 1});
const batchOf = async (n, names) => { const m = await mod; const b = m.createUploadBatch(n, []); b.entries = names.map(name => ({file: new File(['x'], name, {type: 'image/png'}), kind: 'pending', label: '대기'})); return b; };

test("'hold'로 올린 사진은 글자 읽기를 하지 않고, 마지막 사진('later')을 올린 뒤 모아서 한 번에 읽는다", async () => {
  const m = await mod, read = [];
  const ocr = {enabled: true, capabilities: async () => ({ok: true}), read: async (noteId, fileId) => { read.push(fileId); return {ok: false, code: 'X'}; }};
  const rt = {copyUploadFile: async f => f, session, context};
  let sent = 0, attachments = [];
  const request = async () => { sent++; attachments = [...attachments, png('f' + sent)]; return {ok: true, note_id: 'n-hold', attachments}; };
  for (const [i, more] of [[0, true], [1, true], [2, false]]) {
    const b = await batchOf('n-hold', ['p' + i + '.png']); b.attachments = attachments.slice(0, i);
    await m.uploadNoteFiles('n-hold', b, {rt, request, ocr, photoText: more ? 'hold' : 'later'});
    if (more) assert.deepEqual(read, [], `${i + 1}번째 사진 뒤에는 읽지 않는다`);
  }
  await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(read.sort(), ['f1', 'f2', 'f3']);
});
test("'hold' 사진은 노트 줄을 잡지 않아 다음 사진 올리기가 바로 시작한다(읽기가 느려도)", async () => {
  const m = await mod; const starts = [];
  const ocr = {enabled: true, capabilities: async () => { await new Promise(r => setTimeout(r, 300)); return {ok: true}; }, read: async () => ({ok: false})};
  const rt = {copyUploadFile: async f => f, session, context};
  let sent = 0, attachments = [];
  const request = async () => { sent++; starts.push(Date.now()); attachments = [...attachments, png('g' + sent)]; return {ok: true, note_id: 'n-fast', attachments}; };
  const t0 = Date.now();
  for (const i of [0, 1, 2]) { const b = await batchOf('n-fast', ['q' + i + '.png']); b.attachments = attachments.slice(0, i); await m.uploadNoteFiles('n-fast', b, {rt, request, ocr, photoText: 'hold'}); }
  assert.equal(sent, 3);
  assert.ok(Date.now() - t0 < 250, `세 장이 읽기(300ms)를 기다리지 않고 올라간다: ${Date.now() - t0}ms`);
});
