import { test, expect } from '@playwright/test';
import { openRowMenuOn } from './helpers/finger.mjs'; // PCM5: 넓은 화면·마우스 기기는 폴더 줄 ⋯ 없이 우클릭·꾹 눌러 고른 뒤 [메뉴]
import { openHome } from './helpers/home-entry.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { clickView } from './helpers/shell-navigation.mjs';
// PHOTO-폰폴더나무(2026-11-29 사용자 "트리 모양 ㄱ"): 사진 [폴더] '폰' 상자의 폴더 줄을 경로(relative_path)로 나무 모양으로.
// 원드라이브 나무와 같은 줄(ftFolderRowHtml depth)·같은 규칙(누르면 그 자리 펼치기·접기, 하위 폴더 + 처음 몇 장). 사진이 직접 없는 중간 폴더는 묶음 줄(장수 비움, 펼친 채 시작).
// 네트워크 없음(지어낸 서버·지어낸 앱 다리), 사진은 1×1 그림.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/0.4.13';
const KEY = 'PhoneKeyForTest_0123456789';
const AB = 'A/B/', ABC = 'A/B/C/', D = 'D/';
const PHONE = [
  { id: '1', name: 'IMG_1.jpg', day: '2026-10-31', taken_at: '2026-10-31T03:00:00.000Z', size_bytes: 10, folder: AB },
  { id: '2', name: 'IMG_2.jpg', day: '2026-10-30', taken_at: '2026-10-30T03:00:00.000Z', size_bytes: 20, folder: ABC },
  { id: '3', name: 'IMG_3.jpg', day: '2026-10-29', taken_at: '2026-10-29T03:00:00.000Z', size_bytes: 30, folder: D },
].map(m => ({ ...m, approx: false, kind: 'photo', width: 10, height: 10, duration_ms: null, screenshot: false, uploaded_at: m.taken_at }));

async function fixture(page, initial, options = {}) {
  const state = { errors: [], hides: [] };
  page.on('pageerror', e => state.errors.push(e.message));
  await page.addInitScript(() => { window.KPTUOdWarm = { run: () => null }; });
  await page.addInitScript(key => {
    const listeners = [];
    const prev = window.KPTUAppShell;
    window.KPTUAppShell = {
      postMessage(m) {
        if (m === 'photos:hello' || m === 'photos:ask') setTimeout(() => listeners.forEach(fn => fn({ data: `photos:state:{"access":"full","key":"${key}","trash":true,"hide":true,"ops":true}` })), 0);
        prev?.postMessage?.(m);
      },
      addEventListener(type, fn) { if (type === 'message') listeners.push(fn); prev?.addEventListener?.(type, fn); },
    };
  }, KEY);
  const prefs = await installViewPrefsServer(page, initial, {});
  await openHome(page, { beforeLoad: async () => {
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_diary_stars', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_photo_tags', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/onedrive-photos', r => {
      const body = r.request().postDataJSON();
      if (body.action === 'status') return r.fulfill({ json: { configured: true, connected: false } });
      return r.fulfill({ status: 400, json: { error: 'action_invalid' } });
    });
    // 앱이 WebView 안에서 답하는 폰 사진: hide(끈 폴더 JSON 배열)에 든 폴더 사진은 뺀다(앱 0.4.1+와 같음).
    await page.route('**/__phone/**', r => {
      const u = new URL(r.request().url());
      if (!u.pathname.includes(`/__phone/${KEY}/`)) return r.fulfill({ status: 404, body: '' });
      const hide = JSON.parse(u.searchParams.get('hide') || '[]');
      if (u.pathname.endsWith('/page')) {
        state.hides.push(hide);
        const folder = u.searchParams.get('folder');
        const list = PHONE.filter(m => (folder === null ? !hide.includes(m.folder) : m.folder === folder || m.folder === (options.alias || {})[folder]));
        return r.fulfill({ json: { items: list.map(({ folder: _f, ...m }) => m), next: null, total: list.length } });
      }
      if (u.pathname.endsWith('/folders')) return r.fulfill({ json: { folders: (options.folders || [
        { id: AB, name: 'B', count: 1, cover: PHONE[0] },
        { id: ABC, name: 'C', count: 1, cover: PHONE[1] },
        { id: D, name: 'D', count: 1, cover: PHONE[2] },
      ]) } });
      if (u.pathname.endsWith('/months')) return r.fulfill({ json: { months: { '2026-10': 3 } } });
      if (u.pathname.endsWith('/days')) return r.fulfill({ json: { days: {} } });
      if (u.pathname.includes('/thumb/')) return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
      return r.fulfill({ status: 404, body: '' });
    });
  } });
  return { state, prefs };
}
async function openPhotos(page) {
  await clickView(page, 'photos');
  await expect(page.locator('#photosView')).toBeVisible();
}
const BASE = { photo_sources_phone: { onedrive: false, phone: true } };
const rows = page => page.locator('#photosRoot [data-photos-box="phone"] [data-photos-pf]');
const rowOf = (page, path) => page.locator(`#photosRoot [data-photos-pf="${path}"]`);
// 줄마다 [경로, 깊이(--ft-depth), 장수 글자, 묶음 줄인가].
const shape = page => rows(page).evaluateAll(els => els.map(e => [e.dataset.photosPf, e.style.getPropertyValue('--ft-depth').trim(), e.querySelector('.ft-num')?.textContent || '', e.hasAttribute('data-photos-pf-group')]));
async function openFolders(page) {
  await openPhotos(page);
  // 화면 열 때 줄 수가 바뀌지 않는지: [폴더]를 고른 순간부터 폰 상자 줄 수를 모두 적는다(처음 평평하게 그렸다가 나무로 바꾸면 수가 달라진다).
  await page.evaluate(() => {
    window.__pfCounts = [];
    const note = () => { const n = document.querySelectorAll('#photosRoot [data-photos-box="phone"] [data-photos-pf]').length; if (n && window.__pfCounts.at(-1) !== n) window.__pfCounts.push(n); };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true });
  });
  await page.locator('[data-sf-tools="photos"] [data-photos-view]').selectOption('folders');
}

