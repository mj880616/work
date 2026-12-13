import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T, repeatEntry as E, REPEAT_TODAY as TODAY, DIARY_NOTE } from './helpers/repeat-server.mjs';
import { ANDROID } from './helpers/phone-photos-fixture.mjs';
// MEALPHOTO(요청 #4344, 설계 docs/design/repeat-tracks.md 18절):
// A. 사진으로 만든 식사 기록에 그 사진을 남기고(작은 칸 → 누르면 공용 크게 보기). 폰 앱에서 고른 폰 사진은 다시 올리지 않고 폰 사진 번호만 가리킨다.
//    폰 밖(PC 파일)은 기존 하루 기록 사진 길(basket-files)로 올리고 그 첨부를 가리킨다. 서버가 사진 가리키기를 거절해도 식사 기록은 남는다.
// 가짜 서버(helpers/repeat-server.mjs)·가짜 AI·가짜 폰 사진첩·가짜 이름만. 시계 2026-10-06(화) 10:00 KST = 아침.
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const chip = (page, name) => line(page).locator('[data-repeat-chip]', { hasText: name });
const meal = page => line(page).locator('.hrp-meal');
const photoPatches = s => s.calls.filter(c => c.method === 'PATCH' && c.path.endsWith('/app_repeat_entries') && c.body && 'photo' in c.body);
const AI_ITEMS = [{ name: '가상 볶음밥', amount: '1인분', kcal: 540, carb_g: 84, protein_g: 15, fat_g: 15 }, { name: '가상 국', amount: '1그릇', kcal: 60, carb_g: 5, protein_g: 4, fat_g: 2 }];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const photo = { name: 'IMG_MEAL_1.png', mimeType: 'image/png', buffer: PNG };
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1);

