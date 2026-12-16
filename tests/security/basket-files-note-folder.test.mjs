import test from 'node:test';
import assert from 'node:assert/strict';

// NOTE-파일붙이기: basket-files puts a note's (kind=note) files into "노트 첨부" inside the private "Web2 바구니" root.
// The folder is chosen from the stored row, never from the request; a shared folder is refused before any upload;
// updates (basket), diary rows and new rows keep using the root folder. Real handler + shared Drive code; only the
// Supabase SDK boundary and Google Drive HTTP are modeled.
const WS = '10000000-0000-4000-8000-000000000001';
const NOTE = '20000000-0000-4000-8000-000000000001';
const ROOT = 'basket-root', CHILD = 'note-files-folder';
const FOLDER = 'application/vnd.google-apps.folder';
const owner = [{type: 'user', role: 'owner'}];

function harness({kind = 'note', child = 'none', note = true, attachments = []} = {}) {
  const files = new Map([[ROOT, {id: ROOT, name: 'Web2 바구니', mimeType: FOLDER, ownedByMe: true, trashed: false, parents: ['my-root'], permissions: owner}]]);
  if (child !== 'none') files.set(CHILD, {id: CHILD, name: '노트 첨부', mimeType: FOLDER, ownedByMe: true, trashed: false,
    parents: [child === 'elsewhere' ? 'other-parent' : ROOT],
    permissions: child === 'shared' ? [...owner, {type: 'anyone', role: 'reader'}] : child === 'hidden' ? undefined : owner});
  const calls = {uploads: [], created: [], writes: [], deleted: []};
  const state = {note: note ? {id: NOTE, workspace_id: WS, kind, raw_text: '', attachments, updated_at: 't0'} : null};
  let n = 0;
  const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json', ...headers}});
  const meta = (f, fields) => { const d = structuredClone(f); if (!fields?.includes('permissions')) delete d.permissions; return d; };
  const fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method || 'GET';
    if (u.hostname === 'oauth2.googleapis.com') return json({access_token: 'synthetic-drive-token'});
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      const q = u.searchParams.get('q') || '', fields = u.searchParams.get('fields') || '';
      const name = q.match(/name = '([^']+)'/)?.[1], parent = q.match(/'([^']+)' in parents/)?.[1];
      const found = [...files.values()].filter(f => f.mimeType === FOLDER && f.name === name && !f.trashed &&
        (parent === 'root' ? f.parents.includes('my-root') : f.parents.includes(parent)));
      return json({files: found.map(f => meta(f, fields))});
    }
    if (u.pathname === '/drive/v3/files' && method === 'POST') {
      const body = JSON.parse(init.body); const id = body.name === '노트 첨부' ? CHILD : 'made-' + (++n);
      calls.created.push(body);
      files.set(id, {id, name: body.name, mimeType: body.mimeType, ownedByMe: true, trashed: false, parents: body.parents, permissions: owner});
      return json({id});
    }
    if (u.pathname.startsWith('/drive/v3/files/') && method === 'GET') {
      const f = files.get(decodeURIComponent(u.pathname.split('/').at(-1)));
      return f ? json(meta(f, u.searchParams.get('fields'))) : json({error: 'notFound'}, 404);
    }
    if (u.pathname.startsWith('/drive/v3/files/') && method === 'DELETE') { calls.deleted.push(u.pathname); return new Response(null, {status: 204}); }
    if (u.pathname === '/upload/drive/v3/files') {
      calls.uploads.push(JSON.parse(init.body));
      return new Response('{}', {status: 200, headers: {location: `https://www.googleapis.com/upload-session/${calls.uploads.length}`}});
    }
    if (u.pathname.startsWith('/upload-session/')) return json({id: 'drive-file-' + u.pathname.split('/').at(-1)});
    return json({error: 'unexpected'}, 500);
  };
  const admin = {auth: {getUser: async () => ({data: {user: {id: 'synthetic-owner'}}, error: null})}, from: table => {
    const filters = []; let mutation = null;
    const b = {select: () => b, eq: (k, v) => { filters.push([k, v]); return b; }, is: (k, v) => { filters.push([k, v, 'is']); return b; },
      update: p => { mutation = {kind: 'update', p}; return b; }, insert: p => { mutation = {kind: 'insert', p}; return b; },
      upsert: () => { mutation = {kind: 'upsert'}; return b; }, maybeSingle: () => exec(), single: () => exec(), then: (r, e) => exec().then(r, e)};
    async function exec() {
      if (table === 'app_workspace_members') return {data: {workspace_id: WS, role: 'owner'}, error: null};
      if (table === 'public_policy_drive_config') return {data: {google_client_id: 'c', google_client_secret: 's'}, error: null};
      if (table === 'app_drive_connections') return {data: {google_refresh_token: 'r'}, error: null};
      if (table === 'app_drive_settings') return {data: {workspace_id: WS, basket_folder_id: ROOT}, error: null};
      if (table !== 'app_notes') throw new Error('unexpected table ' + table);
      if (mutation) {
        calls.writes.push({...mutation, filters});
        if (mutation.kind === 'insert') { state.note = {id: NOTE, updated_at: 't1', ...mutation.p}; return {data: {id: NOTE}, error: null, status: 201}; }
        const match = state.note && filters.every(([k, v, op]) => op === 'is' ? (state.note[k] ?? null) === v : k === 'attachments' ? JSON.stringify(state.note[k]) === v : state.note[k] === v);
        if (!match) return {data: null, error: null, status: 200};
        state.note = {...state.note, ...mutation.p}; return {data: {id: NOTE}, error: null, status: 200};
      }
      const match = state.note && filters.every(([k, v, op]) => op === 'is' ? (state.note[k] ?? null) === v : state.note[k] === v);
      return {data: match ? structuredClone(state.note) : null, error: null};
    }
    return b;
  }};
  return {admin, fetch, calls, state, files};
}
async function send(h, fields = {}) {
  const {createBasketHandler} = await import('../../supabase/functions/basket-files/handler.ts');
  const form = new FormData(); form.append('file', new File(['hello'], '회의 자료.pdf', {type: 'application/pdf'}));
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const res = await createBasketHandler(h.admin, {fetch: h.fetch, log: () => {}})(new Request('https://synthetic.invalid/functions/v1/basket-files',
    {method: 'POST', headers: {Authorization: 'Bearer synthetic-user-token'}, body: form}));
  return {status: res.status, body: await res.json()};
}

