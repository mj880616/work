import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// NAV-파일안브리핑(2026-11-29) → SUMMARY-자료요약노트 ③(2026-12-03) → V93-FT1(2026-12-09 사용자 결정 "자료요약 탭은 파일 메뉴 안에서 삭제", 요청 3879):
// 메뉴 [파일] 아래 하위 줄 [자료 요약]도 없다 — PC 왼쪽 메뉴 하위 줄·폰 탭 줄은 [업무 자료]([파일|업무 자료]) 하나. 메뉴 칸에도 없다.
// - 옛 주소 ?view=brief는 [파일] 화면을 연다(새로 고침도). 운영자 기능 키가 없는 계정도 같다.
// - 노트의 '자료 요약' 폴더는 노트 화면 폴더 목록에 그대로 있다(자료·요약 노트·서버 자료는 지우지 않음 — 이 시험 밖, summary-*.spec.mjs).
// 가짜 서버·합성 자료만 쓴다(openHome).

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const F = 'c2000000-0000-4000-8000-000000000001';
const SHEET = '#mobileMenu .mobile-menu-panel nav[aria-label="더 보기"]';
const PANEL = { files: '#filesView', library: '#libraryView' };
const TABS = ['파일', '업무 자료'];
const view = page => page.evaluate(() => window.KPTURouter?.current);
const texts = async loc => (await loc.allTextContents()).map(t => t.trim());
const pcHead = page => page.locator('#appView > .app-nav .nav-btn[data-menu-id="files"]');
const pcSubs = page => page.locator('#appView > .app-nav [data-nav-sub="files"] .nav-sub-btn');
const strip = (page, v) => page.locator(`${PANEL[v]} [data-menu-sub-tabs]`);
const tabNames = loc => loc.locator('button').evaluateAll(xs => xs.map(x => x.getAttribute('aria-label') || x.textContent.trim()));

async function menuNames(page, width) {
  if (width > 760) return texts(page.locator('#appView > .app-nav .nav-btn'));
  const bar = await texts(page.locator('#appView .mobile-tabs > button'));
  await page.locator('#mobileMenuTab').click();
  const sheet = await texts(page.locator(`${SHEET} button`));
  await page.keyboard.press('Escape');
  await expect(page.locator('#mobileMenu')).toBeHidden();
  return [...bar, ...sheet];
}

for (const width of [412, 1280]) test(`${width}: 메뉴·[파일] 하위 줄 어디에도 [자료 요약] 없음 — [파일] 아래는 [업무 자료]만, 뒤로가기 = 이전 화면`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null });
  const names = await menuNames(page, width);
  expect(names, '메뉴 칸에 자료 요약 없음').not.toContain('자료 요약');
  expect(names.filter(t => t === '파일')).toHaveLength(1);
  if (width > 760) await pcHead(page).click();
  else await page.locator('#appView .mobile-tabs > button[data-menu-id="files"]').click();
  await expect.poll(() => view(page)).toBe('files');
  if (width > 760) {
    await expect(pcSubs(page)).toHaveText(['업무 자료']);
    await pcSubs(page).click();
  } else {
    await expect.poll(() => tabNames(strip(page, 'files'))).toEqual(TABS);
    await strip(page, 'files').locator('[data-view="library"]').click();
  }
  await expect.poll(() => view(page)).toBe('library');
  await expect(page.locator('#appView [data-view="brief"], #appView a[href*="view=brief"]')).toHaveCount(0);
  await page.goBack();
  await expect.poll(() => view(page)).toBe('files');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

for (const width of [412, 1280]) test(`${width}: 옛 주소 ?view=brief는 [파일] 화면으로 열린다(주소도 files로), 운영자 기능 없는 계정도 같다`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null, features: [], query: '?view=brief' });
  await expect.poll(() => view(page), { timeout: 15000 }).toBe('files');
  await expect(page.locator('#filesView')).toBeVisible();
  await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get('view'))).toBe('files');
  await expect(page.locator('#briefView')).toHaveCount(0);
  // 앱 안에서 옛 이름으로 불러도 같다.
  await page.evaluate(() => window.KPTURouter.go('home'));
  await expect.poll(() => view(page)).toBe('home');
  await page.evaluate(() => window.KPTURouter.go('brief'));
  await expect.poll(() => view(page)).toBe('files');
  expect(errors).toEqual([]);
});