for (const vp of [{ name: '폰 390', width: 390, height: 844 }, { name: '폴드 880', width: 880, height: 1000 }]) {
  test.describe(`PHOTO-폰폴더나무 ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, userAgent: ANDROID, hasTouch: true, isMobile: true });

    test('경로로 나무: 묶음 줄 A(장수 = 하위 합계, 펼친 채) › B › C 들여쓰기, D는 맨 위 · 줄 수는 처음부터 그대로', async ({ page }) => {
      const { state } = await fixture(page, BASE);
      await openFolders(page);
      // PHOTO-폴더장수합계(요청 4223번): 장수 = 그 폴더 + 하위 합계 — 묶음 줄 A는 B·C 합 2, B는 B 1 + C 1 = 2.
      await expect.poll(() => shape(page)).toEqual([['A/', '0', '2', true], [AB, '1', '2', false], [D, '0', '1', false]]);
      expect(await page.evaluate(() => window.__pfCounts)).toEqual([3]);
      // B 누르기 = 그 자리 펼치기: 하위 C(깊이 2) + B 처음 몇 장.
      await rowOf(page, AB).locator('[data-photos-ftog]').click();
      await expect.poll(() => shape(page)).toEqual([['A/', '0', '2', true], [AB, '1', '2', false], [ABC, '2', '1', false], [D, '0', '1', false]]);
      await expect(page.locator(`#photosRoot [data-photos-strip="p:${AB}"] .photos-fx-thumb`)).toHaveCount(1);
      await expect(rowOf(page, AB).locator('[data-photos-ftog]')).toHaveAttribute('aria-expanded', 'true');
      // 묶음 줄 A 누르기 = 접기(안 줄이 모두 빠짐), 다시 누르면 펼친 자리 그대로.
      await rowOf(page, 'A/').locator('[data-photos-ftog]').click();
      await expect.poll(() => shape(page)).toEqual([['A/', '0', '2', true], [D, '0', '1', false]]);
      await rowOf(page, 'A/').locator('[data-photos-ftog]').click();
      await expect.poll(() => shape(page).then(s => s.map(r => r[0]))).toEqual(['A/', AB, ABC, D]);
      // 묶음 줄 ⋯: 들어갈 사진이 없어 [이 폴더로 들어가기]가 없다. 사진이 든 폴더 ⋯는 첫 줄이 들어가기.
      await openRowMenuOn(rowOf(page, 'A/'), '[data-photos-pf-more]'); // PCM5: 넓은 화면은 ⋯ 없이 꾹 눌러 고른 뒤 [메뉴]
      await expect(page.locator('#photosPhoneFolderMenu')).toBeVisible();
      await expect(page.locator('#photosPhoneFolderMenu [data-pfm-enter]')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.locator('#photosPhoneFolderMenu')).toBeHidden();
      // 묶음 줄 아래 사진 줄은 읽지 않는다(사진이 직접 없음).
      expect(state.errors).toEqual([]);
    });

    test('옛 앱(경로 없는 폴더 id)은 지금처럼 한 층', async ({ page }) => {
      const folders = [{ id: 'Camera', name: 'Camera', count: 1, cover: PHONE[0] }, { id: 'Shots', name: '스크린샷', count: 1, cover: PHONE[1] }];
      const { state } = await fixture(page, BASE, { folders });
      await openFolders(page);
      await expect.poll(() => shape(page)).toEqual([['Camera', '0', '1', false], ['Shots', '0', '1', false]]);
      expect(state.errors).toEqual([]);
    });
  });
}

