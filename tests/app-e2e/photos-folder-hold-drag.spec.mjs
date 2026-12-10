import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { clickView } from './helpers/shell-navigation.mjs';
// PHOTO-폰폴더나무·꾹끌기 C(2026-11-29 사용자 "사진 폴더 꾹 눌러서 드래그해서 다른 폴더로 이동 안됨"):
// 사진 [폴더] 폴더 줄 꾹 누르기 = 그 폴더 고르기(P4, 메뉴는 ⋮로만) · 꾹 눌러 끌어 다른 폴더 줄에 놓기 = 그 안으로 옮기기(D5, 같은 출처만).
// 옮기기 길은 지금 ⋮ '옮기기…'와 같다: 원드라이브 = 서버 folder-move, 폰 = 앱 다리 photos:op movefolder. 네트워크 없음(지어낸 서버·앱 다리).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/0.4.13';
const KEY = 'PhoneKeyForTest_0123456789';
const media = (id, day, folder) => ({ id, name: `IMG_${id}.jpg`, day, taken_at: `${day}T03:00:00.000Z`, size_bytes: 10, approx: false, kind: 'photo', width: 10, height: 10, duration_ms: null, screenshot: false, uploaded_at: `${day}T03:00:00.000Z`, folder });
const PHONE = [media('1', '2026-10-31', 'DCIM/Camera/'), media('2', '2026-10-30', 'Pictures/Shots/'), media('3', '2026-10-29', 'Pictures/Trip/')];

