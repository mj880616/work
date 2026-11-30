import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// NAV-조직사업하위줄(2026-11-30 사용자 요청, PC 왼쪽 메뉴 캡처와 함께: "pc화면에서 조직 사업도 조직 관리 / 사업 관리 / 주간 보고 다른데처럼 트리 메뉴 해줘"):
// - PC(앱 틀 761px~) 왼쪽 메뉴 [조직·사업] 아래 하위 줄 [조직 관리][사업 관리][주간 보고] — [일정]·[파일]·[읽기]와 같은 모양·동작
//   (누르면 그 화면, 지금 화면 표시, 주소·뒤로가기). 목록의 원본은 메뉴 모델 한 곳(menu-model.mjs의 team sub).
// - PC 칸 위에는 큰 탭 줄이 없다(그리지 않음). 탭 안 보기 메뉴(목록·전체 표 / 목록·달력·사진)는 보기 단추 하나로 그대로.
// - 폰·폴드 접힘은 칸 위 큰 탭과 좌우 밀기 그대로. 화면을 열 때 메뉴 줄 수가 바뀌지 않는다.
// 가짜 서버·합성 자료만 쓴다(openHome).

const NAMES = ['조직 관리', '사업 관리', '주간 보고'];
const PANEL = { team: '#teamView', meetings: '#meetingsView', weekly: '#homeView' };
const URLS = { team: /[?&]view=team(?:&|$)/, meetings: /[?&]view=reports(?:&|$)/, weekly: /[?&]view=weekly(?:&|$)/ };
const nav = page => page.locator('#appView > .app-nav');
const head = page => nav(page).locator('.nav-btn[data-menu-id="team"]');
const subs = page => nav(page).locator('[data-nav-sub="team"] .nav-sub-btn');
const sub = (page, id) => nav(page).locator(`[data-nav-sub="team"] .nav-sub-btn:is([data-view="${id}"],[data-goto="${id}"])`);
const strip = (page, id) => page.locator(`${PANEL[id]} [data-orgbiz-tabs]`);
const view = page => page.evaluate(() => window.KPTURouter?.current);

async function expectPcScreen(page, id) {
  await expect.poll(() => view(page), { timeout: 15000 }).toBe(id);
  await expect(page.locator(PANEL[id])).toBeVisible();
  await expect(page).toHaveURL(URLS[id]);
  // 지금 화면 표시: 그 하위 줄 하나만(맨 앞 [조직 관리]는 머리와 같은 화면이라 [달력]·[읽을 거리]처럼 aria-current="true").
  for (const other of Object.keys(PANEL)) {
    if (other === id) await expect(sub(page, other)).toHaveAttribute('aria-current', id === 'team' ? 'true' : 'page');
    else await expect(sub(page, other)).not.toHaveAttribute('aria-current', /.+/);
  }
  await expect(head(page)).toHaveClass(/active/); // 머리 [조직·사업]은 묶음 표시
  // 칸 위 큰 탭(조직 관리·사업 관리·주간 보고)은 PC에 없다 — 왼쪽 하위 줄과 겹치지 않게(숨김이 아니라 그리지 않음).
  await expect(strip(page, id).locator('[data-view]')).toHaveCount(0);
  if (id === 'weekly') await expect(page.locator('#journalRoot')).toHaveAttribute('data-journal-mode', 'week');
}