// PHOTO-폰폴더나무 검증(1129) 남은 문제: 폴드 카드 보기에서 펼친 카드의 안(하위 폴더·처음 몇 장)이 어느 카드 소속인지 안 보였다.
// 공용 카드 보기(원드라이브·폰 같은 fxCardJoin): 펼친 카드의 안 = 카드 줄 바로 아래 한 판(첫 줄·끝 줄 표시), 위 꼭지가 그 카드 칸을 가리킨다.
// 사진이 직접 없는 묶음 카드 표지 = 그 아래 첫 사진 있는 폴더의 처음 사진(회색 칸 아님).
test.describe('PHOTO-폰폴더나무 폴드 880 카드 보기', () => {
  test.use({ viewport: { width: 880, height: 1000 }, userAgent: ANDROID, hasTouch: true, isMobile: true });

  test('펼친 카드의 안은 그 카드 바로 아래 한 판 · 꼭지가 그 카드 칸 · 묶음 카드 표지는 하위 첫 사진', async ({ page }) => {
    const { state } = await fixture(page, BASE);
    await openFolders(page);
    const cardA = rowOf(page, 'A/'), cardD = rowOf(page, D);
    await expect(cardA).toHaveClass(/photos-fx-card/);
    await expect(cardD).toHaveClass(/photos-fx-card/);
    // 묶음 카드 A 표지: 하위 첫 사진 있는 폴더(A/B/) 처음 사진.
    await expect(cardA.locator('[data-photos-cover]')).toHaveAttribute('data-photos-cover', `p:${AB}`);
    await expect(cardA.locator('[data-photos-cover] > *')).toHaveCount(1);
    // A(펼친 채 시작)의 안 B 줄 = 판의 첫·끝 줄, 칸 0. D 카드는 판이 아니다.
    const kidB = rowOf(page, AB);
    await expect(kidB).toHaveClass(/photos-fx-kid/);
    await expect(kidB).toHaveClass(/fx-col-0/);
    await expect(kidB).toHaveClass(/fx-kid-first/);
    await expect(kidB).toHaveClass(/fx-kid-last/);
    await expect(cardD).not.toHaveClass(/photos-fx-kid/);
    const box = l => l.boundingBox();
    let a = await box(cardA), d = await box(cardD), k = await box(kidB);
    expect(Math.abs(a.y - d.y)).toBeLessThan(1); // A·D 카드는 한 줄 그대로
    expect(k.y).toBeGreaterThan(a.y + a.height - 1); // 판은 카드 줄 바로 아래
    expect(k.y).toBeLessThan(a.y + a.height + 12);
    // 꼭지 = 판 위 가운데가 A 카드 칸 가운데.
    const notch = await kidB.evaluate(el => { const s = getComputedStyle(el, '::before'); return parseFloat(s.left) + parseFloat(s.width) / 2; });
    expect(Math.abs(k.x + notch - (a.x + a.width / 2))).toBeLessThan(3);
    // B 펼치기 → C 줄·B 처음 몇 장도 같은 판(첫 줄 하나, 끝 줄 하나, 줄 사이 틈 없음).
    await kidB.locator('[data-photos-ftog]').click();
    await expect(rowOf(page, ABC)).toHaveClass(/photos-fx-kid/);
    const kids = page.locator('#photosRoot [data-photos-box="phone"] .photos-fx-kid');
    await expect.poll(() => kids.count()).toBeGreaterThan(2);
    await expect(page.locator('#photosRoot [data-photos-box="phone"] .photos-fx-kid.fx-kid-first')).toHaveCount(1);
    await expect(page.locator('#photosRoot [data-photos-box="phone"] .photos-fx-kid.fx-kid-last')).toHaveCount(1);
    const gaps = await kids.evaluateAll(els => els.slice(1).map((e, i) => Math.round(e.getBoundingClientRect().top - els[i].getBoundingClientRect().bottom)));
    for (const g of gaps) expect(Math.abs(g)).toBeLessThanOrEqual(1);
    // D 카드 펼치기 → D의 안은 따로 판(칸 1), A 판과 섞이지 않는다.
    await cardD.locator('[data-photos-ftog]').click();
    const dKid = page.locator(`#photosRoot [data-photos-strip="p:${D}"]`);
    await expect(dKid).toHaveClass(/fx-col-1/);
    await expect(dKid).toHaveClass(/fx-kid-first/);
    await expect(page.locator('#photosRoot [data-photos-box="phone"] .photos-fx-kid.fx-kid-first')).toHaveCount(2);
    // D 판 꼭지도 보인다(첫 줄이 처음 몇 장 줄이어도 잘리지 않음) 
    const dk = await box(dKid);
    const dNotch = await dKid.evaluate(el => { const s = getComputedStyle(el, '::before'); return parseFloat(s.left) + parseFloat(s.width) / 2; });
    d = await box(cardD);
    expect(Math.abs(dk.x + dNotch - (d.x + d.width / 2))).toBeLessThan(3);
    expect(await dKid.evaluate(el => getComputedStyle(el).overflowY)).toBe('visible'); // 꼭지가 판 위로 나와도 잘리지 않음
    a = await box(cardA); d = await box(cardD);
    expect(Math.abs(a.y - d.y)).toBeLessThan(1);
    expect(state.errors).toEqual([]);
  });
});

