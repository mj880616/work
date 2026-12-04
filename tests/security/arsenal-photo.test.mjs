// 아스날 바깥 사진 중계(Edge arsenal-photo, 사용자 요청 2026-12-04) 안전 범위. 네트워크 없음(지어낸 응답·지어낸 이름 풀이만).
// 로그인(401)·owner·운영자 기능 키 'arsenal'(403) · https만/443만/아이디 없음 · 숫자 IP 변형·localhost·메타데이터·사설 이름 풀이·리다이렉트 차단 ·
// 크기·시간 상한 · 사진 5종만(SVG·HTML 415, 머리글·바이트 불일치 415) · 쿠키·Referer·Authorization 없음 · 사용자별 분당·동시 제한 · 로그에 주소 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const H = await import('../../supabase/functions/arsenal-photo/handler.ts');

const NOW = Date.parse('2026-12-04T03:00:00Z');
const SB = 'https://synthetic.supabase.test', SERVICE = 'synthetic-service-role-key-000000';
const WS = 'a0000000-0000-4000-8000-000000000001', OTHER_WS = 'a0000000-0000-4000-8000-000000000002';
const USER = 'b0000000-0000-4000-8000-000000000001';
const JWT = 'synthetic.user.jwt-owner-0001';
const PUBLIC_IP = '93.184.216.34';
const IMG = 'https://news.example.org/photo/a.jpg';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 3, 4, 5]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2]);
const WEBP = new TextEncoder().encode('RIFF\x10\x00\x00\x00WEBPVP8 ');
const GIF = new TextEncoder().encode('GIF89a\x01\x00\x01\x00\x00\x00\x00;');
const AVIF = new Uint8Array([0, 0, 0, 0x1c, ...new TextEncoder().encode('ftypavif'), 0, 0, 0, 0, 1, 2, 3, 4]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>1</script></svg>');
const HTML = new TextEncoder().encode('<html><body>not a picture at all</body></html>');
const bin = (bytes, type = 'image/jpeg', extra = {}) => ({ body: bytes, headers: { 'content-type': type, 'content-length': String(bytes.length), ...extra } });

function world(opts = {}) {
  const calls = [], logs = [], resolved = [];
  const sites = opts.sites ?? { [IMG]: bin(JPEG) };
  const dns = { 'news.example.org': [PUBLIC_IP], 'cdn.example.org': [PUBLIC_IP], ...(opts.dns ?? {}) };
  const res = (v, s = 200) => new Response(JSON.stringify(v), { status: s, headers: { 'content-type': 'application/json' } });
  const doFetch = async (url, init = {}) => {
    const u = new URL(typeof url === 'string' ? url : url.href), method = init.method ?? 'GET';
    calls.push({ url: u.href, method, headers: { ...(init.headers ?? {}) }, credentials: init.credentials });
    if (u.origin === SB) {
      if (u.pathname === '/auth/v1/user') return init.headers.Authorization === `Bearer ${JWT}` ? res({ id: USER }) : res({}, 401);
      const p = u.pathname.replace('/rest/v1/', '');
      if (p === 'app_workspace_members') return res(opts.members ?? [{ workspace_id: WS }]);
      if (p === 'rpc/app_operator_feature_workspace') return res(opts.featureWs === undefined ? WS : opts.featureWs);
      return res(null, 204);
    }
    const site = sites[u.href];
    if (site === undefined) return new Response('', { status: 404 });
    if (typeof site === 'function') return site(u, init);
    return new Response(site.body ?? '', { status: site.status ?? 200, headers: site.headers ?? {} });
  };
  const resolve = async host => { resolved.push(host); const v = dns[host]; if (v === undefined) throw new Error('synthetic resolver detail'); return v; };
  const env = n => ({ SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: SERVICE })[n];
  let t = NOW;
  const handler = H.createArsenalPhotoHandler({ env, resolve, fetch: doFetch, now: () => t, sleep: async () => {}, totalTimeoutMs: opts.totalTimeoutMs,
    log: (code, detail) => logs.push(JSON.stringify({ code, ...(detail ?? {}) })) });
  return { handler, calls, logs, resolved, outbound: () => calls.filter(c => !c.url.startsWith(SB)), advance: ms => { t += ms; } };
}
const mk = (body, headers = {}) => new Request(`${SB}/functions/v1/arsenal-photo`, { method: 'POST', headers: { authorization: `Bearer ${JWT}`, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const run = async (w, body, headers) => { const r = await w.handler(mk(body, headers)); const buf = new Uint8Array(await r.arrayBuffer()); return { status: r.status, headers: r.headers, buf, json: () => JSON.parse(new TextDecoder().decode(buf)) }; };
const photo = (w, url) => run(w, { url });

test('allowed operator gets the photo bytes with the sniffed type and safe headers (JPEG·PNG·WEBP·GIF·AVIF)', async () => {
  for (const [bytes, mime] of [[JPEG, 'image/jpeg'], [PNG, 'image/png'], [WEBP, 'image/webp'], [GIF, 'image/gif'], [AVIF, 'image/avif']]) {
    const w = world({ sites: { [IMG]: bin(bytes, `${mime}; charset=binary`) } });
    const out = await photo(w, IMG);
    assert.equal(out.status, 200, mime);
    assert.deepEqual(out.buf, bytes);
    assert.equal(out.headers.get('content-type'), mime);
    assert.equal(out.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(out.headers.get('cache-control'), 'private, max-age=86400');
  }
});

test('no login → 401 and nothing else is asked; delegated or bad token → 401', async () => {
  const w = world();
  const r = await w.handler(new Request(`${SB}/functions/v1/arsenal-photo`, { method: 'POST', body: JSON.stringify({ url: IMG }) }));
  assert.equal(r.status, 401);
  assert.equal(w.calls.length, 0);
  const bad = world();
  const r2 = await bad.handler(mk({ url: IMG }, { authorization: 'Bearer synthetic.other.jwt-not-valid-01' }));
  assert.equal(r2.status, 401);
  assert.equal(bad.outbound().length, 0);
});

test('feature off, other workspace, no/duplicate owner rows → 403 with no outbound request', async () => {
  for (const o of [{ featureWs: null }, { featureWs: OTHER_WS }, { members: [] }, { members: [{ workspace_id: WS }, { workspace_id: OTHER_WS }] }]) {
    const w = world(o);
    const out = await photo(w, IMG);
    assert.equal(out.status, 403, JSON.stringify(o));
    assert.equal(w.outbound().length, 0);
    assert.equal(w.resolved.length, 0);
  }
  // 몸통의 사용자·작업공간 값은 믿지 않는다 → 키가 더 있으면 400.
  const w = world();
  assert.equal((await run(w, { url: IMG, workspace_id: OTHER_WS })).status, 400);
  assert.equal((await run(w, { url: IMG, as: 'image' })).status, 400);
  assert.equal(w.outbound().length, 0);
});

test('only https on 443 with no credentials; localhost, number-IP variants and internal names are refused before any lookup', async () => {
  const bad = ['http://news.example.org/a.jpg', 'https://news.example.org:8443/a.jpg', 'https://user:pw@news.example.org/a.jpg', 'ftp://news.example.org/a.jpg',
    'https://localhost/a.jpg', 'https://127.0.0.1/a.jpg', 'https://169.254.169.254/latest/meta-data', 'https://10.0.0.5/a.jpg', 'https://192.168.1.1/a.jpg',
    'https://2130706433/a.jpg', 'https://0x7f000001/a.jpg', 'https://0177.0.0.1/a.jpg', 'https://127.1/a.jpg', 'https://[::1]/a.jpg', 'https://[::ffff:127.0.0.1]/a.jpg',
    'https://[fe80::1]/a.jpg', 'https://[fc00::1]/a.jpg', 'https://intranet/a.jpg', 'https://printer.local/a.jpg', 'https://svc.internal/a.jpg',
    'https://abc.supabase.co/storage/v1/x', 'not a url', 'https://' + 'a'.repeat(2100) + '.com/x'];
  for (const url of bad) {
    const w = world();
    const out = await photo(w, url);
    assert.equal(out.status, 400, url.slice(0, 60));
    assert.equal(out.json().error, 'url_blocked');
    assert.equal(w.outbound().length, 0, url.slice(0, 60));
    assert.equal(w.resolved.length, 0, url.slice(0, 60));
  }
});

test('a name that resolves to a private, loopback, link-local or metadata address is not requested (any one bad address is enough)', async () => {
  for (const ips of [['10.1.2.3'], ['127.0.0.1'], ['169.254.169.254'], ['192.168.0.9'], ['172.16.0.1'], ['::1'], ['fc00::1'], ['fe80::1'], ['::ffff:10.0.0.1'], [PUBLIC_IP, '10.0.0.1']]) {
    const w = world({ dns: { 'news.example.org': ips } });
    const out = await photo(w, IMG);
    assert.equal(out.status, 502, ips.join());
    assert.equal(w.outbound().length, 0, ips.join());
  }
  const un = world({ dns: { 'news.example.org': undefined } });
  const out = await photo(un, IMG);
  assert.equal(out.status, 502);
  assert.equal(un.outbound().length, 0);
  assert.doesNotMatch(new TextDecoder().decode(out.buf), /resolver|10\.|synthetic/);
});

test('redirects: followed up to 3 times with the same checks each time; to a private name, an IP or a plain-http address they stop', async () => {
  const red = to => ({ status: 302, headers: { location: to } });
  const ok = await (async () => {
    const w = world({ sites: { [IMG]: red('https://cdn.example.org/b.jpg'), 'https://cdn.example.org/b.jpg': red('https://cdn.example.org/c.jpg'), 'https://cdn.example.org/c.jpg': bin(PNG, 'image/png') } });
    return { out: await photo(w, IMG), w };
  })();
  assert.equal(ok.out.status, 200);
  assert.ok(ok.w.resolved.includes('cdn.example.org'));
  const four = world({ sites: { [IMG]: red('https://cdn.example.org/1'), 'https://cdn.example.org/1': red('https://cdn.example.org/2'), 'https://cdn.example.org/2': red('https://cdn.example.org/3'),
    'https://cdn.example.org/3': red('https://cdn.example.org/4'), 'https://cdn.example.org/4': bin(JPEG) } });
  assert.equal((await photo(four, IMG)).status, 502);
  for (const to of ['https://10.0.0.1/x', 'http://cdn.example.org/x', 'https://169.254.169.254/latest', 'https://[::1]/x', 'https://127.0.0.1:443/x', '/relative-ok-but-checked']) {
    const w = world({ sites: { [IMG]: red(to) } });
    const out = await photo(w, IMG);
    assert.ok(out.status === 400 || out.status === 502, `${to} → ${out.status}`);
    assert.equal(w.outbound().filter(c => c.url !== IMG).filter(c => !c.url.startsWith('https://news.example.org/')).length, 0, to);
  }
  const priv = world({ sites: { [IMG]: red('https://evil.example.org/x') }, dns: { 'evil.example.org': ['10.0.0.9'] } });
  assert.equal((await photo(priv, IMG)).status, 502);
  assert.equal(priv.outbound().length, 1);
});

test('size limit: declared and streamed over 8MB → 413; slow answer → 504', async () => {
  const big = new Uint8Array(H.IMAGE_MAX_BYTES + 1); big.set(JPEG);
  const declared = world({ sites: { [IMG]: bin(big) } });
  assert.equal((await photo(declared, IMG)).status, 413);
  const streamed = world({ sites: { [IMG]: () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(1024 * 1024)); } }), { status: 200, headers: { 'content-type': 'image/jpeg' } }) } });
  assert.equal((await photo(streamed, IMG)).status, 413);
  const slow = world({ totalTimeoutMs: 30, sites: { [IMG]: (u, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('x'), { name: 'AbortError' })))) } });
  const out = await photo(slow, IMG);
  assert.equal(out.status, 504);
  assert.equal(out.json().error, 'timeout');
});