async function fixture(page, { many = 0 } = {}) {
  const state = { errors: [], edge: [], ops: [] };
  // 원드라이브: 맨 위 T 아래 S1·S2(+ 가장자리 굴림 시험용 줄 여러 개).
  state.folders = [{ id: 'S1', name: '가족', parent_id: 'T', enabled: true, count: 1, total: 1 }, { id: 'S2', name: '여행', parent_id: 'T', enabled: true, count: 1, total: 1 },
    ...Array.from({ length: many }, (_, i) => ({ id: `M${i}`, name: `폴더${String(i).padStart(2, '0')}`, parent_id: 'T', enabled: true, count: 1, total: 1 }))];
  page.on('pageerror', e => state.errors.push(e.message));
  await page.addInitScript(() => { window.KPTUOdWarm = { run: () => null }; });
  await page.addInitScript(key => {
    const listeners = [];
    window.__ops = [];
    window.__pull = [];
    window.__opAnswer = { ok: true, count: 1, error: '' };
    const prev = window.KPTUAppShell;
    const say = d => setTimeout(() => listeners.forEach(fn => fn({ data: d })), 0);
    window.KPTUAppShell = {
      postMessage(m) {
        m = String(m);
        if (m.startsWith('pull:')) window.__pull.push(m);
        if (m === 'photos:hello' || m === 'photos:ask') say(`photos:state:{"access":"full","key":"${key}","trash":true,"hide":true,"ops":true,"manage":true}`);
        if (m.startsWith('photos:op:')) { const op = JSON.parse(m.slice(10)); window.__ops.push(op); const leaf = op.from?.slice(0, -1).split('/').pop(); say('photos:done:' + JSON.stringify({ ...window.__opAnswer, path: op.into ? op.into + leaf + '/' : null })); }
        prev?.postMessage?.(m);
      },
      addEventListener(type, fn) { if (type === 'message') listeners.push(fn); prev?.addEventListener?.(type, fn); },
    };
  }, KEY);
  await installViewPrefsServer(page, { photo_sources_phone: { onedrive: true, gdrive: false, phone: true } });
  await openHome(page, { beforeLoad: async () => {
    for (const t of ['app_diary_stars', 'app_photo_tags', 'app_photo_tag_items', 'app_folder_prefs']) await page.route(u => u.origin === SB && u.pathname === '/rest/v1/' + t, r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/onedrive-photos', async r => {
      const body = r.request().postDataJSON();
      state.edge.push(body);
      if (body.action === 'status') return r.fulfill({ json: { configured: true, connected: true, folder: { name: '카메라' }, can_delete: true } });
      if (body.action === 'sync') return r.fulfill({ json: { more: false, indexing: false, changed: 0 } });
      if (body.action === 'library') return r.fulfill({ json: { items: [], next_cursor: null, indexing: false } });
      if (body.action === 'months') return r.fulfill({ json: { months: {}, total: 0 } });
      if (body.action === 'folders-tree') return r.fulfill({ json: { top: { id: 'T', name: '카메라', count: 0, total: 2 }, folders: state.folders.map(f => ({ ...f })), indexing: false } });
      if (body.action === 'folder-move') { const f = state.folders.find(x => x.id === body.folder_id); if (f) f.parent_id = body.parent_id; return r.fulfill({ json: { ok: true } }); }
      if (body.action === 'trash-list') return r.fulfill({ json: { items: [], purged: 0, truncated: false } });
      return r.fulfill({ status: 400, json: { error: 'action_invalid' } });
    });
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/gdrive-photos', r => r.fulfill({ status: 424, json: { ok: false, error: 'drive_not_connected' } }));
    await page.route('**/__phone/**', r => {
      const u = new URL(r.request().url());
      if (!u.pathname.includes(`/__phone/${KEY}/`)) return r.fulfill({ status: 404, body: '' });
      const strip = ({ folder: _f, ...m }) => m;
      if (u.pathname.endsWith('/page')) { const folder = u.searchParams.get('folder'); const list = PHONE.filter(m => folder === null || m.folder === folder); return r.fulfill({ json: { items: list.map(strip), next: null, total: list.length } }); }
      if (u.pathname.endsWith('/folders')) return r.fulfill({ json: { folders: [
        { id: 'DCIM/Camera/', name: 'Camera', count: 1, cover: strip(PHONE[0]) }, { id: 'Pictures/Shots/', name: 'Shots', count: 1, cover: strip(PHONE[1]) }, { id: 'Pictures/Trip/', name: 'Trip', count: 1, cover: strip(PHONE[2]) },
      ] } });
      if (u.pathname.endsWith('/months')) return r.fulfill({ json: { months: { '2026-10': 3 } } });
      if (u.pathname.endsWith('/days')) return r.fulfill({ json: { days: {} } });
      if (u.pathname.includes('/thumb/')) return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
      return r.fulfill({ status: 404, body: '' });
    });
  } });
  await clickView(page, 'photos');
  await expect(page.locator('#photosView')).toBeVisible();
  await page.locator('[data-sf-tools="photos"] [data-photos-view]').selectOption('folders');
  await expect(page.locator('#photosRoot [data-photos-folder="S1"]')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#photosRoot [data-photos-pf="Pictures/Trip/"]')).toBeVisible();
  return state;
}
const row = (page, sel) => page.locator(`#photosRoot ${sel}`).first();
// 폴더 보기는 읽기가 끝날 때마다 같은 줄을 다시 그리므로(같은 모양), 줄 자리는 붙어 있는 줄에서 다시 잰다.
async function centre(loc) {
  let b = null;
  await expect.poll(async () => { b = await loc.locator('.ft-main').boundingBox({ timeout: 1000 }).catch(() => null); return !!b; }).toBe(true);
  return { x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2 };
}
// 손가락 하나 CDP 터치(꾹 누르기 → 끌기 → 놓기). path: 지날 점들, hold: 놓기 전 머무는 시간(가장자리 굴림).
async function touch(page, from, path = [], { holdMs = 650, stay = 0 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const pt = p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(from)] });
  await page.waitForTimeout(holdMs);
  let last = from;
  for (const p of path) {
    const steps = 6;
    for (let i = 1; i <= steps; i++) { const q = { x: last.x + (p.x - last.x) * i / steps, y: last.y + (p.y - last.y) * i / steps }; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(q)] }); await page.waitForTimeout(16); }
    last = p;
  }
  if (stay) await page.waitForTimeout(stay);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

