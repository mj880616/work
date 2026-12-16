// DRVFIX 시험 도우미: 가짜 구글 드라이브(값은 모두 가짜). 실제 드라이브처럼
// - appProperties는 그것을 붙인 창구(OAuth 클라이언트)에서만 보이고(토큰 → 창구), properties는 모든 창구에 보인다.
// - 검색(q)은 앱 코드가 쓰는 모양만 푼다: and/or/괄호, 'x' in parents, 'me' in owners, name = '…', mimeType = '…', trashed = false,
//   appProperties has { key='k' and value='v' }, properties has { … }, createdTime < '…'(늘 참). 모르는 모양은 예외(시험이 알아챔).
// - files/{id} GET·PATCH, files POST(폴더·문서), upload POST(multipart 메타만), permissions GET.
const FOLDER = 'application/vnd.google-apps.folder';
// 창구별 appProperties(appPropsBy). 시험이 appProperties를 바로 넣은 파일(appPropsBy 없음)은 모든 창구에 보이는 것으로 본다(옛 시험 호환).
const apOf = (f, client) => (f.appPropsBy ? f.appPropsBy[client] : f.appProperties) || {};

function tokenize(q) {
  const out = []; let i = 0;
  while (i < q.length) {
    const c = q[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '(' || c === ')' || c === '{' || c === '}') { out.push(c); i++; continue; }
    if (c === "'") {
      let s = ''; i++;
      while (i < q.length && q[i] !== "'") { if (q[i] === '\\') { s += q[i + 1]; i += 2; } else s += q[i++]; }
      i++; out.push({ str: s }); continue;
    }
    if (c === '=' || c === '<' || c === '>') { out.push(c); i++; continue; }
    let w = ''; while (i < q.length && /[A-Za-z0-9_.]/.test(q[i])) w += q[i++];
    if (!w) throw new Error('fake-drive: bad q near ' + q.slice(i));
    out.push(w);
  }
  return out;
}

export function compileQuery(q) {
  const t = tokenize(q); let p = 0;
  const peek = () => t[p], next = () => t[p++];
  const expect = v => { const x = next(); if (x !== v) throw new Error(`fake-drive: expected ${v} got ${JSON.stringify(x)} in ${q}`); };
  function or() { let a = and(); while (peek() === 'or') { next(); const b = and(), l = a; a = (f, c) => l(f, c) || b(f, c); } return a; }
  function and() { let a = atom(); while (peek() === 'and') { next(); const b = atom(), l = a; a = (f, c) => l(f, c) && b(f, c); } return a; }
  function has() {
    expect('{'); expect('key'); expect('='); const k = next().str; expect('and'); expect('value'); expect('='); const v = next().str; expect('}');
    return [k, v];
  }
  function atom() {
    const x = next();
    if (x === '(') { const e = or(); expect(')'); return e; }
    if (x && typeof x === 'object') { expect('in'); const what = next(); const s = x.str;
      if (what === 'parents') return f => (f.parents || []).includes(s);
      if (what === 'owners') return f => s === 'me' && f.ownedByMe !== false;
      throw new Error('fake-drive: in ' + what); }
    if (x === 'name') { expect('='); const s = next().str; return f => f.name === s; }
    if (x === 'mimeType') { expect('='); const s = next().str; return f => (f.mimeType ?? FOLDER) === s; }
    if (x === 'trashed') { expect('='); const v = next(); return f => String(!!f.trashed) === v; }
    if (x === 'createdTime') { next(); next(); return () => true; }
    if (x === 'appProperties') { expect('has'); const [k, v] = has(); return (f, client) => apOf(f, client)[k] === v; }
    if (x === 'properties') { expect('has'); const [k, v] = has(); return f => (f.properties || {})[k] === v; }
    throw new Error('fake-drive: unknown term ' + JSON.stringify(x) + ' in ' + q);
  }
  const e = or();
  if (p !== t.length) throw new Error('fake-drive: trailing in ' + q);
  return e;
}

/**
 * clientOf(token) → 'review'|'full'. files: [{id,name,mimeType,parents,trashed,ownedByMe,appPropsBy:{review:{},full:{}},properties:{}}].
 * 답: {fetch, files, calls, add(file), view(file, client)}.
 */