test('SVG, HTML, unknown bytes, a header/bytes mismatch and a non-image type are 415 (never passed on)', async () => {
  for (const [bytes, type] of [[SVG, 'image/svg+xml'], [SVG, 'image/jpeg'], [HTML, 'image/jpeg'], [HTML, 'text/html'], [new Uint8Array(40), 'image/png'],
    [JPEG, 'image/png'], [JPEG, 'application/octet-stream'], [JPEG, '']]) {
    const w = world({ sites: { [IMG]: bin(bytes, type) } });
    const out = await photo(w, IMG);
    assert.equal(out.status, 415, type);
    assert.equal(out.json().error, 'unsupported_type');
  }
});

test('the outbound request carries no cookie, Authorization or Referer and asks for images', async () => {
  const w = world();
  await photo(w, IMG);
  const out = w.outbound();
  assert.equal(out.length, 1);
  const names = Object.keys(out[0].headers).map(n => n.toLowerCase()).sort();
  assert.deepEqual(names, ['accept', 'accept-language', 'user-agent']);
  assert.match(out[0].headers.Accept, /^image\/jpeg/);
  assert.equal(out[0].credentials, 'omit');
  assert.match(out[0].headers['User-Agent'], /^Mozilla\/5\.0 \(compatible; /);
});

test('upstream errors map to 502; per-user rate and concurrency limits answer 429', async () => {
  const w = world({ sites: { [IMG]: { status: 500 } } });
  assert.equal((await photo(w, IMG)).status, 502);
  const gone = world({ sites: { [IMG]: { status: 404 } } });
  assert.equal((await photo(gone, IMG)).status, 502);

  const rate = world();
  for (let i = 0; i < H.RATE_PER_MIN; i++) assert.equal((await photo(rate, IMG)).status, 200);
  assert.equal((await photo(rate, IMG)).status, 429);
  rate.advance(61000);
  assert.equal((await photo(rate, IMG)).status, 200);

  let release; const gate = new Promise(r => { release = r; });
  const busy = world({ sites: { [IMG]: async () => { await gate; return new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } }); } } });
  const inflight = Array.from({ length: H.MAX_PER_USER }, () => photo(busy, IMG));
  await new Promise(r => setTimeout(r, 20));
  const extra = await photo(busy, IMG);
  assert.equal(extra.status, 429);
  assert.equal(extra.json().error, 'busy');
  release();
  assert.ok((await Promise.all(inflight)).every(r => r.status === 200));
  assert.equal((await photo(busy, IMG)).status, 200);
});

