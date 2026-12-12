import { test, expect } from '@playwright/test';
import { ANDROID, phonePhotosFixture, openPhotos } from './helpers/phone-photos-fixture.mjs';
// 요청 4246(사용자 결정 "로컬 사진 영상은 무조건 로컬 우선"): 폰 앱 사진 크게 보기.
// - 폰과 원드라이브에 다 있는 사진·영상은 목록에 원드라이브 칸 한 장으로 보이지만, 크게 보기 그림·재생 원본은 폰 것(__phone/<열쇠>/media/<번호>)을 먼저 쓴다.
// - 폰 것을 못 틀 때만 원드라이브 원본 주소(media-url play)로 간다.
// - 재생 실패 글에 '삭제'가 붙지 않는다(예전: '삭제하지 못했어요: 원본 주소를 받지 못했어요…').
// 앱 다리·__phone 가로채기는 흉내(phone-photos-fixture.mjs). O3 = 폰 9번과 같은 사진, O5 = 폰 5번과 같은 동영상(가짜 이름·1×1 그림).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const VID = { name: 'VID_5.mp4', day: '2026-10-24', taken_at: '2026-10-24T03:00:00.000Z', size_bytes: 555, duration_ms: 42000, approx: false, screenshot: false, uploaded_at: '2026-10-24T03:00:00.000Z' };
const EXTRA = { od: [{ ...VID, id: 'O5', kind: 'video' }], phone: [{ ...VID, id: '5', kind: 'video', width: 10, height: 10 }] };
const viewer = page => page.locator('[data-diary-viewer]');
const noteLine = page => viewer(page).locator('[data-diary-viewer-note-text]');

// phoneVideo: 'stall'(답 없음 — 재생 시작을 기다리는 모양) | 'bad'(영상이 아닌 바이트 → 재생 오류).
async function setup(page, { phoneVideo = 'stall' } = {}) {
  const { state } = await phonePhotosFixture(page, { app: true, extra: EXTRA });
  state.media = [];
  await page.route('**/__phone/**/media/*', r => {
    const u = new URL(r.request().url());
    state.phoneReads.push(u.pathname.replace(/^.*__phone\//, '') + u.search);
    if (/media\/5$/.test(u.pathname)) {
      if (phoneVideo === 'stall') return undefined;
      return r.fulfill({ status: 200, contentType: 'video/mp4', body: Buffer.from('not a video at all') });
    }
    return r.fulfill({ status: 200, contentType: 'image/jpeg', headers: { 'cache-control': 'no-store' }, body: PNG });
  });
  // 원드라이브 원본 주소: 받지 못함(서버가 주소 없이 답함 — 사용자 화면의 '원본 주소를 받지 못했어요'와 같은 모양).
  await page.route(u => u.pathname === '/functions/v1/onedrive-photos', r => {
    const body = r.request().postDataJSON();
    if (body?.action !== 'media-url') return r.fallback();
    state.media.push(`${body.id}:${body.purpose}`);
    return r.fulfill({ json: { url: null } });
  });
  return state;
}

for (const [name, viewport] of [['폰 412', { width: 412, height: 915 }], ['폴드 884', { width: 884, height: 1104 }]]) {
  test.describe(name, () => {
    test.use({ viewport, userAgent: ANDROID, hasTouch: true, isMobile: true });

    test('폰·원드라이브에 다 있는 사진: 크게 보기 그림은 폰 원본', async ({ page }) => {
      const state = await setup(page);
      await openPhotos(page, viewport.width);
      // 목록에는 원드라이브 칸 한 장(폰 9번은 숨은 사본).
      await expect(page.locator('#photosRoot [data-photos-id="O3"]')).toBeVisible();
      await expect(page.locator('#photosRoot [data-photos-id="ph:9"]')).toHaveCount(0);
      await page.locator('#photosRoot [data-photos-id="O3"]').click();
      await expect(viewer(page)).toBeVisible();
      await expect.poll(() => state.phoneReads.filter(p => /media\/9$/.test(p)).length).toBeGreaterThanOrEqual(1);
      expect(state.media).toEqual([]);
      expect(state.errors).toEqual([]);
    });

    test('폰·원드라이브에 다 있는 동영상: ▶는 폰 원본으로 재생(원드라이브 주소를 묻지 않음)', async ({ page }) => {
      const state = await setup(page, { phoneVideo: 'stall' });
      await openPhotos(page, viewport.width);
      await expect(page.locator('#photosRoot [data-photos-id="O5"]')).toBeVisible();
      await page.locator('#photosRoot [data-photos-id="O5"]').click();
      await expect(viewer(page)).toBeVisible();
      await viewer(page).locator('[data-strip-play]').first().click();
      const v = viewer(page).locator('video.diary-viewer-video');
      await expect(v).toHaveCount(1);
      expect(await v.evaluate(x => x.getAttribute('src'))).toMatch(/__phone\/[^/]+\/media\/5$/);
      expect(state.media).toEqual([]);
      expect(state.errors).toEqual([]);
    });

    test('폰 원본을 못 틀면 그때만 원드라이브로, 그것도 안 되면 재생 실패 글(삭제 글 없음)', async ({ page }) => {
      const state = await setup(page, { phoneVideo: 'bad' });
      await openPhotos(page, viewport.width);
      await page.locator('#photosRoot [data-photos-id="O5"]').click();
      await expect(viewer(page)).toBeVisible();
      await viewer(page).locator('[data-strip-play]').first().click();
      // 폰 먼저 → 못 틀어서 원드라이브 재생 주소 → 주소 없음.
      await expect.poll(() => state.media).toEqual(['O5:play']);
      expect(state.phoneReads.some(p => /media\/5$/.test(p))).toBe(true);
      await expect(noteLine(page)).toHaveText('재생하지 못했어요: 원본 주소를 받지 못했어요. 잠시 뒤 다시 해 주세요.');
      await expect(noteLine(page)).not.toContainText('삭제');
      await expect(viewer(page).locator('video.diary-viewer-video')).toHaveCount(0);
      await expect(viewer(page).locator('[data-strip-play]')).toHaveCount(1);
      expect(state.errors).toEqual([]);
    });
  });
}
