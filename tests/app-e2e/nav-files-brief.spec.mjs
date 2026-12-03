import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// NAV-파일안브리핑(2026-11-29 20:24 사용자 결정 "브리핑룸도 걍 파일 안에 옮겨요"):
// - 메뉴(PC 왼쪽·폰 하단바·[메뉴] 창)에 [브리핑 룸] 칸이 따로 없다. [파일] 화면 탭 줄이 [파일][업무 자료][브리핑 룸].
// - [브리핑 룸] 탭 = 지금 브리핑 룸 화면 그대로(#briefView, 라우터 brief). 폰은 좌우로 밀어 옆 탭, 뒤로가기는 이전 탭.
// - 옛 주소 ?view=brief·저장된 메뉴 구성의 옛 브리핑 룸 칸은 파일 › [브리핑 룸]으로 이어진다. 브리핑 룸은 운영자 기능 키가 없어 기능 없는 계정도 탭 셋.
// 가짜 서버·합성 자료만 쓴다(openHome).

const SHEET = '#mobileMenu .mobile-menu-panel nav[aria-label="더 보기"]';
const PANEL = { files: '#filesView', library: '#libraryView', brief: '#briefView' };
const TABS = ['파일', '업무 자료', '자료 요약'];
const view = page => page.evaluate(() => window.KPTURouter?.current);
const texts = async loc => (await loc.allTextContents()).map(t => t.trim());
const pcHead = page => page.locator('#appView > .app-nav .nav-btn[data-menu-id="files"]');
const pcSubs = page => page.locator('#appView > .app-nav [data-nav-sub="files"] .nav-sub-btn');
const strip = (page, v) => page.locator(`${PANEL[v]} [data-menu-sub-tabs]`);
// FILES-머리한줄: [파일]·[업무 자료] 탭 줄은 좁으면 짧은 이름('업무'·'브리핑')을 보이고 읽기 이름은 긴 이름 — 이름은 읽기 이름으로 본다(글꼴 폭에 따라 다름).
const tabNames = loc => loc.locator('button').evaluateAll(xs => xs.map(x => x.getAttribute('aria-label') || x.textContent.trim()));

async function expectView(page, v) {
  await expect.poll(() => view(page), { timeout: 15000 }).toBe(v);
  await expect(page.locator(PANEL[v])).toBeVisible();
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
// 한 손가락 좌우 밀기(손 떼기까지). 탭 줄 바로 아래(화면 칸 안)에서 시작한다.
async function swipe(page, v, dx) {
  await page.evaluate(({ sel, dx }) => {
    const box = document.querySelector(`${sel} [data-menu-sub-tabs]`).getBoundingClientRect();
    const x = Math.round(innerWidth / 2), y = Math.round(box.bottom + 2), target = document.elementFromPoint(x, y) || document.querySelector(sel);
    const touch = cx => new Touch({ identifier: 7, target, clientX: cx, clientY: y });
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch(x)], changedTouches: [touch(x)] }));
    target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [touch(x + dx)] }));
  }, { sel: PANEL[v], dx });
}

