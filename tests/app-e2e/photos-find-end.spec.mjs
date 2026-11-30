import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { screenFind } from './helpers/screen-find.mjs';
// S73-124 PHOTO-찾기끝(사용자 11/30 18:20 "사진 키워드 검색 안됨 무한 웨이팅"): 사진 화면 맨 위 칸 찾기는 받아 둔 사진 안에서 거른다.
// 맞는 칸이 없으면 밑 줄(기다림)이 늘 화면에 있어 다음 쪽 받기가 끝없이 이어지고 기다림만 보였다.
// 지어낸 원드라이브 서버(사진이 끝없이 이어짐 = 많은 사진), 폰 412.
// 지킬 것: [사진]·[달력]·월 보기·[폴더] 어디서 찾아도 맞는 칸이 보이거나 '맞는 사진이 없어요'가 보이고 기다림은 사라진다.
// 찾는 중에는 저절로 다음 쪽을 받지 않는다. 내용 찾기 서버가 느림·실패·403이어도, 비슷한 말 응답 뒤에도 같다.
// S73-129 PHOTO-찾는말 ③(결정 장부 Q7): [사진]은 사진 전체에서 서버가 찾으므로 [더 찾기]·'받은 N장'이 없다(밑 줄 '찾은 사진 N장').
// [폴더] 안 격자는 서버 찾기에 폴더 범위가 없어 아직 [더 찾기] 그대로(photos-words.spec.mjs가 서버 찾기를 본다).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const CDN = 'https://od-thumb.example.test';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const PAGE = 40;
// 끝없는 쪽: cursor {t, id:'cN'} = N쪽(한 쪽 받는 데 150ms). 첫 쪽 셋째 칸만 이름이 'dog_walk.jpg'.
function pageOf(n, prefix = '') {
  const t0 = Date.parse('2026-10-30T12:00:00Z');
  return Array.from({ length: PAGE }, (_, k) => {
    const i = n * PAGE + k, at = new Date(t0 - i * 3600e3).toISOString();
    return { id: `${prefix}P${i}`, name: i === 2 ? 'dog_walk.jpg' : `IMG_${i}.jpg`, day: at.slice(0, 10), taken_at: at, uploaded_at: at, size_bytes: 100 + i, approx: false, kind: 'photo', screenshot: false, duration_ms: null };
  });
}
async function fixture(page, { content = 'ok', features = ['calls'], prefs = {} } = {}) {
  const state = { errors: [], lib: [], folderLib: [], content: [], expand: [] };
  page.on('pageerror', e => state.errors.push(e.message));
  await page.addInitScript(() => { window.KPTUOdWarm = { run: () => null }; });
  const server = await installViewPrefsServer(page, { photo_sources_phone: { onedrive: true, gdrive: false, phone: false }, photo_sources_pc: { onedrive: true, gdrive: false, phone: false }, ...prefs });
  await openHome(page, { beforeLoad: async () => {
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_diary_stars', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_photo_tags', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_my_features', r => r.fulfill({ json: features }));
    await page.route(u => u.origin === CDN, r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/onedrive-photos', async r => {
      const body = r.request().postDataJSON();
      if (body.action === 'status') return r.fulfill({ json: { configured: true, connected: true, folder: { name: '카메라' }, can_delete: true, whole: true } });
      if (body.action === 'sync') return r.fulfill({ json: { more: false, indexing: false, changed: 0 } });
      if (body.action === 'photo-urls') return r.fulfill({ json: { urls: Object.fromEntries(body.ids.map(id => [id, `${CDN}/${body.size}/${id}.png`])), failed: {} } });
      if (body.action === 'library') {
        const n = body.cursor?.id ? Number(String(body.cursor.id).slice(1)) : 0;
        (body.folder_id ? state.folderLib : state.lib).push(n);
        const items = pageOf(n, body.folder_id ? 'F' : '');
        await new Promise(ok => setTimeout(ok, 150));
        return r.fulfill({ json: { items, next_cursor: { t: items[items.length - 1].taken_at, id: `c${n + 1}` }, indexing: false } });
      }
      if (body.action === 'months') return r.fulfill({ json: { months: { '2026-10': 5000, '2026-09': 5000 }, total: 10000 } });
      if (body.action === 'folders-tree') return r.fulfill({ json: { top: { id: 'T', name: '카메라', count: 10000, total: 10000, enabled: true }, folders: [], indexing: false, whole: true } });
      if (body.action === 'calendar') return r.fulfill({ json: { days: {}, covers: {} } });
      return r.fulfill({ status: 400, json: { error: 'action_invalid' } });
    });
    // 내용 찾기(운영자 기능 photo_content일 때만 부름): ok(빈 결과)·slow(답 없음)·fail(500)·off(403).
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/gdrive-photos', async r => {
      const body = r.request().postDataJSON();
      if (body.action === 'content-find') {
        state.content.push(body.q);
        if (content === 'slow') return; // 답하지 않음
        if (content === 'fail') return r.fulfill({ status: 500, json: { ok: false, error: 'boom' } });
        if (content === 'off') return r.fulfill({ status: 403, json: { ok: false, error: 'feature_off' } });
        return r.fulfill({ json: { ok: true, index: true, ids: [], more: false } });
      }
      if (body.action === 'status') return r.fulfill({ status: 424, json: { ok: false, error: 'drive_not_connected' } });
      return r.fulfill({ status: 400, json: { ok: false, error: 'action_invalid' } });
    });
    // 비슷한 말(서버 AI find_expand): '강아지' → 반려견 · 개.
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/ai-assist', async r => {
      const body = r.request().postDataJSON();
      if (body?.kind === 'find_expand') { state.expand.push(body.text); return r.fulfill({ json: { ok: true, words: ['반려견', '개'] } }); }
      return r.fulfill({ json: { ok: true, kind: body?.kind, skipped: true } });
    });
  } });
  return { state, server };
}
async function openPhotos(page) {
  if (await page.locator('.mobile-tabs [data-view="photos"]').isVisible()) await page.locator('.mobile-tabs [data-view="photos"]').click();
  else { await page.locator('#mobileMenuTab').click(); await page.locator('#mobileMenu nav').getByRole('button', { name: '사진', exact: true }).click(); }
  await expect(page.locator('#photosView')).toBeVisible();
}
const cells = page => page.locator('#photosRoot [data-photos-list] [data-photos-open]');
const waits = page => page.locator('#photosRoot [data-wait]');
// 찾기가 끝났다 = 기다림 없음 + 받기가 더 늘지 않음.
async function settled(page, calls) {
  await expect(waits(page)).toHaveCount(0);
  const n = calls().length;
  await page.waitForTimeout(800);
  expect(calls().length).toBe(n);
  await expect(waits(page)).toHaveCount(0);
}