export function fakeDrive({ clientOf = () => 'review', files = [], ids = 'drvFakeId' } = {}) {
  const calls = []; let n = 0;
  const id = () => `${ids}${String(++n).padStart(6, '0')}`;
  const add = f => { const file = { id: f.id || id(), mimeType: FOLDER, parents: ['root'], trashed: false, ownedByMe: true, properties: {}, ...(f.appProperties ? {} : { appPropsBy: {} }), ...f };
    // 시험이 읽기 쉽게: 창구별로 붙인 파일도 f.appProperties로 모든 창구·공개 속성을 합쳐 본다(검색·응답은 apOf로 창구별).
    if (file.appPropsBy) Object.defineProperty(file, 'appProperties', { get: () => ({ ...file.properties, ...Object.assign({}, ...Object.values(file.appPropsBy)) }), enumerable: false, configurable: true });
    files.push(file); return file; };
  const perms = {};
  const view = (f, client) => ({ id: f.id, name: f.name, mimeType: f.mimeType ?? FOLDER, parents: f.parents, trashed: !!f.trashed, ownedByMe: f.ownedByMe !== false,
    ...(Object.keys(apOf(f, client)).length ? { appProperties: { ...apOf(f, client) } } : {}),
    ...(f.properties && Object.keys(f.properties).length ? { properties: { ...f.properties } } : {}) });
  const writeProps = (f, client, b) => {
    if (b.appProperties) {
      const next = { ...apOf(f, client), ...b.appProperties };
      for (const [k, v] of Object.entries(b.appProperties)) if (v === null) delete next[k];
      if (f.appPropsBy) f.appPropsBy[client] = next; else f.appProperties = next;
    }
    if (b.properties) f.properties = { ...(f.properties || {}), ...b.properties };
  };
  async function fetch(url, init = {}) {
    url = String(url); const method = init.method || 'GET'; const h = init.headers || {};
    const auth = h.Authorization || h.authorization || ''; const token = auth.replace(/^Bearer\s+/i, ''); const client = clientOf(token);
    calls.push({ url, method, client, body: init.body });
    if (!token) return new Response('{}', { status: 401 });
    const u = new URL(url);
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      const match = compileQuery(u.searchParams.get('q'));
      return Response.json({ files: files.filter(f => match(f, client)).map(f => view(f, client)), incompleteSearch: false });
    }
    if (u.pathname === '/drive/v3/files' && method === 'POST') {
      const b = JSON.parse(init.body); const f = add({ name: b.name, mimeType: b.mimeType, parents: b.parents || ['root'], appPropsBy: {} }); writeProps(f, client, b);
      return Response.json(view(f, client));
    }
    if (u.pathname.startsWith('/upload/drive/v3/files')) {
      const meta = JSON.parse(String(init.body).split('\r\n\r\n')[1].split('\r\n--')[0]);
      const fid = decodeURIComponent(u.pathname.split('/files/')[1] || '');
      let f = fid ? files.find(x => x.id === fid) : null;
      if (!f) f = add({ name: meta.name, mimeType: meta.mimeType, parents: meta.parents || ['root'], appPropsBy: {} });
      writeProps(f, client, meta); f.content = String(init.body);
      return Response.json({ id: f.id });
    }
    const m = /^\/drive\/v3\/files\/([^/]+)(\/permissions)?$/.exec(u.pathname);
    if (m) {
      const f = files.find(x => x.id === decodeURIComponent(m[1]));
      if (!f) return new Response('{}', { status: 404 });
      if (m[2]) return Response.json({ permissions: perms[f.id] || f.perms || [{ type: 'user', role: 'owner' }] });
      if (method === 'GET') return Response.json(view(f, client));
      if (method === 'PATCH') { const b = JSON.parse(init.body); if (b.trashed) f.trashed = true; if (b.name) f.name = b.name; writeProps(f, client, b); return Response.json(view(f, client)); }
    }
    throw new Error('fake-drive: unexpected ' + method + ' ' + url);
  }
  return { fetch, files, calls, add, view, perms };
}

/** 가짜 store(app-folder-store.mjs 모양): 칸 값·잠금을 메모리에. */
export function fakeFolderStore(initial = {}) {
  const saved = { ...initial }, locks = new Map(), log = [];
  let n = 0;
  return {
    saved, locks, log,
    async root(ws) { log.push(['root']); return saved[`${ws}:root_folder_id`] ?? null; },
    async get(ws, column) { log.push(['get', column]); return saved[`${ws}:${column}`] ?? null; },
    async save(ws, column, id) { log.push(['save', column]); saved[`${ws}:${column}`] = id; },
    async lock(ws, key) { const k = `${ws}:${key}`; if (locks.has(k)) return null; const t = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; locks.set(k, t); log.push(['lock', key]); return t; },
    async unlock(ws, key, ticket) { const k = `${ws}:${key}`; if (locks.get(k) !== ticket) return false; locks.delete(k); log.push(['unlock', key]); return true; },
  };
}