test('a note (kind=note) gets "노트 첨부" inside the private basket root, created once, and the link is saved on the note', async () => {
  const h = harness();
  const first = await send(h, {note_id: NOTE});
  assert.equal(first.status, 200);
  assert.deepEqual(h.calls.created, [{name: '노트 첨부', mimeType: FOLDER, parents: [ROOT]}]);
  assert.deepEqual(h.calls.uploads.map(u => u.parents), [[CHILD]]);
  assert.deepEqual(h.state.note.attachments, [{drive_file_id: 'drive-file-1', file_name: '회의 자료.pdf', mime_type: 'application/pdf', size_bytes: 5}]);
  // The save is guarded by the version read (updated_at + attachments) and the workspace.
  const save = h.calls.writes.at(-1);
  assert.deepEqual(save.filters.map(([k]) => k).sort(), ['attachments', 'deleted_at', 'id', 'updated_at', 'workspace_id']);
  const second = await send(h, {note_id: NOTE});
  assert.equal(second.status, 200);
  assert.equal(h.calls.created.length, 1, 'the folder is found again, never made twice');
  assert.deepEqual(h.calls.uploads.map(u => u.parents), [[CHILD], [CHILD]]);
  assert.equal(h.state.note.attachments.length, 2);
  assert.doesNotMatch(JSON.stringify([first.body, second.body]), new RegExp(`${CHILD}|${ROOT}`));
});

test('a shared "노트 첨부" folder (or one whose sharing cannot be read) is refused before any upload; no permission is touched', async () => {
  for (const [child, code] of [['shared', 'drive_folder_not_private'], ['hidden', 'drive_folder_permissions_unavailable']]) {
    const h = harness({child});
    const r = await send(h, {note_id: NOTE});
    assert.equal(r.status, 409, child); assert.equal(r.body.code, code, child);
    assert.equal(h.calls.uploads.length, 0, child); assert.equal(h.calls.writes.length, 0, child);
    assert.equal(h.calls.created.length, 0, child);
    assert.deepEqual(h.state.note.attachments, [], child);
  }
});