test('PC 1280: 왼쪽 메뉴 [조직·사업] 아래 하위 줄 셋(순서·그림) · 누르면 그 화면 · 지금 화면 표시 · 뒤로가기 · 칸 위 중복 탭 없음', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHome(page, { menuLayout: null });
  // 하위 줄은 [조직·사업] 바로 아래 한 덩어리, [일정]·[파일]·[읽기] 하위 줄과 같은 부품(.nav-sub · .nav-sub-btn).
  await expect(subs(page)).toHaveText(NAMES);
  expect(await head(page).evaluate(el => el.nextElementSibling?.dataset.navSub)).toBe('team');
  expect(await subs(page).evaluateAll(els => els.map(el => el.tagName + ':' + (el.dataset.view || el.dataset.goto) + ':' + el.getAttribute('href'))))
    .toEqual(['A:team:./?view=team', 'A:meetings:./?view=meetings', 'A:weekly:./?view=weekly']);
  const look = await page.evaluate(() => {
    const pick = sel => { const el = document.querySelector(sel); const s = getComputedStyle(el); return [s.fontSize, s.height, s.paddingLeft, el.querySelectorAll('svg.nav-ico').length]; };
    return { team: pick('[data-nav-sub="team"] .nav-sub-btn[data-view="meetings"]'), files: pick('[data-nav-sub="files"] .nav-sub-btn[data-view="library"]') };
  });
  expect(look.team, '[파일] 하위 줄과 같은 모양').toEqual(look.files);
  // [조직·사업]을 누르면 맨 앞 [조직 관리].
  await head(page).click();
  await expectPcScreen(page, 'team');
  // 하위 줄 누르기: 사업 관리 → 주간 보고 → 조직 관리.
  await sub(page, 'meetings').click();
  await expectPcScreen(page, 'meetings');
  await sub(page, 'weekly').click();
  await expectPcScreen(page, 'weekly');
  await expect(page.locator('[data-topline-where]')).toHaveText(/조직·사업\s*주간 보고/);
  await sub(page, 'team').click();
  await expectPcScreen(page, 'team');
  // 뒤로가기 = 이전 화면(하위 줄 표시도 따라간다).
  await page.goBack();
  await expectPcScreen(page, 'weekly');
  await page.goBack();
  await expectPcScreen(page, 'meetings');
  // 탭 안 보기 메뉴는 그대로(보기 단추 하나): 사업 관리 [목록|달력|사진].
  const viewBtn = strip(page, 'meetings').locator('[data-orgbiz-menu="meetings"]');
  await expect(viewBtn.locator('[data-orgbiz-view-now]')).toHaveText('목록');
  await viewBtn.click();
  await expect(page.locator('#orgbizViewMenu [role="menuitemradio"]')).toHaveText(['✓목록', '달력', '사진']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#orgbizViewMenu')).toBeHidden();
  // 사업영역 관리 창(projects)에서도 [사업 관리] 줄이 켜진다.
  await page.evaluate(() => window.KPTURouter.go('projects', { source: 'delegated' }));
  await expect(page.locator('#areaWindow')).toBeVisible();
  await expect(sub(page, 'meetings')).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('PC 1280: 화면을 열 때 왼쪽 메뉴 줄 수·하위 줄이 바뀌지 않는다(처음 그림부터 최종 모양)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    const seen = window.__navSeen = [];
    const note = () => {
      const app = document.querySelector('#appView.kptu-ui-ready'), box = document.querySelector('#appView > .app-nav');
      if (!app || !box) return;
      seen.push(`${box.querySelectorAll('.nav-btn').length}:${[...box.querySelectorAll('[data-nav-sub="team"] .nav-sub-btn')].map(b => b.textContent.trim()).join('|')}`);
    };
    new MutationObserver(note).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  await openHome(page, { menuLayout: null, query: '?view=reports' });
  await expectPcScreen(page, 'meetings');
  await sub(page, 'weekly').click();
  await expectPcScreen(page, 'weekly');
  const seen = await page.evaluate(() => [...new Set(window.__navSeen)]);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatch(/:조직 관리\|사업 관리\|주간 보고$/);
});

test('폰 412: [조직·사업] 칸 위 큰 탭·좌우 밀기 그대로(왼쪽 메뉴가 없는 폭)', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openHome(page, { menuLayout: null, query: '?view=team' });
  const tabs = strip(page, 'team');
  await expect(tabs.locator('button')).toHaveText(['조직', '사업', '주간 보고']);
  for (const [i, name] of NAMES.entries()) await expect(tabs.locator('button').nth(i)).toHaveAccessibleName(name);
  await expect(tabs.locator('[data-view="team"]')).toHaveAttribute('aria-pressed', 'true');
  // 폰 [메뉴] 창·하단바에 하위 줄이 따로 생기지 않는다(메뉴 칸은 [조직·사업] 하나).
  await page.locator('#mobileMenuTab').click();
  const sheet = (await page.locator('#mobileMenu .mobile-menu-panel nav[aria-label="더 보기"] button').allTextContents()).map(t => t.trim());
  expect(sheet.filter(t => t === '조직·사업')).toHaveLength(1);
  expect(sheet.some(t => NAMES.includes(t))).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('#mobileMenu')).toBeHidden();
  // 좌우 밀기(왼쪽 = 다음 탭).
  await page.evaluate(() => {
    const box = document.querySelector('#teamView [data-orgbiz-tabs]').getBoundingClientRect();
    const x = Math.round(innerWidth / 2), y = Math.round(box.bottom + 2), target = document.elementFromPoint(x, y) || document.querySelector('#teamView');
    const touch = cx => new Touch({ identifier: 7, target, clientX: cx, clientY: y });
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch(x)], changedTouches: [touch(x)] }));
    target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [touch(x - 120)] }));
  });
  await expect.poll(() => view(page)).toBe('meetings');
  await expect(strip(page, 'meetings').locator('[data-view="meetings"]')).toHaveAttribute('aria-pressed', 'true');
  await strip(page, 'meetings').locator('[data-view="weekly"]').click();
  await expect.poll(() => view(page)).toBe('weekly');
  await expect(strip(page, 'weekly').locator('[data-view="weekly"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
