import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';
// 요청 #4221(폰 영상 재생 안 됨): 사진 크게 보기(app/photo-strip.js) 동영상 재생의 공용 부분.
//  ① 재생을 누르면 <video>의 poster가 칸의 미리보기 그림이다(기기 기본 회색 재생 그림을 보이지 않음).
//  ② 영상이 오류로 끝나면 한 줄 알림 + ▶ 되돌림(도는 표시만 남지 않음).
//  ③ 오류 없이 첫 장면이 끝내 안 오면(응답이 멈춤) 기다림(PLAY_WAIT_MS) 뒤 같은 알림 + ▶ 되돌림.
//  ④ 알림 줄은 아래 단추 줄과 겹치지 않고, 가로로 넘치지 않는다(폰 412·PC 1280).
// 요청 #4246: ⑤ 재생 주소를 못 받으면 '재생하지 못했어요'(삭제 글 아님). ⑥ play가 {url, next}를 주면 이 주소를 못 틀 때 다음 원본으로(폰 원본 → 클라우드).
// 부품 하나를 실제 앱 CSS가 걸린 빈 쪽에 붙여 시험한다. 그림·영상은 모두 가짜(네트워크 없음).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const CSS = ['theme-tokens', 'base-ui', 'desktop-ui', 'ui-standard', 'diary'];
const THUMB = `${appOrigin}/__fake-thumb__/v1.png`;
const BAD = `${appOrigin}/__fake-video__/bad.mp4`;
const STALL = `${appOrigin}/__fake-video__/stall.mp4`;

// mode: 'url'(주소 하나) | 'throw'(주소를 못 받음) | 'chain'(오류 나는 주소 → 다음 원본 STALL).
async function mount(page, width, videoUrl, mode = 'url') {
  await page.setViewportSize({width, height: 860});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const blank = `${appOrigin}/__strip-video-blank__.html`;
  await page.route(blank, r => r.fulfill({contentType: 'text/html', body: `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${CSS.map(n => `<link rel="stylesheet" href="/app/${n}.css">`).join('')}</head><body><main id="host"></main></body></html>`}));
  await page.route(THUMB, r => r.fulfill({contentType: 'image/png', body: PNG}));
  await page.route(BAD, r => r.fulfill({status: 200, contentType: 'video/mp4', body: Buffer.from('not a video at all')}));
  // 멈춘 응답: 답하지 않는다(폰 앱 다리가 엉뚱한 구간을 주어 첫 장면이 안 오는 경우와 같은 모양).
  await page.route(STALL, () => {});
  await page.goto(blank);
  await page.evaluate(async ({thumb, video, mode, stall}) => {
    const m = await import('/app/photo-strip.js');
    window.__strip = {wait: m.PLAY_WAIT_MS, fail: m.PLAY_FAIL};
    const items = [{id: 'v1', video: true, duration_ms: 42000, kind: 'phone'}, {id: 'p2', kind: 'phone'}];
    m.openPhotoStrip({host: document.querySelector('#host'), list: () => items, index: 0, title: '가짜 사진',
      element: () => Object.assign(document.createElement('img'), {className: 'diary-photo', src: thumb, alt: ''}),
      label: () => '가짜', when: () => '', isStarred: () => false, toggleStar: () => {},
      deletable: () => ({ok: false, title: ''}), take: () => null, restore: () => {}, commit: async () => {},
      play: async () => {
        if (mode === 'throw') throw new Error('onedrive_media_unavailable');
        if (mode === 'chain') return {url: video, next: async () => { window.__nextCalls = (window.__nextCalls || 0) + 1; return {url: stall, next: null}; }};
        return video;
      }, badge: () => '0:42'});
  }, {thumb: THUMB, video: videoUrl, mode, stall: STALL});
  await expect(page.locator('[data-strip-play]')).toHaveCount(1);
  return errors;
}

const noteLine = page => page.locator('[data-diary-viewer-note-text]');

async function noOverlap(page) {
  const r = await page.evaluate(() => {
    const n = document.querySelector('[data-diary-viewer-note]').getBoundingClientRect();
    const a = document.querySelector('.diary-viewer-actions').getBoundingClientRect();
    return {overlap: n.height > 0 && a.height > 0 && n.bottom > a.top + 0.5 && n.top < a.bottom - 0.5, wide: document.documentElement.scrollWidth > innerWidth + 1};
  });
  expect(r).toEqual({overlap: false, wide: false});
}

for (const width of [412, 1280]) {
  test(`${width}px: 재생 오류면 한 줄 알림과 ▶ 되돌림`, async ({page}) => {
    const errors = await mount(page, width, BAD);
    await page.locator('[data-strip-play]').click();
    // ② 오류 → 알림 + ▶ 되돌림, <video> 없음.
    const fail = await page.evaluate(() => window.__strip.fail);
    await expect(noteLine(page)).toHaveText(fail);
    await expect(page.locator('video.diary-viewer-video')).toHaveCount(0);
    await expect(page.locator('[data-strip-play]')).toHaveCount(1);
    await expect(page.locator('[data-strip-play]')).toContainText('0:42');
    await noOverlap(page);
    expect(errors).toEqual([]);
  });

  test(`${width}px: 첫 장면이 끝내 안 오면 기다림 뒤 알림과 ▶ 되돌림, poster는 미리보기`, async ({page}) => {
    await page.clock.install();
    const errors = await mount(page, width, STALL);
    await page.locator('[data-strip-play]').click();
    const v = page.locator('video.diary-viewer-video');
    await expect(v).toHaveCount(1);
    expect(await v.evaluate(x => x.poster)).toBe(THUMB);
    const {wait, fail} = await page.evaluate(() => window.__strip);
    // 기다림 전에는 알림 없음(조금 늦는 영상은 그대로 둔다).
    await page.clock.runFor(wait - 1000);
    await expect(v).toHaveCount(1);
    await expect(noteLine(page)).not.toHaveText(fail);
    await page.clock.runFor(2000);
    await expect(noteLine(page)).toHaveText(fail);
    await expect(v).toHaveCount(0);
    await expect(page.locator('[data-strip-play]')).toHaveCount(1);
    await noOverlap(page);
    // ▶를 다시 누르면 다시 재생을 시도한다.
    await page.locator('[data-strip-play]').click();
    await expect(page.locator('video.diary-viewer-video')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

for (const width of [412, 1280]) {
  test(`${width}px: 재생 주소를 못 받으면 '재생하지 못했어요'(삭제 글 아님)`, async ({page}) => {
    const errors = await mount(page, width, BAD, 'throw');
    await page.locator('[data-strip-play]').click();
    await expect(noteLine(page)).toHaveText('재생하지 못했어요.');
    await expect(noteLine(page)).not.toContainText('삭제');
    await expect(page.locator('[data-strip-play]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test(`${width}px: 첫 원본을 못 틀면 다음 원본으로 한 번 더`, async ({page}) => {
    const errors = await mount(page, width, BAD, 'chain');
    await page.locator('[data-strip-play]').click();
    // BAD(오류) → next → STALL 주소로 새 <video>.
    await expect.poll(() => page.evaluate(() => window.__nextCalls || 0)).toBe(1);
    const v = page.locator('video.diary-viewer-video');
    await expect(v).toHaveCount(1);
    expect(await v.evaluate(x => x.getAttribute('src'))).toBe(STALL);
    await expect(noteLine(page)).not.toHaveText(await page.evaluate(() => window.__strip.fail));
    expect(errors).toEqual([]);
  });
}