// S73-142 PHOTO-켠폴더없음: 폰 폴더 스위치를 모두 끄면 [사진]은 '사진이 없어요.' 대신 '폰에 켠 폴더가 없어요 · [폴더 켜기]'(원드라이브·구글 드라이브와 같은 규칙).
test.describe('PHOTO-켠폴더없음 폰 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: ANDROID, hasTouch: true, isMobile: true });
  test('폰 폴더 모두 꺼짐: 켠 폴더 안내 → [폴더 켜기] = [폴더] 보기 · 하나라도 켜져 있으면 사진', async ({ page }) => {
    const { state } = await fixture(page, { ...BASE, phone_folders_off: [AB, ABC, D] });
    await openPhotos(page);
    const note = page.locator('#photosRoot [data-photos-foot] [data-photos-nofolder="phone"]');
    await expect(note).toHaveText('폰에 켠 폴더가 없어요. 폴더 켜기');
    await expect(page.locator('#photosRoot [data-photos-foot]')).not.toContainText('사진이 없어요');
    await note.getByRole('button', { name: '폴더 켜기', exact: true }).click();
    await expect(page.locator('[data-sf-tools="photos"] [data-photos-view]')).toHaveValue('folders');
    expect(state.errors).toEqual([]);
  });
  test('폰 폴더 하나 켜짐: 그 폴더 사진, 켠 폴더 안내 없음', async ({ page }) => {
    const { state } = await fixture(page, { ...BASE, phone_folders_off: [ABC, D] });
    await openPhotos(page);
    await expect(page.locator('#photosRoot [data-photos-list] [data-photos-open]')).toHaveCount(1);
    await expect(page.locator('#photosRoot [data-photos-nofolder]')).toHaveCount(0);
    expect(state.errors).toEqual([]);
  });
});
