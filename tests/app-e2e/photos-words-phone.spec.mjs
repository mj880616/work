import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { screenFind } from './helpers/screen-find.mjs';
// V91-PS1(#3829): 폰 앱에서 '찾는 말'에 든 낱말로 찾으면 그 사진이 반드시 나와야 한다.
// 원인 ①(사실): 폰 사진의 원드라이브 사본이 목록에 이미 보이면, 찾기로 받은 폰 사진은 '같은 사진'이라 더하지 않고 버렸다.
//   찾는 말은 폰 사진 열쇠(ms:<번호>)에 붙어 있어 원드라이브 사본은 걸린 칸으로 보지 않았다 → '맞는 사진이 없어요'.
// 원인 ②(사실): 서버 찾기(app_photo_find)가 실패해도 조용히 '맞는 사진이 없어요'로 보였다(실패와 없음을 구분 못 함).
// 지킬 것: ① 같은 사진이 목록에 다른 출처로 보이면 그 칸을 찾은 칸으로 보인다(한 장, '찾는 말' 표시), 받지 않은 폰 사진도 보인다.
//          ② 서버 찾기가 실패하면 '사진을 찾지 못했어요 [다시]', [다시]를 누르면 다시 찾는다.
// 지어낸 서버·지어낸 앱 다리(네트워크 없음), 가짜 낱말·가짜 열쇠만.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const CDN = 'https://od-thumb.example.test';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/0.5.40';
const KEY = 'PhoneKeyForTest_0123456789';
const od = (id, name, at, size) => ({ id, name, day: at.slice(0, 10), taken_at: at, uploaded_at: at, size_bytes: size, approx: false, kind: 'photo', screenshot: false, duration_ms: null });
const ph = (id, name, at, size) => ({ id, name, day: at.slice(0, 10), taken_at: at, uploaded_at: at, size_bytes: size, approx: false, kind: 'photo', width: 10, height: 10, duration_ms: null, screenshot: false });
// 원드라이브 O7 = 폰 7번과 같은 사진(이름·크기·시각 같음).
const OD = [od('O1', 'a.jpg', '2026-10-30T03:00:00.000Z', 111), od('O7', 'IMG_7.jpg', '2026-10-20T03:00:00.000Z', 777)];
// 폰 9번은 처음 받은 쪽에 없다(옛 사진) — 찾기로만 받는다.
const PHONE = [ph('1', 'IMG_1.jpg', '2026-10-31T03:00:00.000Z', 10), ph('7', 'IMG_7.jpg', '2026-10-20T03:00:00.000Z', 777), ph('5', 'IMG_5.jpg', '2026-10-10T03:00:00.000Z', 50)];
const OLD = ph('9', 'IMG_9.jpg', '2019-05-04T03:00:00.000Z', 90);
// 폰 앱이 자동으로 붙인 찾는 말(폰 열쇠).
const WORDS = ['5', '7', '9'].map(id => ({ s: 'phone', k: `ms:${id}`, word: '가짜등산', d: [...PHONE, OLD].find(p => p.id === id).day }));

