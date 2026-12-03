import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// NAV-파일안브리핑(2026-11-29) → SUMMARY-자료요약노트 ③(2026-12-03): 메뉴 [파일] 아래 하위 줄 [자료 요약]은 그대로 있지만
// 옛 [브리핑 룸] 화면(#briefView)은 없다 — 누르면 노트 화면의 '자료 요약' 폴더가 열린다(라우터 brief → basket·노트 쪽, 폴더는 주소 ?folder=).
// - 메뉴(PC 왼쪽·폰 하단바·[메뉴] 창)에 [자료 요약] 칸이 따로 없다. [파일] 하위 줄(PC)·탭 줄(폰)은 [업무 자료]·[자료 요약].
// - 옛 주소 ?view=brief도 같은 곳으로 열린다(새로 고침도). 운영자 기능 키가 없어 기능 없는 계정도 같다.
// 가짜 서버·합성 자료만 쓴다(openHome).

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const F = 'c2000000-0000-4000-8000-000000000001';
const SHEET = '#mobileMenu .mobile-menu-panel nav[aria-label="더 보기"]';
const PANEL = { files: '#filesView', library: '#libraryView' };
const TABS = ['파일', '업무 자료', '자료 요약'];
const view = page => page.evaluate(() => window.KPTURouter?.current);
const texts = async loc => (await loc.allTextContents()).map(t => t.trim());
const pcHead = page => page.locator('#appView > .app-nav .nav-btn[data-menu-id="files"]');
const pcSubs = page => page.locator('#appView > .app-nav [data-nav-sub="files"] .nav-sub-btn');
const strip = (page, v) => page.locator(`${PANEL[v]} [data-menu-sub-tabs]`);
const tabNames = loc => loc.locator('button').evaluateAll(xs => xs.map(x => x.getAttribute('aria-label') || x.textContent.trim()));

async function stubNotes(page) {
  await page.route(SB + '/rest/v1/app_note_folders**', r => r.request().method() === 'GET' ? r.fulfill({ json: [{ id: F, parent_id: null, name: '자료 요약', sort_order: -1, created_at: '2026-12-03T00:00:00Z', color: null }] }) : r.fulfill({ status: 403, json: {} }));
  await page.route(SB + '/rest/v1/app_notes**', r => r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.fulfill({ status: 403, json: {} }));
}
async function expectSummaryFolder(page) {
  await expect.poll(() => view(page), { timeout: 15000 }).toBe('basket');
  await expect(page.locator('#basketView')).toBeVisible();
  await expect(page.locator('#basketView')).toHaveAttribute('data-kind', 'note');
  await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get('folder'))).toBe(F);
  await expect(page.locator('#briefView')).toHaveCount(0);
}
async function menuNames(page, width) {
  if (width > 760) return texts(page.locator('#appView > .app-nav .nav-btn'));
  const bar = await texts(page.locator('#appView .mobile-tabs > button'));
  await page.locator('#mobileMenuTab').click();
  const sheet = await texts(page.locator(`${SHEET} button`));
  await page.keyboard.press('Escape');
  await expect(page.locator('#mobileMenu')).toBeHidden();
  return [...bar, ...sheet];
}

for (const width of [412, 1280]) test(`${width}: 메뉴에 [자료 요약] 칸 없음, [파일] 아래 [자료 요약] → 노트의 자료 요약 폴더, 뒤로가기 = 이전 화면`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null });
  await stubNotes(page);
  const names = await menuNames(page, width);
  expect(names, '메뉴 칸에 자료 요약 없음').not.toContain('자료 요약');
  expect(names.filter(t => t === '파일')).toHaveLength(1);
  if (width > 760) await pcHead(page).click();
  else await page.locator('#appView .mobile-tabs > button[data-menu-id="files"]').click();
  await expect.poll(() => view(page)).toBe('files');
  if (width > 760) {
    await expect(pcSubs(page)).toHaveText(['업무 자료', '자료 요약']);
    await pcSubs(page).filter({ hasText: '자료 요약' }).click();
  } else {
    await expect.poll(() => tabNames(strip(page, 'files'))).toEqual(TABS);
    await strip(page, 'files').locator('[data-view="brief"]').click();
  }
  await expectSummaryFolder(page);
  // 폰은 폴더 화면이 겹 하나라 뒤로가기 한 번은 폴더 목록, 한 번 더가 이전 화면이다(노트 폴더와 같은 동작).
  await page.goBack();
  if (width <= 760 && (await view(page)) === 'basket') await page.goBack();
  await expect.poll(() => view(page)).toBe('files');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

for (const width of [412, 1280]) test(`${width}: 옛 주소 ?view=brief는 노트의 자료 요약 폴더로 열린다, 운영자 기능 없는 계정도 같다`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null, features: [], query: '?view=brief', beforeLoad: () => stubNotes(page) });
  await expectSummaryFolder(page);
  expect(errors).toEqual([]);
});