for (const vp of [{ name: '폰 390', width: 390, height: 844 }, { name: '폴드 880', width: 880, height: 1000 }]) {
  test.describe(`사진 폴더 줄 꾹 누르기·끌기 ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, userAgent: ANDROID, hasTouch: true, isMobile: true });

    test('P4: 폴더 줄 꾹 누르기 → 메뉴 안 뜸 · 1개 선택됨, 다른 줄 누르면 2개, ⋮는 메뉴', async ({ page }) => {
      const state = await fixture(page);
      await touch(page, await centre(row(page, '[data-photos-folder="S1"]')));
      await expect(page.locator('#photosRoot [data-photos-fsel-count]')).toHaveText('1개 선택됨');
      await expect(page.locator('#photosFolderMenu')).toBeHidden();
      await expect(row(page, '[data-photos-folder="S1"]')).toHaveClass(/ft-picked/);
      // 고르기 막대 첫 단추 [들어가기](T9 공용 막대 규칙)
      await expect(page.locator('#photosRoot [data-photos-fact] button:visible').first()).toHaveText('들어가기');
      await row(page, '[data-photos-pf="Pictures/Trip/"]').locator('.ft-main').tap();
      await expect(page.locator('#photosRoot [data-photos-fsel-count]')).toHaveText('2개 선택됨');
      // 폰은 줄 ⋮ = 그 줄 메뉴. 넓은 화면(폴드)은 줄 ⋮가 없다(PCM5, C11) — 하나만 고른 뒤 막대 [메뉴] = 그 줄 메뉴.
      const dots = row(page, '[data-photos-pf="Pictures/Trip/"]').locator('.nx-more');
      if (vp.width <= 760) await dots.tap();
      else {
        await expect(dots).toHaveCount(0);
        await row(page, '[data-photos-folder="S1"]').locator('.ft-main').tap(); // 하나 풀기 → 1개
        await expect(page.locator('#photosRoot [data-photos-fsel-count]')).toHaveText('1개 선택됨');
        await page.locator('#photosRoot [data-photos-fact-more]').tap();
      }
      await expect(page.locator('#photosPhoneFolderMenu')).toBeVisible();
      expect(state.errors).toEqual([]);
    });

    test('D5: 원드라이브 폴더를 다른 원드라이브 폴더 줄에 꾹 눌러 끌어 놓기 → 서버 옮기기 1번 · 하위로 보임 · 되돌리기', async ({ page }) => {
      const state = await fixture(page);
      await touch(page, await centre(row(page, '[data-photos-folder="S2"]')), [await centre(row(page, '[data-photos-folder="S1"]'))]);
      await expect.poll(() => state.edge.filter(b => b.action === 'folder-move')).toEqual([expect.objectContaining({ folder_id: 'S2', parent_id: 'S1' })]);
      // P4a(S73-72): 꾹 누른 손가락은 당겨서 새로고침이 아니다 — 앱 껍데기에 간 마지막 말은 pull:off(맨 위에서 시작했을 때 pull:on 뒤).
      const pull = await page.evaluate(() => window.__pull);
      if (pull.includes('pull:on')) expect(pull.at(-1)).toBe('pull:off');
      // 놓은 곳(S1)을 펼쳐 S2가 그 아래(깊이 1)로 보인다.
      await expect(row(page, '[data-photos-folder="S2"]')).toHaveAttribute('style', /--ft-depth:\s*1/);
      await expect(page.getByRole('button', { name: '되돌리기' })).toBeVisible();
      await page.getByRole('button', { name: '되돌리기' }).click();
      await expect.poll(() => state.edge.filter(b => b.action === 'folder-move').length).toBe(2);
      expect(state.edge.filter(b => b.action === 'folder-move')[1]).toEqual(expect.objectContaining({ folder_id: 'S2', parent_id: 'T' }));
      expect(state.errors).toEqual([]);
    });

    test('D5: 폰 폴더를 다른 폰 폴더 줄에 놓기 → 앱 다리 movefolder 1번(가짜 답) · 되돌리기 알림', async ({ page }) => {
      const state = await fixture(page);
      await touch(page, await centre(row(page, '[data-photos-pf="Pictures/Trip/"]')), [await centre(row(page, '[data-photos-pf="Pictures/Shots/"]'))]);
      await expect.poll(() => page.evaluate(() => window.__ops)).toEqual([{ op: 'movefolder', from: 'Pictures/Trip/', into: 'Pictures/Shots/' }]);
      await expect(page.getByRole('button', { name: '되돌리기' })).toBeVisible();
      expect(state.edge.filter(b => b.action === 'folder-move')).toEqual([]);
      expect(state.errors).toEqual([]);
    });

    test('다른 출처 줄에 놓기 → 옮기기 요청 없음 · 안내 한 줄', async ({ page }) => {
      const state = await fixture(page);
      await touch(page, await centre(row(page, '[data-photos-folder="S2"]')), [await centre(row(page, '[data-photos-pf="Pictures/Trip/"]'))]);
      await expect(page.getByText('같은 곳(원드라이브·폰·구글 드라이브) 안에서만 옮길 수 있어요.')).toBeVisible();
      expect(state.edge.filter(b => b.action === 'folder-move')).toEqual([]);
      expect(await page.evaluate(() => window.__ops)).toEqual([]);
      expect(state.errors).toEqual([]);
    });
  });
}

test.describe('가장자리 굴림 폰 390', () => {
  test.use({ viewport: { width: 390, height: 700 }, userAgent: ANDROID, hasTouch: true, isMobile: true });
  test('D3: 폴더 줄을 끌어 화면 아래 끝에 대고 머물면 화면이 굴러간다', async ({ page }) => {
    const state = await fixture(page, { many: 30 });
    const y0 = await page.evaluate(() => window.scrollY);
    await touch(page, await centre(row(page, '[data-photos-folder="S1"]')), [{ x: 120, y: 640 }], { stay: 900 });
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(y0 + 40);
    expect(state.errors).toEqual([]);
  });
});
