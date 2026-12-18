import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { openHeadMenu, sizeBtn } from './helpers/photo-head.mjs';
import { screenFind } from './helpers/screen-find.mjs';
// PHOTO-연속묶기(요청함 11/26): 짧은 시간에 연달아 찍은 사진은 [사진] 목록에서 대표 한 장 + 장수로 묶어 보이고, 크게 보기에서는 묶음 사진이 이어서 넘어간다.
// ⋯ 메뉴 [연속 사진 묶어 보기] 스위치(기본 켜짐)를 끄면 낱장, 켜고 끈 값은 서버(view_prefs.photo_view.burst)에 저장돼 새로 고쳐도 그대로.
// 가짜 사진 칸(1x1 그림)과 지어낸 Supabase 응답만 쓴다. 폰 412·PC 1280.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const mk = (id, day, at) => ({ id, name: `${id}.jpg`, day, taken_at: `${day}T${at}.000Z`, approx: false, kind: 'photo', screenshot: false, duration_ms: null, uploaded_at: `${day}T${at}.000Z`, size_bytes: 100 });
// 10-05: 한 장 + 5장 연사(20초 간격). 10-04: 30초 간격 2장(묶지 않음). 10-03: 3장(1분 간격).
const MEDIA = [
  mk('S1', '2026-10-05', '08:00:00'),
  ...['03:00:00', '03:00:20', '03:00:40', '03:01:00', '03:01:20'].map((at, i) => mk(`B${i + 1}`, '2026-10-05', at)),
  mk('P1', '2026-10-04', '05:00:00'), mk('P2', '2026-10-04', '05:00:30'),
  ...[0, 1, 2].map(i => mk(`C${i + 1}`, '2026-10-03', `02:0${i}:00`)),
];
const newest = (a, b) => b.taken_at.localeCompare(a.taken_at) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
async function fixture(page, width, media = MEDIA) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(() => { window.KPTUOdWarm = { run: () => null }; });
  await openHome(page);
  const server = await installViewPrefsServer(page);
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_diary_stars', r => r.fulfill({ json: [] }));
  await page.route(u => u.origin === SB && u.pathname === '/functions/v1/onedrive-photos', async r => {
    const body = r.request().postDataJSON();
    if (body.action === 'photo') return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (body.action === 'status') return r.fulfill({ json: { configured: true, connected: true, folder: { name: '카메라' }, can_delete: true } });
    if (body.action === 'sync') return r.fulfill({ json: { more: false, indexing: false } });
    if (body.action === 'library') { const items = media.slice().sort(newest); return r.fulfill({ json: { items, next_cursor: null, indexing: false } }); }
    if (body.action === 'months') { const months = {}; for (const m of media) months[m.day.slice(0, 7)] = (months[m.day.slice(0, 7)] || 0) + 1; return r.fulfill({ json: { months, total: media.length } }); }
    return r.fulfill({ status: 400, json: { error: 'action_invalid' } });
  });
  return server;
}
async function openPhotos(page, width, media = MEDIA) {
  if (width <= 760) {
    { await page.locator('.mobile-tabs [data-menu-id="files"]:visible').click(); await page.locator('#appView [data-menu-sub-tabs] [data-view="photos"]:visible').click(); } // MENU-폰막대(요청 4123번): 메뉴 칸은 모두 하단바([메뉴] 창에 메뉴 줄 없음)
  } else await page.locator('#appView>.app-nav').getByRole('link', { name: '사진', exact: true }).click();
  await expect(page.locator('#photosView')).toBeVisible();
  await expect(page.locator('#photosRoot [data-photos-list] [data-photos-id]')).toHaveCount(media.length);
}
const cells = page => page.locator('#photosRoot [data-photos-list] .diary-grid-item:visible');
const dayCells = (page, day) => page.locator(`#photosRoot [data-photos-day="${day}"] + .photos-grid .diary-grid-item:visible`);
const marks = page => page.locator('#photosRoot [data-photos-burst-mark]');
const toggle = page => page.locator('#photosHeadMenu [data-photos-burst-toggle]');