test('logs hold only host and result code — no address path or bytes', async () => {
  const w = world({ sites: { 'https://news.example.org/secret/path/x.jpg?token=abc': bin(JPEG) } });
  await photo(w, 'https://news.example.org/secret/path/x.jpg?token=abc');
  await photo(w, 'https://10.0.0.1/secret/path/y.jpg');
  const text = w.logs.join('\n');
  assert.match(text, /news\.example\.org/);
  assert.doesNotMatch(text, /secret|token|path|10\.0\.0\.1|ffd8/);
});

test('static: source stores nothing, sends no wildcard CORS, and index wraps withWebCors with the shared guard', () => {
  const dir = new URL('../../supabase/functions/arsenal-photo/', import.meta.url);
  const code = readFileSync(new URL('handler.ts', dir), 'utf8').split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /Access-Control-Allow-Origin|\.storage|app_news_days|localStorage|Deno\.(?:writeFile|open|env\.set)/);
  assert.doesNotMatch(code, /referer/i);
  const idx = readFileSync(new URL('index.ts', dir), 'utf8');
  assert.match(idx, /^import \{ withWebCors \} from "\.\.\/_shared\/web-cors\.ts";$/m);
  assert.match(idx, /Deno\.serve\(withWebCors\(/);
  assert.match(readFileSync(new URL('../../../docs/web2-env6b-edge-source.md', dir), 'utf8'), /\| 50 \| `arsenal-photo` \|[^\n]*\| 배포 대기 \| 없음\(첫 배포 전\) \| \*\*true\*\* \|/);
});
