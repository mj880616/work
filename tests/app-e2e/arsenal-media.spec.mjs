import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { openHome } from './helpers/home-entry.mjs';
import { clickSheetSub } from './helpers/shell-navigation.mjs';
// 아스날 경기 리뷰: 하이라이트 영상 카드(유튜브 링크 → 작은 그림 + 누르면 그 자리 재생, 영상 번호를 못 읽으면 글자 링크)와
// 그날의 사진 줄(photos → 서버 함수 arsenal-photo가 대신 받은 바이트를 blob: 주소로 그림, 실패해도 자리 이동 없음, 크게 보기 넘기기·닫기, blob revoke).
const context = { window: {} };
runInNewContext(readFileSync(new URL('../../app/arsenal/matches.js', import.meta.url), 'utf8'), context);
const REAL = context.window.ARSENAL_MATCHES;
const PAGE_NOW = '2026-10-06T01:00:00Z';
const done = REAL.filter(m => m.upcoming !== true).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
const [A, B] = done; // A: 영상·사진 있는 경기, B: 아무것도 없는 경기
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const photo = (n, extra = {}) => ({ url: `https://img.example.test/${n}.jpg`, label: `사진 ${n}`, credit: `출처 ${n}`, link: `https://news.example.test/${n}`, ...extra });
const VIDEO_FIXTURE = [
  { label: '글자만 있는 기사', url: 'https://news.example.test/article' },
  { label: 'EPL 하이라이트', url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA' },
  { label: '쿠팡플레이 하이라이트', url: 'https://youtu.be/BBBBBBBBBBB?t=30' },
  { label: '번호가 잘린 영상', url: 'https://www.youtube.com/watch?v=short' }
];

async function start(page, width, { photos, media = VIDEO_FIXTURE, photoReply = () => 'ok' } = {}) {
  const asked = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: 900 });
  await openHome(page, { now: PAGE_NOW });
  await page.route('**/arsenal/matches.js*', route => {
    const data = REAL.map(m => (m.id === A.id ? { ...m, media, photos } : m.id === B.id ? { ...m, media: [], photos: undefined } : m));
    route.fulfill({ contentType: 'text/javascript', body: `window.ARSENAL_MATCHES = ${JSON.stringify(data)};` });
  });
  await page.route('https://i.ytimg.com/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG })); // 유튜브 작은 그림(바깥 망 없이)
  await page.route('**/functions/v1/arsenal-photo', async route => {
    const url = JSON.parse(route.request().postData() || '{}').url;
    asked.push({ url, auth: !!route.request().headers().authorization });
    const how = photoReply(url);
    if (how === 'ok') return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (how === 'missing') return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' });
    return route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"fetch_failed"}' });
  });
  if (width <= 760) {
    await page.locator('#mobileMenuTab').click();
    await clickSheetSub(page, 'arsenal');
  } else await page.locator('#appView>.app-nav').getByRole('link', { name: '아스날', exact: true }).click();
  await expect(page.locator('#arsenalView')).toBeVisible();
  if (width <= 760) await page.locator('#arsenalRoot [data-ars-row]').first().click();
  await expect(page.locator('#arsenalRoot [data-ars-review]')).toBeVisible();
  return { asked, errors };
}
const box = page => page.locator('#arsenalRoot [data-ars-media-box]');
const slots = page => page.locator('#arsenalRoot [data-ars-photo]');
const noWide = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const width of [412, 1280]) {
  test(`아스날 영상 카드 ${width}: 한국 중계가 앞, 그림이 보이고, 누르면 그 자리에서 재생, 번호를 못 읽는 링크는 글자 링크`, async ({ page }) => {
    await start(page, width, { photos: [] });
    const cards = page.locator('#arsenalRoot [data-ars-vcard]');
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText('쿠팡플레이 하이라이트'); // 한국 중계 먼저
    await expect(cards.nth(1)).toContainText('EPL 하이라이트');
    await expect(cards.first().locator('img.ed-video-thumb')).toHaveAttribute('src', /^https:\/\/i\.ytimg\.com\/vi\/BBBBBBBBBBB\//);
    await expect(cards.first().locator('.ed-video-frame')).toHaveCount(0);
    await cards.first().locator('.ed-video-play').click();
    await expect(cards.first().locator('iframe.ed-video-frame')).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/BBBBBBBBBBB\?.*start=30/);
    // 영상 번호를 못 읽는 링크·유튜브 아닌 링크는 지금처럼 글자 링크 줄(깨진 카드 없음).
    const text = page.locator('#arsenalRoot [data-ars-media] a');
    await expect(text).toHaveText(['글자만 있는 기사', '번호가 잘린 영상']);
    await expect(text.first()).toHaveAttribute('href', /^https:\/\//);
    await expect(page.locator('#arsenalRoot [data-ars-photos]')).toHaveCount(0); // 사진이 없으면 아무것도 안 그린다
    expect(await noWide(page)).toBe(true);
  });
}

for (const width of [412, 1280]) {
  test(`아스날 사진 줄 ${width}: 보이는 사진만 서버 함수로 받아 그리고, 실패해도 자리가 안 움직이고, 크게 보기 넘기기·닫기, 가로 넘침 없음`, async ({ page }) => {
    const photos = Array.from({ length: 12 }, (_, i) => photo(i + 1));
    const { asked, errors } = await start(page, width, { photos, photoReply: url => (/\/2\.jpg$/.test(url) ? 'bad' : 'ok') });
    await expect(slots(page)).toHaveCount(12);
    await expect(slots(page).first()).toHaveAttribute('data-state', 'shown');
    const before = await slots(page).evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
    const stripBefore = await page.locator('#arsenalRoot .ars-photos').boundingBox();
    await expect(slots(page).nth(1)).toHaveAttribute('data-state', 'fail');
    await expect(slots(page).nth(1)).toHaveAttribute('aria-disabled', 'true');
    await expect(slots(page).nth(1)).toHaveAttribute('data-img-state', 'failed'); // 공용 칸 규칙: 못 받음 = 같은 칸 가운데 ↻
    const after = await slots(page).evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
    expect(after).toEqual(before); // 받아도 실패해도 자리·크기는 그대로
    expect(await page.locator('#arsenalRoot .ars-photos').boundingBox()).toEqual(stripBefore);
    expect(before[0][3]).toBeGreaterThanOrEqual(96); expect(before[0][3]).toBeLessThanOrEqual(120);
    // 화면에 들어온 것 + 다음 몇 장만 받는다(12장 전부가 아님). 로그인 토큰이 같이 간다.
    expect(asked.length).toBeLessThan(12);
    expect(asked.every(a => a.auth)).toBe(true);
    expect(await noWide(page)).toBe(true);
    // 크게 보기: 열기 → 넘기기(실패한 칸도 이어서 넘어가 보임/오류 표시) → 닫기. 라벨·출처·원문 보기.
    await slots(page).first().click();
    const view = page.locator('[data-basket-photo-view]');
    await expect(view).toBeVisible();
    await expect(view.locator('[data-ars-photo-cap]')).toContainText('사진 1 · 출처 1');
    await expect(view.locator('[data-ars-photo-cap] a')).toHaveAttribute('href', 'https://news.example.test/1');
    await expect(view.locator('[data-ars-photo-cap] a')).toHaveAttribute('target', '_blank');
    await expect(view.locator('.basket-photo-count')).toHaveText('1/12');
    await expect(view.locator('.diary-photo img')).toHaveAttribute('src', /^blob:/);
    await view.locator('[data-dir="1"]').click();
    await expect(view.locator('.basket-photo-count')).toHaveText('2/12');
    await view.locator('[data-dir="1"]').click();
    await expect(view.locator('[data-ars-photo-cap]')).toContainText('사진 3 · 출처 3');
    await expect(view.locator('.diary-photo img')).toHaveAttribute('src', /^blob:/);
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('아스날 사진 줄 412: 서버 함수가 없거나 4xx면 칸마다 ↻만(실패 문장 없음), 앱은 멀쩡하고 같은 높이, ↻를 누르면 그 사진만 다시', async ({ page }) => {
  let mode = 'missing';
  const photos = Array.from({ length: 5 }, (_, i) => photo(i + 1));
  const { errors } = await start(page, 412, { photos, photoReply: () => (mode === 'ok' ? 'ok' : 'missing') });
  const host = page.locator('#arsenalRoot [data-ars-photos]');
  await expect(slots(page).first()).toHaveAttribute('data-img-state', 'failed');
  await expect(slots(page).first().locator('[data-img-retry]')).toBeVisible();
  await expect(host).not.toContainText('불러오지 못');
  expect((await host.boundingBox()).height).toBeGreaterThanOrEqual(96);
  expect(await noWide(page)).toBe(true);
  mode = 'ok';
  await slots(page).first().locator('[data-img-retry]').click();
  await expect(slots(page).first()).toHaveAttribute('data-state', 'shown');
  await expect(slots(page).nth(1)).toHaveAttribute('data-img-state', 'failed'); // 다른 칸은 그대로
  await expect(page.locator('#arsenalRoot .ars-verdict')).toBeVisible();
  expect(errors).toEqual([]);
});

test('아스날 사진 줄 1280: 사진 없는 경기는 아무것도 안 그리고, 경기를 바꾸면 받은 blob 주소를 revoke한다', async ({ page }) => {
  await page.addInitScript(() => {
    window.__blobs = { made: [], revoked: [] };
    const make = URL.createObjectURL.bind(URL), drop = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = b => { const u = make(b); if (b.type === 'image/png') window.__blobs.made.push(u); return u; };
    URL.revokeObjectURL = u => { window.__blobs.revoked.push(u); return drop(u); };
  });
  await start(page, 1280, { photos: [photo(1), photo(3), photo(4)] });
  await expect(slots(page).first()).toHaveAttribute('data-state', 'shown');
  await expect.poll(() => page.evaluate(() => window.__blobs.made.length)).toBe(3);
  expect(await page.evaluate(() => window.__blobs.revoked.length)).toBe(0);
  // 다른(사진 없는) 경기로 → 모두 revoke, 사진 줄 없음
  await page.locator(`#arsenalRoot [data-ars-row="${B.id}"]`).click();
  await expect(page.locator(`#arsenalRoot [data-ars-review="${B.id}"]`)).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  const { made, revoked } = await page.evaluate(() => window.__blobs);
  expect(revoked.sort()).toEqual(made.sort());
  // 다시 처음 경기로 오면 새로 받는다(기기 저장 없음 → 메모리뿐).
  await page.locator(`#arsenalRoot [data-ars-row="${A.id}"]`).click();
  await expect(slots(page).first()).toHaveAttribute('data-state', 'shown');
});
