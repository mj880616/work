import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {liveReceiveFolder, receiveWish} from '../../supabase/functions/_shared/receive-folder.mjs';

// PC-끌어놓기세칸 ①(사용자 결정 2026-11-30): 자료실 길(library-files)의 receive=required는 받는 폴더('잡동사니')가 켜져 있을 때만 받는다.
// 켜짐 판정은 넣기 뒤 트리거와 같은 규칙(내 프로필 칸 → 같은 작업공간·휴지통 아닌 폴더). 요청의 폴더 id는 읽지 않는다.
const WS = '10000000-0000-4000-8000-000000000001', OTHER = '10000000-0000-4000-8000-000000000002';
const FOLDER = '30000000-0000-4000-8000-000000000001';
const form = fields => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); return f; };

function admin({receive = FOLDER, folder = {id: FOLDER, workspace_id: WS, deleted_at: null}, fail = ''} = {}) {
  const reads = [];
  return {reads, from: table => {
    const filters = [];
    const b = {select: () => b, eq: (k, v) => { filters.push([k, v]); return b; }, is: (k, v) => { filters.push([k, v]); return b; },
      maybeSingle: async () => {
        reads.push({table, filters});
        if (fail === table) return {data: null, error: {code: 'XX000'}};
        if (table === 'app_profiles') return {data: filters.some(([k, v]) => k === 'user_id' && v === 'owner-user') ? {library_receive_folder: receive} : null, error: null};
        if (table === 'app_library_folders') {
          const hit = folder && filters.every(([k, v]) => (folder[k] ?? null) === v);
          return {data: hit ? {id: folder.id} : null, error: null};
        }
        throw new Error('unexpected table ' + table);
      }};
    return b;
  }};
}

test('receive wish: only "required" is accepted, and never together with another library path', () => {
  assert.deepEqual(receiveWish(form({})), {ok: true, wish: null});
  assert.deepEqual(receiveWish(form({receive: 'required'})), {ok: true, wish: 'required'});
  for (const fields of [{receive: 'yes'}, {receive: ''}, {receive: 'required', project_id: 'x'}, {receive: 'required', meeting_id: 'x'},
    {receive: 'required', replace_document_id: 'x'}, {receive: 'required', mode: 'record_line'}]) assert.equal(receiveWish(form(fields)).ok, false, JSON.stringify(fields));
});

test('the receive folder is on only when it is this workspace\'s live folder', async () => {
  assert.deepEqual(await liveReceiveFolder(admin(), 'owner-user', WS), {status: 'on', id: FOLDER});
  assert.deepEqual(await liveReceiveFolder(admin({receive: null}), 'owner-user', WS), {status: 'off'}, 'turned off');
  assert.deepEqual(await liveReceiveFolder(admin({folder: {id: FOLDER, workspace_id: OTHER, deleted_at: null}}), 'owner-user', WS), {status: 'off'}, 'another workspace');
  assert.deepEqual(await liveReceiveFolder(admin({folder: {id: FOLDER, workspace_id: WS, deleted_at: 't'}}), 'owner-user', WS), {status: 'off'}, 'in the trash');
  assert.deepEqual(await liveReceiveFolder(admin({folder: null}), 'owner-user', WS), {status: 'off'}, 'gone');
  assert.deepEqual(await liveReceiveFolder(admin(), 'someone-else', WS), {status: 'off'}, 'no profile row');
  assert.deepEqual(await liveReceiveFolder(admin({receive: 'not-a-uuid'}), 'owner-user', WS), {status: 'error'});
  assert.deepEqual(await liveReceiveFolder(admin({fail: 'app_profiles'}), 'owner-user', WS), {status: 'error'});
  assert.deepEqual(await liveReceiveFolder(admin(), 'owner-user', 'not-a-workspace'), {status: 'error'});
  const a = admin(); await liveReceiveFolder(a, 'owner-user', WS);
  assert.deepEqual(a.reads.at(-1).filters.map(([k]) => k).sort(), ['deleted_at', 'id', 'workspace_id']);
});

test('library-files checks the wish after the owner check and before any Drive request or document row', () => {
  const src = readFileSync(new URL('../../supabase/functions/library-files/index.ts', import.meta.url), 'utf8');
  const owner = src.indexOf('const wm=await workspaceFor(user.id);'), wish = src.indexOf('receiveWish(form)');
  const live = src.indexOf('liveReceiveFolder(admin,user.id,wm.workspace_id)'), off = src.indexOf("code:'receive_folder_off'");
  const token = src.indexOf('const token=await driveToken(wm.workspace_id);'), insert = src.indexOf("from('app_documents').insert(");
  for (const [name, at] of Object.entries({owner, wish, live, off, token, insert})) assert.ok(at > 0, name);
  assert.ok(owner < wish && wish < live && live < off && off < token && token < insert);
  assert.ok(off < src.indexOf("mode')||'')==='record_line'"), 'refused before the one-line suggestion path too');
});
