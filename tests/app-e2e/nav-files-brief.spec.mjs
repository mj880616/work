import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// NAV-파일안브리핑(2026-11-29) → SUMMARY-자료요약노트 ③(2026-12-03) → V93-FT1(2026-12-09 사용자 결정 "자료요약 탭은 파일 메뉴 안에서 삭제", 요청 3879):
// 메뉴 [파일] 아래 하위 줄 [자료 요약]도 없다. 메뉴 칸에도 없다.
// V93-FT1 보강(2026-12-09 13:58 사용자 결정 "'파일'은 '드라이브'로 바꿔서 넣어 / 파일 / * 드라이브 / * 업무자료"): [파일] 아래 하위 줄은 [드라이브|업무 자료] 둘 —
//   PC 왼쪽 메뉴 하위 줄·폰 하단바 위 탭 줄이 같은 이름·순서. [드라이브]는 드라이브 파일 화면(files), 큰 메뉴 이름 '파일'은 그대로.
// - 옛 주소 ?view=brief는 [파일] 화면을 연다(새로 고침도). 운영자 기능 키가 없는 계정도 같다.
// - 노트의 '자료 요약' 폴더는 노트 화면 폴더 목록에 그대로 있다(자료·요약 노트·서버 자료는 지우지 않음 — 이 시험 밖, summary-*.spec.mjs).
// 가짜 서버·합성 자료만 쓴다(openHome).

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const F = 'c2000000-0000-4000-8000-000000000001';
const SHEET = '#mobileMenu .mobile-menu-panel nav[aria-label="더 보기"]';
const PANEL = { files: '#filesView', library: '#libraryView' };
const TABS = ['업무 자료', '드라이브', '사진']; // MENU125: [사진]도 [파일] 아래 줄. // FILETAB(요청): [업무 자료]가 첫 탭 — [파일]을 누르면 업무 자료가 먼저 열린다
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

for (const width of [412, 1280]) test(`${width}: 메뉴·[파일] 하위 줄 어디에도 [자료 요약] 없음 — [파일] 아래는 [업무 자료|드라이브|사진], 누르면 그 화면·선택 표시, 뒤로가기 = 이전 화면`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null });
  const names = await menuNames(page, width);
  expect(names, '메뉴 칸에 자료 요약 없음').not.toContain('자료 요약');
  expect(names.filter(t => t === '파일')).toHaveLength(1);
  if (width > 760) await pcHead(page).click();
  else await page.locator('#appView .mobile-tabs > button[data-menu-id="files"]').click();
  await expect.poll(() => view(page), '[파일]을 누르면 첫 탭 [업무 자료]').toBe('library');
  if (width > 760) {
    await expect(pcSubs(page)).toHaveText(TABS);
    const [lib, drive] = [pcSubs(page).nth(0), pcSubs(page).nth(1)];
    await expect(lib, '[파일]을 누르면 [업무 자료] 줄이 지금 화면').toHaveAttribute('aria-current', /.+/);
    await expect(drive).not.toHaveAttribute('aria-current', /.+/);
    await drive.click();
    await expect.poll(() => view(page)).toBe('files');
    await expect(page.locator('#filesView')).toBeVisible();
    await expect(drive).toHaveAttribute('aria-current', 'page');
    await expect(lib).not.toHaveAttribute('aria-current', /.+/);
    await expect(pcHead(page), '큰 메뉴 이름은 그대로').toHaveText('파일');
    await lib.click();
    await expect.poll(() => view(page)).toBe('library');
    await expect(lib).toHaveAttribute('aria-current', /.+/);
    await expect(drive).not.toHaveAttribute('aria-current', /.+/);
    await drive.click();
  } else {
    await expect.poll(() => tabNames(strip(page, 'library'))).toEqual(TABS);
    await strip(page, 'library').locator('[data-view="files"]').click();
  }
  await expect.poll(() => view(page)).toBe('files');
  await expect(page.locator('#appView [data-view="brief"], #appView a[href*="view=brief"]')).toHaveCount(0);
  await page.goBack();
  await expect.poll(() => view(page)).toBe('library');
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