for (const [width, touch] of [[412, true], [1280, false]]) {
  test.describe(`연속 사진 묶어 보기 ${width}`, () => {
    test.use({ hasTouch: touch, isMobile: touch });
    test('기본 켜짐: 연달아 찍은 3장 이상만 대표 한 장 + 장수로 묶인다', async ({ page }) => {
      await fixture(page, width);
      await openPhotos(page, width);
      await expect(cells(page)).toHaveCount(1 + 1 + 2 + 1);                 // 10-05: 한 장 + 연사 대표 · 10-04: 2장 그대로 · 10-03: 대표
      await expect(dayCells(page, '2026-10-05')).toHaveCount(2);
      await expect(dayCells(page, '2026-10-04')).toHaveCount(2);
      await expect(dayCells(page, '2026-10-03')).toHaveCount(1);
      await expect(marks(page)).toHaveCount(2);
      await expect(page.locator('#photosRoot [data-photos-burst="5"] [data-photos-burst-mark]')).toHaveText('5장');
      await expect(page.locator('#photosRoot [data-photos-burst="3"] [data-photos-burst-mark]')).toHaveText('3장');
      await expect(page.locator('#photosRoot [data-photos-burst="5"]')).toHaveAttribute('aria-label', /연속 사진 5장 묶음/);
      await expect(page.locator('#photosRoot [data-photos-id="B5"]')).toHaveAttribute('data-photos-burst', '5'); // 화면 순서 첫 장(가장 늦게 찍은 장)이 대표
      for (const id of ['B1', 'B2', 'B3', 'B4']) await expect(page.locator(`#photosRoot [data-photos-id="${id}"]`)).toBeHidden();
    });

    test('대표를 누르면 크게 보기에서 묶음 사진이 이어서 넘어간다', async ({ page }) => {
      await fixture(page, width);
      await openPhotos(page, width);
      await page.locator('#photosRoot [data-photos-id="B5"]').click();
      const count = page.locator('[data-diary-viewer-count]');
      await expect(count).toHaveText(`2 / ${MEDIA.length}`);                    // 한 장(S1) 다음이 대표
      await page.keyboard.press('ArrowRight');
      await expect(count).toHaveText(`3 / ${MEDIA.length}`);                    // 묶음 안 다음 사진(숨은 칸)으로 넘어감
      await page.keyboard.press('ArrowRight');
      await expect(count).toHaveText(`4 / ${MEDIA.length}`);
    });

    test('스위치를 끄면 낱장, 켜면 다시 묶음 · 서버에 저장돼 새로 고쳐도 유지', async ({ page }) => {
      const server = await fixture(page, width);
      await openPhotos(page, width);
      await openHeadMenu(page);
      await expect(toggle(page)).toHaveAttribute('aria-checked', 'true');
      await toggle(page).click();
      await expect(cells(page)).toHaveCount(MEDIA.length);
      await expect(marks(page)).toHaveCount(0);
      await expect.poll(() => server.value?.photo_view?.burst).toBe(false);
      // 새로 고쳐도 꺼진 채(서버 값).
      await page.reload();
      await openPhotos(page, width);
      await expect(cells(page)).toHaveCount(MEDIA.length);
      await openHeadMenu(page);
      await expect(toggle(page)).toHaveAttribute('aria-checked', 'false');
      // 다시 켜면 묶음, 기본값(켜짐)은 칸을 적지 않는다.
      await toggle(page).click();
      await expect(cells(page)).toHaveCount(5);
      await expect(marks(page)).toHaveCount(2);
      await expect.poll(() => server.value?.photo_view?.burst).toBeUndefined();
      await page.reload();
      await openPhotos(page, width);
      await expect(cells(page)).toHaveCount(5);
    });

    test('같은 종류: 날짜 순서가 아닌 정렬 · 찾는 중 · 월·연 보기에서는 묶지 않는다(스위치도 숨김)', async ({ page }) => {
      await fixture(page, width);
      await openPhotos(page, width);
      await expect(marks(page)).toHaveCount(2);
      // 정렬: 파일 이름 가나다 → 낱장 · 스위치 없음 → 찍은 날 최근 먼저로 돌아오면 다시 묶임
      const sortBtn = page.locator('[data-sf-tools="photos"] [data-photos-sort]');
      await sortBtn.click();
      await page.locator('#photosSortMenu button').nth(3).click();
      await expect(cells(page)).toHaveCount(MEDIA.length);
      await expect(marks(page)).toHaveCount(0);
      await openHeadMenu(page);
      await expect(toggle(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await sortBtn.click();
      await page.locator('#photosSortMenu button').nth(0).click();
      await expect(cells(page)).toHaveCount(5);
      // 찾는 중: 이름에 맞는 사진은 모두 낱장으로
      const box = await screenFind(page);
      await box.fill('B');
      await expect(cells(page)).toHaveCount(5);
      await expect(marks(page)).toHaveCount(0);
      await expect(page.locator('#photosRoot [data-photos-id="B1"]')).toBeVisible();
      await box.fill('');
      await expect(marks(page)).toHaveCount(2);
      // 월 보기: 묶음 표시도 스위치도 없다
      for (let k = 0; k < 8 && !(await page.locator('#photosRoot [data-photos-zoom]').count()); k++) { await openHeadMenu(page); await sizeBtn(page, '-1').click(); }
      await expect(page.locator('#photosRoot [data-photos-zoom]')).toHaveAttribute('data-photos-zoom', 'month');
      await expect(marks(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await openHeadMenu(page); // 메뉴는 열 때 그린다 — 월 보기에서 다시 열면 스위치 줄이 없다
      await expect(toggle(page)).toHaveCount(0);
    });

    test('요청 #4179: 고르는 중에도 묶음 그대로 — 대표 칸을 고르면 묶음 사진 모두, 고르기를 끝내도 그대로', async ({ page }) => {
      await fixture(page, width);
      await openPhotos(page, width);
      const b = await page.locator('#photosRoot [data-photos-id="B5"]').boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up();
      await expect(page.locator('#photosRoot.is-selecting')).toHaveCount(1);
      await expect(cells(page)).toHaveCount(5);                                   // 묶음이 풀리지 않는다
      await expect(page.locator('[data-photos-sel-count]')).toHaveText('5개 선택됨'); // 대표 칸 = 묶음 5장
      await expect(page.locator('#photosRoot [data-photos-id="B5"]')).toHaveAttribute('aria-pressed', 'true');
      // 대표 칸을 한 번 더 누르면 묶음 모두 풀림, 낱장(S1)은 그 한 장.
      await page.locator('#photosRoot [data-photos-id="B5"]').click();
      await expect(page.locator('[data-photos-sel-count]')).toHaveText('0개 선택됨');
      await page.locator('#photosRoot [data-photos-id="S1"]').click();
      await expect(page.locator('[data-photos-sel-count]')).toHaveText('1개 선택됨');
      await page.locator('[data-photos-sel-off]').click();
      await expect(page.locator('#photosRoot.is-selecting')).toHaveCount(0);
      await expect(cells(page)).toHaveCount(5);
    });
  });
}

// 요청 #4179: 묶음 보기에서 화면 중간의 사진을 꾹 눌러 고르기를 시작해도 그 사진이 제자리(화면 위치·스크롤 그대로)에 있어야 한다.
// 날마다 연사 5장 묶음 + 낱장 2장을 12일치 — 누른 사진 위에 묶음이 여럿 있어, 고르기가 묶음을 풀면 아래로 크게 밀린다.
const LONG = [];
for (let d = 0; d < 12; d++) {
  const day = `2026-09-${String(28 - d).padStart(2, '0')}`;
  LONG.push(mk(`L${d}a`, day, '09:00:00'), mk(`L${d}b`, day, '07:00:00'));
  for (let k = 0; k < 5; k++) LONG.push(mk(`L${d}r${k}`, day, `03:00:${String(k * 10).padStart(2, '0')}`));
}
const scrollState = page => page.evaluate(() => {
  const out = [document.scrollingElement.scrollTop];
  for (let el = document.querySelector('#photosRoot [data-photos-list]'); el; el = el.parentElement) if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'visible') out.push(el.scrollTop);
  return out;
});
for (const [width, touch] of [[412, true], [884, true], [1280, false]]) {
  test.describe(`묶음 보기 꾹 눌러 고르기 제자리 ${width}`, () => {
    test.use({ hasTouch: touch, isMobile: touch && width < 800 });
    test('화면 중간 사진을 꾹 누르면 그 사진이 골라지고 위치가 그대로(스크롤은 고르기 막대 높이만)', async ({ page }) => {
      await fixture(page, width, LONG);
      await openPhotos(page, width, LONG);
      await expect(marks(page)).toHaveCount(12);
      const target = page.locator('#photosRoot [data-photos-id="L7a"]');
      // 고른 사진이 화면 가운데쯤 오게 굴린다(그 위에 묶음 7개).
      await target.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(300);
      const before = await target.boundingBox(), scrollBefore = await scrollState(page);
      expect(before.y).toBeGreaterThan(100);
      await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
      await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up();
      await expect(page.locator('#photosRoot.is-selecting')).toHaveCount(1);
      await expect(target).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[data-photos-sel-count]')).toHaveText('1개 선택됨');
      await page.waitForTimeout(300);
      const after = await target.boundingBox();
      expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(4);
      // 스크롤: 고르기 막대(목록 위에 붙는 한 줄, 공용 .kptu-selbar)가 들어오는 높이만큼만 브라우저가 맞춘다(그 밖에는 그대로).
      // 고치기 전에는 묶음이 풀려 누른 사진 위 숨은 칸 28장이 펼쳐지며 수백 px 밀렸다.
      // 막대 한 줄 자리 = 막대 높이(S8: 40px 이하) + 아래 여백·칸 사이 간격 → 48px 안.
      const barH = 48;
      const scrollAfter = await scrollState(page);
      expect(scrollAfter.length).toBe(scrollBefore.length);
      scrollAfter.forEach((v, i) => { expect(v - scrollBefore[i]).toBeGreaterThanOrEqual(0); expect(v - scrollBefore[i]).toBeLessThanOrEqual(barH); });
      await expect(marks(page)).toHaveCount(12); // 묶음이 풀리지 않는다
      // 고르기를 끝내도 제자리.
      await page.locator('[data-photos-sel-off]').click();
      await expect(page.locator('#photosRoot.is-selecting')).toHaveCount(0);
      await page.waitForTimeout(300);
      expect(Math.abs((await target.boundingBox()).y - before.y)).toBeLessThanOrEqual(4);
    });
  });
}