test.describe('폰 412', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

  test('[사진]: 맞는 칸 없음 → 기다림이 끝나고 빈 글 · 저절로 다음 쪽을 받지 않음 · [더 찾기] 없음(Q7)', async ({ page }) => {
    const { state } = await fixture(page);
    await openPhotos(page);
    await expect(cells(page).first()).toBeVisible();
    const box = await screenFind(page);
    await box.fill('강아지');
    const foot = page.locator('#photosRoot [data-photos-foot]');
    await expect(foot).toContainText('맞는 사진이 없어요');
    await settled(page, () => state.lib);
    await expect(cells(page)).toHaveCount(0);
    // 비슷한 말 응답(again) 뒤에도 끝난 채.
    await expect.poll(() => state.expand).toEqual(['강아지']);
    await expect(page.locator('#sfAlso')).toHaveText('비슷한 말로도 찾았어요: 반려견 · 개');
    await expect(foot).toContainText('맞는 사진이 없어요');
    await settled(page, () => state.lib);
    // Q7: 사진 전체에서 찾았으므로 [더 찾기]·'받은 N장'이 없다.
    await expect(foot.getByRole('button', { name: '더 찾기' })).toHaveCount(0);
    await expect(foot).not.toContainText('받은');
    // 지우면 전부 다시, 밑으로 넘기면 이어 받기(찾기 아닐 때는 그대로).
    await box.fill('');
    await expect(cells(page).first()).toBeVisible();
    expect(state.errors).toEqual([]);
  });

  test('[사진]: 맞는 칸이 있으면 그 칸 · 기다림 없음', async ({ page }) => {
    const { state } = await fixture(page);
    await openPhotos(page);
    await expect(cells(page).first()).toBeVisible();
    const box = await screenFind(page);
    await box.fill('dog');
    await expect(cells(page)).toHaveCount(1);
    await expect(cells(page).first()).toHaveAttribute('data-photos-id', 'P2');
    await settled(page, () => state.lib);
    await expect(page.locator('#photosRoot [data-photos-foot]')).toHaveText('찾은 사진 1장');
    await expect(page.locator('#photosRoot [data-photos-foot]').getByRole('button', { name: '더 찾기' })).toHaveCount(0);
    expect(state.errors).toEqual([]);
  });

  test('[달력]에서 찾기 → [사진] 일 보기로 바뀌고 끝남', async ({ page }) => {
    const { state } = await fixture(page);
    await openPhotos(page);
    await expect(cells(page).first()).toBeVisible();
    await page.locator('[data-sf-tools="photos"] [data-photos-view]').selectOption('calendar');
    const box = await screenFind(page);
    await box.fill('강아지');
    await expect(page.locator('#photosRoot [data-photos-foot]')).toContainText('맞는 사진이 없어요');
    await settled(page, () => state.lib);
    expect(state.errors).toEqual([]);
  });

  test('월 보기에서 찾기 → 일 보기로 바뀌고 끝남', async ({ page }) => {
    const { state } = await fixture(page, { prefs: { photo_zoom: { phone: 'month', app: 'month', pc: 'month' } } });
    await openPhotos(page);
    await expect(page.locator('#photosRoot [data-photos-list]')).toHaveCount(0);
    const box = await screenFind(page);
    await box.fill('강아지');
    await expect(page.locator('#photosRoot [data-photos-foot]')).toContainText('맞는 사진이 없어요');
    await settled(page, () => state.lib);
    expect(state.errors).toEqual([]);
  });

  test('[폴더] 폴더 안에서 찾기 → 끝남(빈 글) · 저절로 다음 쪽을 받지 않음', async ({ page }) => {
    const { state } = await fixture(page);
    await openPhotos(page);
    await page.locator('[data-sf-tools="photos"] [data-photos-view]').selectOption('folders');
    // 폰: 맨 위 폴더 줄 아래 미리 보기 → '…장 더 보기'로 그 폴더 사진 격자.
    await page.locator('#photosRoot').getByRole('button', { name: /장 더 보기$/ }).click();
    await expect(page.locator('#photosRoot [data-photos-fx-grid] [data-photos-open]').first()).toBeVisible();
    const box = await screenFind(page);
    await box.fill('강아지');
    const foot = page.locator('#photosRoot [data-photos-fx-foot]');
    await expect(foot).toContainText('맞는 사진이 없어요');
    await settled(page, () => state.folderLib);
    await expect(page.locator('#photosRoot [data-photos-fx-grid] [data-photos-open]')).toHaveCount(0);
    const before = state.folderLib.length;
    await foot.getByRole('button', { name: '더 찾기' }).click();
    await expect.poll(() => state.folderLib.length).toBe(before + 1);
    await expect(foot).toContainText('맞는 사진이 없어요');
    await settled(page, () => state.folderLib);
    expect(state.errors).toEqual([]);
  });

  for (const content of ['slow', 'fail', 'off']) {
    test(`내용 찾기 서버 ${content}: 찾기는 그대로 끝남`, async ({ page }) => {
      const { state } = await fixture(page, { content, features: ['calls', 'photo_content'] });
      await openPhotos(page);
      await expect(cells(page).first()).toBeVisible();
      const box = await screenFind(page);
      await box.fill('강아지');
      await expect.poll(() => state.content).toEqual(['강아지']);
      await expect(page.locator('#photosRoot [data-photos-foot]')).toContainText('맞는 사진이 없어요');
      await settled(page, () => state.lib);
      expect(state.errors).toEqual([]);
    });
  }
});