async function fixture(page) {
  const state = { errors: [], finds: [], failFind: false };
  page.on('pageerror', e => state.errors.push(e.message));
  await page.addInitScript(() => { window.KPTUOdWarm = { run: () => null }; });
  await page.addInitScript(key => {
    const listeners = [];
    const prev = window.KPTUAppShell;
    window.KPTUAppShell = {
      postMessage(m) {
        if (m === 'photos:hello' || m === 'photos:ask') setTimeout(() => listeners.forEach(fn => fn({ data: `photos:state:{"access":"full","key":"${key}","trash":true}` })), 0);
        prev?.postMessage?.(m);
      },
      addEventListener(type, fn) { if (type === 'message') listeners.push(fn); prev?.addEventListener?.(type, fn); },
    };
  }, KEY);
  await installViewPrefsServer(page, { photo_sources_phone: { onedrive: true, gdrive: false, phone: true } });
  await openHome(page, { beforeLoad: async () => {
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_diary_stars', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_photo_tags', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_photo_info_edits', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_photo_words', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_my_features', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === CDN, r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
    // 뜻 비슷 찾기(서버 AI): 비슷한 말 하나 — 이 말로는 아무것도 안 걸린다(사용자 화면과 같은 모양).
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/ai-assist', r => r.fulfill({ json: { words: ['가짜산행'], from: '', to: '' } }));
    // 찾기 함수: 숨김 아닌 찾는 말 앞부분 맞춤.
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_photo_find', r => {
      const b = r.request().postDataJSON();
      state.finds.push(b);
      if (state.failFind) return r.fulfill({ status: 500, json: { code: '57014', message: 'canceling statement due to statement timeout' } });
      const items = WORDS.filter(w => b.p_words.every(q => w.word.startsWith(q))).map(w => ({ s: w.s, k: w.k, d: w.d, w: 'word' }));
      return r.fulfill({ json: { items, more: false } });
    });
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/onedrive-photos', async r => {
      const body = r.request().postDataJSON();
      if (body.action === 'status') return r.fulfill({ json: { configured: true, connected: true, folder: { name: '카메라' }, can_delete: true, whole: true } });
      if (body.action === 'sync') return r.fulfill({ json: { more: false, indexing: false, changed: 0 } });
      if (body.action === 'photo-urls') return r.fulfill({ json: { urls: Object.fromEntries(body.ids.map(id => [id, `${CDN}/${body.size}/${id}.png`])), failed: {} } });
      if (body.action === 'library') return r.fulfill({ json: { items: Array.isArray(body.star_ids) ? OD.filter(p => body.star_ids.includes(p.id)) : OD, next_cursor: null, indexing: false } });
      if (body.action === 'months') return r.fulfill({ json: { months: { '2026-10': OD.length }, total: OD.length } });
      if (body.action === 'folders-tree') return r.fulfill({ json: { top: { id: 'T', name: '카메라', count: OD.length, total: OD.length }, folders: [], indexing: false } });
      if (body.action === 'trash-list') return r.fulfill({ json: { items: [], purged: 0, truncated: false } });
      return r.fulfill({ status: 400, json: { error: 'action_invalid' } });
    });
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/gdrive-photos', r => r.fulfill({ status: 424, json: { ok: false, error: 'drive_not_connected' } }));
    // 앱이 WebView 안에서 답하는 폰 사진(서버로 나가지 않음).
    await page.route('**/__phone/**', r => {
      const u = new URL(r.request().url());
      if (!u.pathname.includes(`/__phone/${KEY}/`)) return r.fulfill({ status: 404, body: '' });
      if (u.pathname.endsWith('/page')) return r.fulfill({ json: { items: PHONE, next: null, total: PHONE.length } });
      if (u.pathname.endsWith('/ids')) { const want = (u.searchParams.get('ids') || '').split(','); return r.fulfill({ json: { items: [...PHONE, OLD].filter(p => want.includes(p.id)) } }); }
      if (u.pathname.endsWith('/folders')) return r.fulfill({ json: { folders: [{ id: 'DCIM/Camera/', name: 'Camera', count: PHONE.length, cover: PHONE[0] }] } });
      if (u.pathname.endsWith('/months')) return r.fulfill({ json: { months: { '2026-10': PHONE.length } } });
      if (u.pathname.endsWith('/days')) return r.fulfill({ json: { days: {} } });
      if (u.pathname.includes('/thumb/')) return r.fulfill({ status: 200, contentType: 'image/jpeg', body: PNG });
      return r.fulfill({ status: 404, body: '' });
    });
  } });
  return state;
}
const cells = page => page.locator('#photosRoot [data-photos-list] [data-photos-open]');
const cellIds = page => cells(page).evaluateAll(els => els.map(e => e.dataset.photosId));
const foot = page => page.locator('#photosRoot [data-photos-foot]');
async function openPhotos(page) {
  if (await page.locator('.mobile-tabs [data-view="photos"]').isVisible()) await page.locator('.mobile-tabs [data-view="photos"]').click();
  else { await page.locator('#mobileMenuTab').click(); await page.locator('#mobileMenu nav').getByRole('button', { name: '사진', exact: true }).click(); }
  await expect(page.locator('#photosView')).toBeVisible();
}

test.describe('폰 앱 412', () => {
  test.use({ viewport: { width: 412, height: 915 }, userAgent: ANDROID, hasTouch: true, isMobile: true });

  test('찾는 말로 찾기: 원드라이브 사본이 보이는 폰 사진도 · 받지 않은 폰 사진도 나온다', async ({ page }) => {
    const state = await fixture(page);
    await openPhotos(page);
    // 처음 목록: 원드라이브 O7과 폰 7번은 같은 사진이라 한 장(O7)만 보인다.
    await expect.poll(() => cellIds(page)).toEqual(['ph:1', 'O1', 'O7', 'ph:5']);
    const box = await screenFind(page);
    await box.fill('가짜등산');
    await expect.poll(() => state.finds.map(f => f.p_words.join(' '))).toContain('가짜등산');
    await expect(foot(page)).toHaveText('찾은 사진 3장');
    await expect.poll(() => cellIds(page)).toEqual(['O7', 'ph:5', 'ph:9']);
    for (const id of ['O7', 'ph:5', 'ph:9']) await expect(cells(page).and(page.locator(`[data-photos-id="${id}"]`)).locator('[data-photos-word-mark]')).toHaveText('찾는 말');
    await expect(page.locator('#photosRoot [data-photos-find-none]')).toHaveCount(0);
    expect(state.errors).toEqual([]);
  });

  test('서버 찾기가 실패하면 \'맞는 사진이 없어요\' 대신 \'사진을 찾지 못했어요 [다시]\' · [다시]로 다시 찾는다', async ({ page }) => {
    const state = await fixture(page);
    await openPhotos(page);
    await expect.poll(() => cellIds(page)).toEqual(['ph:1', 'O1', 'O7', 'ph:5']);
    state.failFind = true;
    const box = await screenFind(page);
    await box.fill('가짜등산');
    // 비슷한 말로 다시 찾기(서버 AI 풀이 뒤 한 번 더 찾음)까지 끝난 뒤에 본다 — 그 뒤에도 실패 줄.
    await expect(page.locator('#sfAlso')).toHaveText('비슷한 말로도 찾았어요: 가짜산행');
    await expect.poll(() => state.finds.map(f => f.p_words.join(' '))).toContain('가짜산행');
    await expect(foot(page).locator('[data-wait-fail]')).toContainText('사진을 찾지 못했어요');
    await expect(foot(page)).not.toContainText('맞는 사진이 없어요');
    await expect(page.locator('#photosRoot [data-wait]')).toHaveCount(0);
    state.failFind = false;
    await foot(page).getByRole('button', { name: '다시' }).click();
    await expect(foot(page)).toHaveText('찾은 사진 3장');
    await expect.poll(() => cellIds(page)).toEqual(['O7', 'ph:5', 'ph:9']);
    expect(state.errors).toEqual([]);
  });
});
