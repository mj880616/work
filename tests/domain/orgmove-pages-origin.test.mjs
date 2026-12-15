// ORGMOVE1 (저장소 단체 이전 '미리 준비'): Cloudflare 대문은 새 Pages 주소를 먼저 묻고, 그 답이 404일 때만
// 옛 Pages 주소로 같은 경로·같은 ?뒤를 한 번 더 묻는다. 넘김(Location)은 두 Pages 주소만 이 주소로 바꾼다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import router, { pagesFetch, pagesOrigin, resetManifestMemo } from '../../cloudflare/bokdoong-router.mjs';

const NEW = 'https://workonplus.github.io';
const OLD = 'https://mj880616.github.io';

// answer(url) → Response | Error (thrown)
async function run(url, answer, { method = 'GET' } = {}) {
  const calls = [];
  const originalFetch = globalThis.fetch, originalCaches = globalThis.caches;
  globalThis.caches = undefined;
  globalThis.fetch = async input => {
    calls.push(input.url);
    const result = answer(input.url);
    if (result instanceof Error) throw result;
    return result;
  };
  try {
    const response = await router.fetch(new Request(url, { method }));
    return { response, calls };
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.caches = originalCaches;
  }
}

const notFound = () => new Response('site not found', { status: 404 });

test('두 출처만 Pages 주소로 본다(정확히 같은 값만, 접미사·다른 계정 아님)', () => {
  assert.equal(pagesOrigin(NEW), true);
  assert.equal(pagesOrigin(OLD), true);
  for (const other of ['https://evil.github.io', 'https://workonplus.github.io.evil.example', 'http://workonplus.github.io',
    'https://xworkonplus.github.io', 'https://github.io', 'https://workonplus.com']) {
    assert.equal(pagesOrigin(other), false, other);
  }
});

test('새 주소가 답하면 새 주소 한 번만 묻는다(옛 주소로 가지 않음)', async () => {
  for (const method of ['GET', 'HEAD']) {
    const { response, calls } = await run('https://workonplus.com/work/app/auth-service.js', () => new Response('new bytes'), { method });
    assert.equal(response.status, 200, method);
    assert.deepEqual(calls, [`${NEW}/work/app/auth-service.js`], method);
  }
});

test('새 주소가 404이면 옛 주소로 같은 경로·같은 ?뒤를 한 번 더 묻는다(지금 상태: 옮기기 전)', async () => {
  const { response, calls } = await run('https://work.bokdoong.com/work/share/share.css?v=1',
    url => (url.startsWith(NEW) ? notFound() : new Response('old bytes', { headers: { 'Content-Type': 'text/css' } })));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'old bytes');
  assert.deepEqual(calls, [`${NEW}/work/share/share.css?v=1`, `${OLD}/work/share/share.css?v=1`]);
});

test('새 주소 404 → 옛 주소 답을 Web2 첫 화면에도 그대로 쓴다(신선도 ?뒤 포함)', async () => {
  const { response, calls } = await run('https://workonplus.com/work/app/?view=calendar',
    url => (url.startsWith(NEW) ? notFound() : new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })));
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /^https:\/\/workonplus\.github\.io\/work\/app\/\?view=calendar&__fresh=\d+$/);
  assert.equal(calls[1], calls[0].replace(NEW, OLD));
});

test('둘 다 404이면 404를 돌려주고 세 번째는 묻지 않는다', async () => {
  const { response, calls } = await run('https://workonplus.com/work/app/missing.js', notFound);
  assert.equal(response.status, 404);
  assert.equal(calls.length, 2);
});

test('새 주소가 404가 아닌 실패(500)면 옛 주소로 가지 않는다', async () => {
  const { response, calls } = await run('https://workonplus.com/work/app/app.js', () => new Response('err', { status: 500 }));
  assert.equal(response.status, 500);
  assert.deepEqual(calls, [`${NEW}/work/app/app.js`]);
});

test('허용되지 않은 경로는 두 출처 어디에도 묻지 않는다(경로 검사 그대로)', async () => {
  const { response, calls } = await run('https://workonplus.com/work/press/', notFound);
  assert.notEqual(response.status, 200);
  assert.equal(calls.some(url => url.startsWith(OLD) || url.startsWith(NEW)), false);
});

test('넘김: 두 Pages 주소는 이 주소로 바꾸고, 다른 출처는 이 주소로 바꾸지 않는다', async () => {
  for (const [origin, rewritten] of [[NEW, true], [OLD, true], ['https://evil.github.io', false],
    ['https://workonplus.github.io.evil.example', false], ['http://workonplus.github.io', false]]) {
    const location = `${origin}/work/about/`;
    const { response } = await run('https://work.bokdoong.com/work/about',
      () => new Response(null, { status: 301, headers: { Location: location } }));
    assert.equal(response.headers.get('Location'), rewritten ? 'https://work.bokdoong.com/work/about/' : location, origin);
  }
});

test('넘김: 옛 주소가 답한 상대 주소 넘김은 옛 주소 기준으로 읽어 이 주소로 바꾼다', async () => {
  const { response, calls } = await run('https://work.bokdoong.com/work/about',
    url => (url.startsWith(NEW) ? notFound() : new Response(null, { status: 301, headers: { Location: '/work/about/' } })));
  assert.equal(calls.length, 2);
  assert.equal(response.headers.get('Location'), 'https://work.bokdoong.com/work/about/');
});

test('파일 확인표(asset-manifest)도 새 주소 404면 옛 주소에서 읽는다', async () => {
  resetManifestMemo();
  const sha = createHash('sha256').update('current bytes').digest('hex');
  const { response, calls } = await run('https://workonplus.com/work/app/app.js?v=58', url => {
    if (url.startsWith(NEW)) return notFound();
    if (url.startsWith(`${OLD}/work/app/asset-manifest.json?`)) return new Response(JSON.stringify({ assets: { 'app/app.js': { v: ['58'], sha256: sha } } }));
    return new Response('current bytes');
  });
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  assert.ok(calls.some(url => url.startsWith(`${NEW}/work/app/asset-manifest.json?`)));
  assert.ok(calls.some(url => url.startsWith(`${OLD}/work/app/asset-manifest.json?`)));
  resetManifestMemo();
});

test('pagesFetch: 옛 주소로 시작한 요청은 다시 묻지 않는다(되돌이 없음)', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async input => { calls.push(input.url); return notFound(); };
  try {
    const { response, url } = await pagesFetch(new URL(`${OLD}/work/app/`), { method: 'GET' });
    assert.equal(response.status, 404);
    assert.equal(url.origin, OLD);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