test('updates, diary rows and new rows keep the root folder; a request cannot pick the note folder', async () => {
  for (const kind of ['basket', 'diary']) {
    const h = harness({kind, child: 'private'});
    assert.equal((await send(h, {note_id: NOTE, folder: '노트 첨부', kind: 'note', folder_id: CHILD})).status, 200, kind);
    assert.deepEqual(h.calls.uploads.map(u => u.parents), [[ROOT]], kind);
    assert.equal(h.calls.created.length, 0, kind);
  }
  const fresh = harness({note: false});
  assert.equal((await send(fresh, {raw_text: '새 업데이트', kind: 'note', folder: '노트 첨부'})).status, 200);
  assert.deepEqual(fresh.calls.uploads.map(u => u.parents), [[ROOT]]);
  assert.equal(fresh.state.note.kind, undefined, 'a new row is never made a note by the request');
});

test('a note whose kind changed after the read (moved back to the basket) is not saved and its uploaded file is removed', async () => {
  const h = harness({child: 'private'});
  const {createBasketHandler} = await import('../../supabase/functions/basket-files/handler.ts');
  const realFrom = h.admin.from;
  // The first app_notes read sees kind=note; the row then changes (updated_at moves) before the guarded save.
  h.admin.from = table => { if (table === 'app_notes' && !h.moved && h.calls.uploads.length) { h.moved = true; h.state.note = {...h.state.note, kind: 'basket', updated_at: 't9'}; } return realFrom(table); };
  const form = new FormData(); form.append('file', new File(['x'], 'a.txt', {type: 'text/plain'})); form.append('note_id', NOTE);
  const res = await createBasketHandler(h.admin, {fetch: h.fetch, log: () => {}})(new Request('https://synthetic.invalid/functions/v1/basket-files',
    {method: 'POST', headers: {Authorization: 'Bearer synthetic-user-token'}, body: form}));
  assert.equal(res.status, 409); assert.equal((await res.json()).code, 'note_changed');
  assert.deepEqual(h.state.note.attachments, []);
  assert.equal(h.calls.deleted.length, 1, 'the orphan upload is cleaned up');
});

test('a "노트 첨부" folder outside the basket root is not adopted (a new private one is made under the root)', async () => {
  const h = harness({child: 'elsewhere'});
  h.files.delete(CHILD); h.files.set('stray', {id: 'stray', name: '노트 첨부', mimeType: FOLDER, ownedByMe: true, trashed: false, parents: ['other-parent'], permissions: owner});
  assert.equal((await send(h, {note_id: NOTE})).status, 200);
  assert.deepEqual(h.calls.created, [{name: '노트 첨부', mimeType: FOLDER, parents: [ROOT]}]);
  assert.deepEqual(h.calls.uploads.map(u => u.parents), [[CHILD]]);
});

// 요청 3669 같은 노트 동시 올리기: 읽은 뒤 저장 전에 다른 올리기가 같은 노트에 첨부를 먼저 저장했으면(판·첨부 목록이 바뀜),
// 서버가 노트를 다시 읽어 그 첨부 뒤에 이번 첨부를 붙여 다시 저장한다(둘 다 남음). 휴지통으로 갔거나 종류가 바뀐 노트는 그대로 note_changed.
async function sendWithChange(h, change) {
  const {createBasketHandler} = await import('../../supabase/functions/basket-files/handler.ts');
  const realFrom = h.admin.from;
  h.changes = 0;
  h.admin.from = table => { if (table === 'app_notes' && h.calls.uploads.length && change(h)) h.changes++; return realFrom(table); };
  const form = new FormData(); form.append('file', new File(['x'], '사진.png', {type: 'image/png'})); form.append('note_id', NOTE);
  const res = await createBasketHandler(h.admin, {fetch: h.fetch, log: () => {}})(new Request('https://synthetic.invalid/functions/v1/basket-files',
    {method: 'POST', headers: {Authorization: 'Bearer synthetic-user-token'}, body: form}));
  return {status: res.status, body: await res.json()};
}
const other = {drive_file_id: 'other-upload', file_name: '먼저 올라간 사진.png', mime_type: 'image/png', size_bytes: 3};

