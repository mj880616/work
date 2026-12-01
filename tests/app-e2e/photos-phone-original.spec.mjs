import { test, expect } from '@playwright/test';
import { ANDROID, phonePhotosFixture, openPhotos } from './helpers/phone-photos-fixture.mjs';
// PHOTO-폰사진선명빨리(S73-139): 폰 앱 사진 크게 보기.
// - 크게 보기를 열면 첫 그림부터 원본(__phone/<열쇠>/media/<번호>)을 받는다. 앱이 다시 만든 큰 그림(thumb?s=large)을 거치지 않는다.
// - 앞뒤 사진(두 장 건너까지)은 크게 보기가 미리 받아 두어, 넘기면 새 요청 없이 바로 뜬다.
// - 같은 사진을 닫았다가 다시 열어도 원본 요청이 다시 가지 않는다(이 화면 메모리 보관함).
// 앱 다리·__phone 가로채기는 흉내(phone-photos-fixture.mjs), 사진은 1×1 그림. 목록 순서: ph:1·O1·ph:2·O2·O3·ph:4(ph:9는 O3과 같은 사진).
const reads = (state, re) => state.phoneReads.filter(p => re.test(p));
const viewer = page => page.locator('[data-diary-viewer]');
const slide = (page, i) => viewer(page).locator('.diary-slide').nth(i);

for (const [name, viewport] of [['폰 412', { width: 412, height: 915 }], ['폴드 884', { width: 884, height: 1104 }]]) {
  test.describe(name, () => {
    test.use({ viewport, userAgent: ANDROID, hasTouch: true, isMobile: true });

    test('크게 보기: 첫 그림부터 원본, 앞뒤 미리 받기, 다시 열면 다시 안 받음', async ({ page }) => {
      const { state } = await phonePhotosFixture(page, { app: true });
      // 원본 답(앱 0.5.37: 다시 압축 없이 원본 바이트 그대로). 이 시험만 쓰므로 도우미 위에 덧붙인다(나중에 건 길이 먼저).
      const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
      await page.route('**/__phone/**/media/*', r => {
        const u = new URL(r.request().url());
        state.phoneReads.push(u.pathname.replace(/^.*__phone\//, '') + u.search);
        return r.fulfill({ status: 200, contentType: 'image/jpeg', headers: { 'accept-ranges': 'bytes', 'cache-control': 'no-store' }, body: PNG });
      });
      await openPhotos(page, viewport.width);
      await expect(page.locator('#photosRoot [data-photos-id="ph:2"]')).toBeVisible();
      await page.locator('#photosRoot [data-photos-id="ph:2"]').click();
      await expect(viewer(page)).toBeVisible();
      await expect(viewer(page).locator('[data-diary-viewer-count]')).toHaveText('3 / 6');
      // 보는 장: 원본 주소로 뜬다(blob:), 큰 그림(thumb?s=large)은 한 번도 묻지 않는다.
      const shown = slide(page, 2).locator('.diary-photo');
      await expect(shown).toHaveAttribute('data-img-state', 'shown');
      await expect(shown.locator('img:not(.img-slot-preview)')).toHaveAttribute('src', /^blob:/);
      expect(reads(state, /media\/2$/)).toHaveLength(1);
      expect(reads(state, /thumb\/\d+\?s=large/)).toEqual([]);
      // 두 장 앞(ph:1)은 미리 받아 둔다.
      await expect.poll(() => reads(state, /media\/1$/).length).toBe(1);
      // 넘기기: ← 두 번 → ph:1이 새 요청 없이 바로.
      const strip = viewer(page).locator('[data-diary-viewer-strip]');
      await strip.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(viewer(page).locator('[data-diary-viewer-count]')).toHaveText('2 / 6');
      await page.keyboard.press('ArrowLeft');
      await expect(viewer(page).locator('[data-diary-viewer-count]')).toHaveText('1 / 6');
      await expect(slide(page, 0).locator('.diary-photo')).toHaveAttribute('data-img-state', 'shown');
      expect(reads(state, /media\/1$/)).toHaveLength(1);
      // 닫았다가 ph:2를 다시 열면 원본 요청이 다시 가지 않는다.
      await viewer(page).locator('[data-diary-viewer-close]').click();
      await expect(viewer(page)).toHaveCount(0);
      await page.locator('#photosRoot [data-photos-id="ph:2"]').click();
      await expect(viewer(page)).toBeVisible();
      await expect(slide(page, 2).locator('.diary-photo')).toHaveAttribute('data-img-state', 'shown');
      expect(reads(state, /media\/2$/)).toHaveLength(1);
      expect(reads(state, /thumb\/\d+\?s=large/)).toEqual([]);
      expect(state.errors).toEqual([]);
    });

    test('원본을 못 받으면(옛 앱·오류) 예전 큰 그림으로 한 번 더', async ({ page }) => {
      const { state } = await phonePhotosFixture(page, { app: true });
      await page.route('**/__phone/**/media/*', r => {
        const u = new URL(r.request().url());
        state.phoneReads.push(u.pathname.replace(/^.*__phone\//, '') + u.search);
        return r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"decode","detail":""}' });
      });
      await openPhotos(page, viewport.width);
      await page.locator('#photosRoot [data-photos-id="ph:2"]').click();
      await expect(viewer(page)).toBeVisible();
      await expect(slide(page, 2).locator('.diary-photo')).toHaveAttribute('data-img-state', 'shown');
      expect(reads(state, /media\/2$/)).toHaveLength(1);
      // 큰 그림 길(칸 그림 + [공유] 바이트 준비 — 예전과 같음). 원본을 먼저 물은 뒤다.
      await expect.poll(() => reads(state, /thumb\/2\?s=large/).length).toBeGreaterThanOrEqual(1);
      expect(state.phoneReads.findIndex(p => /media\/2$/.test(p))).toBeLessThan(state.phoneReads.findIndex(p => /thumb\/2\?s=large/.test(p)));
      expect(state.errors).toEqual([]);
    });
  });
}
