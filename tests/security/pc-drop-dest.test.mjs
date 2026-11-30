import test from 'node:test';
import assert from 'node:assert/strict';

// PC-끌어놓기세칸 ①(사용자 결정 2026-11-30, docs/design/approved/pc-drop-three-slots.md): basket-files의 보낼 곳 칸 dest.
// 허용 목록(forget·note) 밖·note_id·place와 겹침은 Drive 전에 거절, forget은 지금과 같은 잊지 말기 행(kind 기본값), note는 새 노트 + '노트 첨부'.
// 진짜 handler + 공용 Drive 코드, Supabase SDK 경계와 Google Drive HTTP만 흉내(basket-files-note-folder.test.mjs와 같은 틀).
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


test('dest outside the allow list (or mixed with note_id/place) is refused before any Drive request or write', async () => {
  for (const fields of [{dest: 'library'}, {dest: 'NOTE'}, {dest: ''}, {dest: 'note', note_id: NOTE}, {dest: 'forget', place: 'board'}]) {
    const h = harness({note: false});
    const r = await send(h, fields);
    assert.equal(r.status, 400, JSON.stringify(fields)); assert.equal(r.body.code, 'dest_invalid', JSON.stringify(fields));
    assert.equal(h.calls.uploads.length, 0); assert.equal(h.calls.writes.length, 0); assert.equal(h.calls.created.length, 0);
  }
});

test('dest=forget (and no dest, old PC helpers) makes the same 잊지 말기 row as before: kind left to the default, root folder', async () => {
  for (const fields of [{dest: 'forget', raw_text: '회의 자료.pdf'}, {raw_text: '회의 자료.pdf'}]) {
    const h = harness({note: false, child: 'private'});
    const r = await send(h, fields);
    assert.equal(r.status, 200); assert.equal(r.body.ok, true);
    const insert = h.calls.writes.find(w => w.kind === 'insert').p;
    assert.equal(insert.kind, undefined); assert.equal(insert.title, undefined);
    assert.equal(insert.raw_text, '회의 자료.pdf'); assert.equal(insert.workspace_id, WS);
    assert.equal(insert.attachments.length, 1);
    assert.deepEqual(h.calls.uploads.map(u => u.parents), [[ROOT]]);
  }
});

test('dest=note makes a new note (kind=note, title) and puts the file in "노트 첨부"', async () => {
  const h = harness({note: false});
  const r = await send(h, {dest: 'note', raw_text: '# 회의 메모\n둘째 줄'});
  assert.equal(r.status, 200);
  const insert = h.calls.writes.find(w => w.kind === 'insert').p;
  assert.equal(insert.kind, 'note'); assert.equal(insert.title, '회의 메모'); assert.equal(insert.workspace_id, WS);
  assert.deepEqual(h.calls.uploads.map(u => u.parents), [[CHILD]]);
  const named = harness({note: false, child: 'private'});
  assert.equal((await send(named, {dest: 'note'})).status, 200);
  assert.equal(named.calls.writes.find(w => w.kind === 'insert').p.title, '회의 자료.pdf', 'no letters: the first file name');
  const given = harness({note: false, child: 'private'});
  assert.equal((await send(given, {dest: 'note', title: 'PC에서 보낸 것'})).status, 200);
  assert.equal(given.calls.writes.find(w => w.kind === 'insert').p.title, 'PC에서 보낸 것');
  for (const title of ['두\n줄', '   ', 'ㄱ'.repeat(201)]) {
    const bad = harness({note: false, child: 'private'});
    const res = await send(bad, {dest: 'note', title});
    assert.equal(res.status, 400); assert.equal(res.body.code, 'title_invalid');
    assert.equal(bad.calls.uploads.length, 0);
  }
});

test('the workspace always comes from the server owner row, never from the request', async () => {
  const h = harness({note: false, child: 'private'});
  const r = await send(h, {dest: 'note', workspace_id: '10000000-0000-4000-8000-000000000999'});
  assert.equal(r.status, 200);
  assert.equal(h.calls.writes.find(w => w.kind === 'insert').p.workspace_id, WS);
  const notOwner = harness({note: false});
  const realFrom = notOwner.admin.from;
  notOwner.admin.from = table => table === 'app_workspace_members'
    ? {select: () => ({eq: () => ({maybeSingle: async () => ({data: {workspace_id: WS, role: 'member'}, error: null})})})} : realFrom(table);
  const refused = await send(notOwner, {dest: 'forget'});
  assert.equal(refused.status, 403); assert.equal(notOwner.calls.uploads.length, 0); assert.equal(notOwner.calls.writes.length, 0);
});