for (const width of [412, 1280]) test(`${width}: 메뉴에 [자료 요약] 칸 없음, [파일] 탭 [파일][업무 자료][자료 요약] → 자료 요약 화면, 뒤로가기 = 이전 탭`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null });
  const names = await menuNames(page, width);
  expect(names, '메뉴 칸에 자료 요약 없음').not.toContain('자료 요약');
  expect(names.filter(t => t === '파일')).toHaveLength(1);
  if (width > 760) await pcHead(page).click();
  else await page.locator('#appView .mobile-tabs > button[data-menu-id="files"]').click();
  await expectView(page, 'files');
  if (width > 760) {
    await expect(pcSubs(page)).toHaveText(['업무 자료', '자료 요약']);
    await pcSubs(page).filter({ hasText: '자료 요약' }).click();
  } else {
    await expect.poll(() => tabNames(strip(page, 'files'))).toEqual(TABS);
    await strip(page, 'files').locator('[data-view="brief"]').click();
  }
  await expectView(page, 'brief');
  await expect(page).toHaveURL(/[?&]view=brief(?:&|$)/);
  // 탭 안은 지금 브리핑 룸 화면 그대로(목록 칸).
  await expect(page.locator('#briefView [data-br-list]')).toBeVisible();
  if (width > 760) {
    await expect(pcHead(page)).toHaveClass(/active/);
    await expect(pcSubs(page).filter({ hasText: '자료 요약' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[data-topline-where]')).toHaveText(/파일\s*자료 요약/);
  } else {
    await expect(strip(page, 'brief').locator('button')).toHaveText(TABS);
    await expect(strip(page, 'brief').locator('[data-view="brief"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(strip(page, 'brief')).toBeInViewport();
    await expect(page.locator('#appView .mobile-tabs > button[data-menu-id="files"]')).toHaveAttribute('aria-current', 'page');
    // 업무 자료 탭 → 브리핑 룸 탭 → 뒤로가기 = 업무 자료.
    await strip(page, 'brief').locator('[data-view="library"]').click();
    await expectView(page, 'library');
    await strip(page, 'library').locator('[data-view="brief"]').click();
    await expectView(page, 'brief');
    await page.goBack();
    await expectView(page, 'library');
  }
  await page.goBack();
  await expectView(page, width > 760 ? 'files' : 'brief');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('412: [파일] 칸은 좌우로 밀어 옆 탭으로(끝에서는 그대로), 짧게 밀면 넘어가지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openHome(page, { menuLayout: null, query: '?view=files' });
  await expectView(page, 'files');
  await swipe(page, 'files', 140);
  await page.waitForTimeout(300);
  expect(await view(page), '맨 앞에서 오른쪽으로 밀면 그대로').toBe('files');
  await swipe(page, 'files', -140);
  await expectView(page, 'library');
  await swipe(page, 'library', -140);
  await expectView(page, 'brief');
  await expect(strip(page, 'brief').locator('[data-view="brief"]')).toHaveAttribute('aria-pressed', 'true');
  await swipe(page, 'brief', -140);
  await page.waitForTimeout(300);
  expect(await view(page), '맨 끝에서 왼쪽으로 밀면 그대로').toBe('brief');
  await swipe(page, 'brief', -30);
  await page.waitForTimeout(300);
  expect(await view(page)).toBe('brief');
  await swipe(page, 'brief', 140);
  await expectView(page, 'library');
  await page.goBack();
  await expectView(page, 'brief');
});

for (const width of [412, 1280]) test(`${width}: 옛 주소 ?view=brief는 파일 › [자료 요약] 탭으로 열린다(새로 고침도)`, async ({ page }) => {
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null, query: '?view=brief' });
  await expectView(page, 'brief');
  for (let i = 0; i < 2; i++) {
    if (width > 760) {
      await expect(pcHead(page)).toHaveClass(/active/);
      await expect(pcSubs(page).filter({ hasText: '자료 요약' })).toHaveAttribute('aria-current', 'page');
    } else {
      await expect(strip(page, 'brief').locator('button')).toHaveText(TABS);
      await expect(strip(page, 'brief').locator('[data-view="brief"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#appView .mobile-tabs > button[data-menu-id="files"]')).toHaveAttribute('aria-current', 'page');
    }
    if (i) break;
    await page.reload();
    await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
    await expectView(page, 'brief');
  }
});

test('저장된 메뉴 구성의 옛 [자료 요약] 칸은 [파일] 칸으로 보인다(하단바 자리 그대로, 파일이 앞에 있으면 한 칸)', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openHome(page, { menuLayout: { bar: ['home', 'note', 'brief', 'calendar'], rest: ['basket', 'files', 'read', 'bottom', 'photos'] } });
  const bar = page.locator('#appView .mobile-tabs > button');
  await expect(bar).toHaveText(['홈', '노트', '파일', '일정', '메뉴']);
  await page.locator('#mobileMenuTab').click();
  const sheet = await texts(page.locator(`${SHEET} button`));
  expect(sheet).not.toContain('자료 요약');
  expect(sheet).not.toContain('파일');
  await page.keyboard.press('Escape');
  await bar.nth(2).click();
  await expectView(page, 'files');
  await strip(page, 'files').locator('[data-view="brief"]').click();
  await expectView(page, 'brief');
  await expect(bar.nth(2)).toHaveAttribute('aria-current', 'page');
});

for (const width of [412, 1280]) test(`${width}: 운영자 기능 없는 계정도 탭 셋(자료 요약은 운영자 기능 아님), 화면 열 때 탭 수가 바뀌지 않는다`, async ({ page }) => {
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await page.addInitScript(() => {
    const seen = window.__briefTabsSeen = [];
    const note = () => {
      const app = document.querySelector('#appView');
      if (!app || app.classList.contains('hidden') || !app.classList.contains('kptu-ui-ready')) return;
      const pc = app.querySelectorAll('.app-nav [data-nav-sub="files"] .nav-sub-btn').length;
      const phone = document.querySelector('#briefView > [data-menu-sub-tabs]')?.children.length ?? -1;
      seen.push(`${pc}:${phone}`);
    };
    new MutationObserver(note).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  });
  await openHome(page, { menuLayout: null, features: [], query: '?view=brief' });
  await expectView(page, 'brief');
  await page.waitForTimeout(600);
  if (width > 760) await expect(pcSubs(page)).toHaveText(['업무 자료', '자료 요약']);
  else await expect(strip(page, 'brief').locator('button')).toHaveText(TABS);
  const seen = await page.evaluate(() => [...new Set(window.__briefTabsSeen)]);
  expect(seen, '보인 뒤 탭 수가 바뀌지 않음').toEqual([width > 760 ? '2:-1' : '2:3']);
});