async function boot(page, width, height, { tracks = [T('m', '식사', { shape: 'meal', cadence: 'log' })], entries = [], phone = null, ...opts } = {}) {
  await page.setViewportSize({ width, height });
  const errors = [], phoneReads = [];
  page.on('pageerror', e => errors.push(e.message));
  if (phone) {
    // 폰 앱 다리 흉내(phone-photos-fixture.mjs와 같은 꼴): photos:hello → 전체 허용 + 열쇠. 사진첩은 WebView 안에서 답한다(서버로 안 나감).
    await page.addInitScript(key => {
      const listeners = [];
      window.KPTUAppShell = {
        postMessage(m) { if (m === 'photos:hello' || m === 'photos:ask') setTimeout(() => listeners.forEach(fn => fn({ data: `photos:state:{"access":"full","key":"${key}","trash":true}` })), 0); },
        addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
      };
    }, phone.key);
    await page.route('**/__phone/**', r => {
      const u = new URL(r.request().url());
      phoneReads.push(u.pathname.replace(/^.*__phone\/[^/]+\//, '') + u.search);
      if (u.pathname.endsWith('/page')) return r.fulfill({ json: { items: phone.items, next: null } });
      if (u.pathname.includes('/thumb/')) return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
      return r.fulfill({ status: 404, body: '' });
    });
  }
  const srv = repeatServer(page, { tracks, entries, ai: async () => ({ body: { ok: true, kind: 'meal_photo', food: true, items: AI_ITEMS } }), ...opts });
  const home = await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(line(page).locator('[data-repeat-chip]').first()).toBeVisible();
  return { ...srv, home, errors, phoneReads };
}

for (const [width, height] of [[412, 915], [1280, 900]]) {
  test(`${width}: 폰 밖 — 사진으로 만든 식사 기록에 그 사진이 남는다(하루 기록 사진 길로 한 번 올림), 작은 칸을 누르면 크게 보기`, async ({ page }) => {
    const f = await boot(page, width, height);
    await chip(page, '식사').click();
    await meal(page).locator('[data-meal-file]').setInputFiles(photo);
    await expect(meal(page).locator('[data-meal-item]')).toHaveCount(2);
    // 기록 줄 아래 사진 칸(처음 그릴 때부터) — 하루 기록 첨부를 가리킨다.
    const pic = meal(page).locator('[data-meal-pic]');
    await expect(pic).toHaveCount(1);
    await expect(pic.locator('img')).toHaveAttribute('src', /^blob:/);
    expect(f.state.uploads).toBe(1);
    expect(f.state.diaries).toHaveLength(1);
    await expect.poll(() => photoPatches(f.state).length).toBe(1);
    expect(photoPatches(f.state)[0].body).toEqual({ photo: [{ src: 'att', id: `${DIARY_NOTE}:drv_1` }] });
    expect(f.state.entries.find(e => e.day === TODAY).photo).toEqual([{ src: 'att', id: `${DIARY_NOTE}:drv_1` }]);
    // 사진 칸을 누르면 공용 크게 보기, Esc로 닫힘.
    await pic.click();
    const view = page.locator('[data-basket-photo-view]');
    await expect(view).toBeVisible();
    await expect(view.locator('.diary-photo img')).toHaveAttribute('src', /^blob:/);
    expect(f.state.photoReads.some(k => k === `${DIARY_NOTE}:drv_1:large`)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    expect(f.phoneReads).toEqual([]);
    expect(await noOverflow(page)).toBe(true);
    expect(f.errors).toEqual([]);
  });
}

test.describe('폰 앱', () => {
  test.use({ userAgent: ANDROID });
  test('412: 폰 앱에서 고른 폰 사진 — 올리기 요청 없이 그 폰 사진 번호만 가리키고, 칸·크게 보기는 폰 사진첩 그림', async ({ page }) => {
    const items = [
      { id: '777', name: 'IMG_OTHER.jpg', day: TODAY, taken_at: '2026-10-06T00:40:00.000Z', size_bytes: 5, kind: 'photo', approx: false, width: 1, height: 1 },
      { id: '501', name: photo.name, day: TODAY, taken_at: '2026-10-06T00:30:00.000Z', size_bytes: PNG.length, kind: 'photo', approx: false, width: 1, height: 1 },
    ];
    const f = await boot(page, 412, 915, { phone: { key: 'PhoneKeyForTest_0123456789', items } });
    await chip(page, '식사').click();
    await meal(page).locator('[data-meal-file]').setInputFiles(photo);
    await expect(meal(page).locator('[data-meal-item]')).toHaveCount(2);
    const pic = meal(page).locator('[data-meal-pic]');
    await expect(pic).toHaveCount(1);
    await expect(pic.locator('img')).toHaveAttribute('src', /__phone\/PhoneKeyForTest_0123456789\/thumb\/501\?s=small/);
    await expect.poll(() => photoPatches(f.state).length).toBe(1);
    expect(photoPatches(f.state)[0].body).toEqual({ photo: [{ src: 'ph', id: '501' }] });
    // 다시 올리지 않는다: 하루 기록 길(업로드·하루 기록 만들기) 없음.
    expect(f.state.uploads).toBe(0);
    expect(f.state.diaries).toEqual([]);
    expect(f.phoneReads.some(r => r.startsWith('page?'))).toBe(true);
    await pic.click();
    const view = page.locator('[data-basket-photo-view]');
    await expect(view).toBeVisible();
    await expect(view.locator('img').first()).toHaveAttribute('src', /__phone\/PhoneKeyForTest_0123456789\/thumb\/501\?s=large/);
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    expect(f.errors).toEqual([]);
  });
  test('412: 폰 사진첩에 없는 사진(새로 찍음 등)은 폰 밖과 같은 하루 기록 길', async ({ page }) => {
    const f = await boot(page, 412, 915, { phone: { key: 'PhoneKeyForTest_0123456789', items: [] } });
    await chip(page, '식사').click();
    await meal(page).locator('[data-meal-file]').setInputFiles(photo);
    await expect.poll(() => photoPatches(f.state).length).toBe(1);
    expect(photoPatches(f.state)[0].body.photo[0].src).toBe('att');
    expect(f.state.uploads).toBe(1);
    expect(f.errors).toEqual([]);
  });
});

test('412: 폰 사진을 폰 밖에서 보면 그림 대신 "폰" 칸, 누르면 안내(폰 사진은 폰 앱에서만)', async ({ page }) => {
  const f = await boot(page, 412, 915, { entries: [E('x1', 'm', TODAY, 'meal', { slot: 'breakfast', items: AI_ITEMS }, { photo: [{ src: 'ph', id: '501' }] })] });
  await chip(page, '식사').click();
  const pic = meal(page).locator('[data-meal-pic]');
  await expect(pic).toHaveCount(1);
  await expect(pic).toHaveAttribute('data-ext', '폰');
  await expect(pic.locator('img')).toHaveCount(0);
  await pic.click();
  await expect(page.locator('[data-basket-photo-view]')).toContainText('폰 앱에서 볼 수 있어요');
  await page.keyboard.press('Escape');
  expect(f.phoneReads).toEqual([]);
  expect(f.errors).toEqual([]);
});

test('412: 서버가 사진 가리키기를 거절해도 식사 기록은 남고, 사진 칸은 빠지며 알림 한 줄', async ({ page }) => {
  const f = await boot(page, 412, 915, { photoFail: true });
  await chip(page, '식사').click();
  await meal(page).locator('[data-meal-file]').setInputFiles(photo);
  await expect(page.locator('.kptu-notice').filter({ hasText: '사진은 남기지 못했어요. 식사 기록은 저장했어요.' })).toBeVisible();
  await expect(meal(page).locator('[data-meal-pic]')).toHaveCount(0);
  await expect(meal(page).locator('[data-meal-item]')).toHaveCount(2);
  expect(f.state.entries.filter(e => e.day === TODAY && e.kind === 'meal')).toHaveLength(1);
  expect(f.errors).toEqual([]);
});