test('동시 올리기: 다른 올리기가 먼저 저장한 첨부 뒤에 이번 첨부를 붙여 다시 저장한다(둘 다 남고, 판·첨부 목록 비교는 그대로)', async () => {
  const h = harness({child: 'private'});
  const r = await sendWithChange(h, x => { if (x.moved) return false; x.moved = true; x.state.note = {...x.state.note, attachments: [other], updated_at: 't5'}; return true; });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(h.state.note.attachments.map(a => a.drive_file_id), ['other-upload', 'drive-file-1']);
  assert.deepEqual(r.body.attachments.map(a => a.drive_file_id), ['other-upload', 'drive-file-1']);
  // 요청 3669 2단계: 답에 이번 요청이 붙인 첨부만 따로 알린다(화면이 동시에 올린 다른 사진과 헷갈리지 않게).
  assert.deepEqual(r.body.added, ['drive-file-1']);
  // 두 번의 저장 모두 판(updated_at)·첨부 목록·휴지통 밖을 조건으로 건다. 두 번째는 다시 읽은 판(t5)으로.
  const saves = h.calls.writes.filter(w => w.kind === 'update');
  assert.equal(saves.length, 2);
  for (const s of saves) assert.deepEqual(s.filters.map(([k]) => k).sort(), ['attachments', 'deleted_at', 'id', 'updated_at', 'workspace_id']);
  assert.equal(saves[1].filters.find(([k]) => k === 'updated_at')[1], 't5');
  assert.equal(saves[1].filters.find(([k]) => k === 'attachments')[1], JSON.stringify([other]));
  assert.equal(h.calls.deleted.length, 0);
});

test('동시 올리기: 그사이 첨부를 뺀 경우 뺀 첨부를 되살리지 않는다', async () => {
  const h = harness({child: 'private', attachments: [other]});
  const r = await sendWithChange(h, x => { if (x.moved) return false; x.moved = true; x.state.note = {...x.state.note, attachments: [], updated_at: 't6'}; return true; });
  assert.equal(r.status, 200);
  assert.deepEqual(h.state.note.attachments.map(a => a.drive_file_id), ['drive-file-1']);
});

test('동시 올리기: 그사이 휴지통으로 간 노트는 다시 저장하지 않고 note_changed, 올린 파일은 지운다', async () => {
  const h = harness({child: 'private'});
  const r = await sendWithChange(h, x => { if (x.moved) return false; x.moved = true; x.state.note = {...x.state.note, deleted_at: 't7', updated_at: 't7'}; return true; });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'note_changed');
  assert.deepEqual(h.state.note.attachments, []);
  assert.equal(h.calls.deleted.length, 1);
});

test('동시 올리기: 매번 바뀌면 정해진 횟수(첫 저장 + 3번)만 다시 저장하고 note_changed', async () => {
  const h = harness({child: 'private'});
  let n = 0;
  const r = await sendWithChange(h, x => { n++; x.state.note = {...x.state.note, attachments: [{...other, drive_file_id: 'o' + n}], updated_at: 't' + (100 + n)}; return true; });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'note_changed');
  assert.equal(h.calls.writes.filter(w => w.kind === 'update').length, 4);
  assert.equal(h.calls.deleted.length, 1);
});

// TODAYPHOTO(요청 #4377): 첨부 칸 taken_at(사진을 찍은 때) — 맞는 값만 ISO로 저장, 틀린 값·먼 앞날·개수 다름은 버리고 올리기는 그대로.
test('taken_at: a valid shot time is kept on the attachment (as ISO), a bad one is dropped and the upload still goes through', async () => {
  const good = harness({child: 'private'});
  const r1 = await send(good, {note_id: NOTE, taken_at: '2026-12-01T08:30:00+09:00'});
  assert.equal(r1.status, 200);
  assert.equal(good.state.note.attachments[0].taken_at, '2026-11-30T23:30:00.000Z');
  for (const bad of ['어제', '2026-12-01', '2999-01-01T00:00:00Z', '1980-01-01T00:00:00Z', 'x'.repeat(50)]) {
    const h = harness({child: 'private'});
    const r = await send(h, {note_id: NOTE, taken_at: bad});
    assert.equal(r.status, 200, bad);
    assert.equal('taken_at' in h.state.note.attachments[0], false, bad);
  }
  const none = harness({child: 'private'});
  await send(none, {note_id: NOTE});
  assert.deepEqual(Object.keys(none.state.note.attachments[0]).sort(), ['drive_file_id', 'file_name', 'mime_type', 'size_bytes']);
});
test('taken_at: one value per file in order; a count that does not match the files is ignored', async () => {
  const {takenTimes} = await import('../../supabase/functions/basket-files/handler.ts');
  const now = Date.parse('2026-12-14T00:00:00Z');
  assert.deepEqual(takenTimes(['2026-12-01T00:00:00Z', 'bad'], 2, now), ['2026-12-01T00:00:00.000Z', null]);
  assert.deepEqual(takenTimes(['2026-12-01T00:00:00Z'], 2, now), [null, null]);
  assert.deepEqual(takenTimes([], 1, now), [null]);
});
