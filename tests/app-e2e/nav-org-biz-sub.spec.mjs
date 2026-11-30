import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// NAV-조직사업하위줄(사용자 요청: "pc화면에서 조직 사업도 조직 관리 / 사업 관리 / 주간 보고 다른데처럼 트리 메뉴 해줘"):
// - PC 왼쪽 메뉴 [조직·사업] 아래에 [일정]·[파일]·[읽기]처럼 하위 줄 [조직 관리][사업 관리][주간 보고](목록 원본 menu-model.mjs 하나).
// - 누르면 그 화면, 지금 화면 표시(aria-current), 주소·뒤로가기는 라우터 [data-view] 길 그대로.
// - PC 화면 위 큰 탭 줄은 그리지 않는다(켜진 탭 안 보기 메뉴 '조직 관리 목록 ⌄'·'사업 관리 목록 ⌄'만 남고, 주간 보고는 아무것도 없음).
// - 폰·폴드 접힘은 지금 그대로(큰 탭 셋 + 좌우 밀기 — nav-org-biz-merge.spec.mjs). 가짜 서버·합성 자료만 쓴다(openHome).

const NAMES = ['조직 관리', '사업 관리', '주간 보고'];
const VIEWS = ['team', 'meetings', 'weekly'];
const PANEL = { team: '#teamView', meetings: '#meetingsView', weekly: '#homeView' };
const NAV = '#appView > .app-nav';
const subRows = page => page.locator(`${NAV} [data-nav-sub="team"] .nav-sub-btn`);
const current = page => page.evaluate(() => window.KPTURouter?.current);

async function expectOn(page, id) {
  await expect(page.locator(PANEL[id])).toBeVisible();
  expect(await current(page)).toBe(id);
  for (const [i, v] of VIEWS.entries()) {
    if (v === id) await expect(subRows(page).nth(i)).toHaveAttribute('aria-current', /^(page|true)$/);
    else await expect(subRows(page).nth(i)).not.toHaveAttribute('aria-current', /.+/);
  }
  await expect(page.locator(`${NAV} .nav-btn[data-menu-id="team"]`)).toHaveClass(/active/);
  // 화면 위 큰 탭 바꾸기 줄 없음: 칸 위 줄에는 다른 큰 탭으로 가는 단추가 없다(켜진 탭 보기 메뉴 하나 또는 없음).
  const strip = page.locator(`${PANEL[id]} [data-orgbiz-tabs]`);
  for (const other of VIEWS.filter(v => v !== id)) await expect(strip.locator(`[data-view="${other}"]`)).toHaveCount(0);
  await expect(strip.locator('button')).toHaveCount(id === 'weekly' ? 0 : 1);
  if (id !== 'weekly') await expect(strip.locator(`[data-orgbiz-menu="${id}"]`)).toHaveAccessibleName(new RegExp(`^${NAMES[VIEWS.indexOf(id)]} 보기: `));
}

test('PC 1280: [조직·사업] 아래 하위 줄 셋(순서·그림) → 누르면 그 화면·지금 화면 표시·주소·뒤로가기, 화면 위 중복 탭 없음', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHome(page, { menuLayout: null });
  // 머리 줄 바로 아래 하위 줄 묶음(다른 묶음과 같은 .nav-sub 모양).
  const head = page.locator(`${NAV} .nav-btn[data-menu-id="team"]`);
  await expect(head).toHaveText(/조직·사업/);
  expect(await head.evaluate(el => el.nextElementSibling?.matches('.nav-sub[data-nav-sub="team"]'))).toBe(true);
  await expect(subRows(page)).toHaveText(NAMES);
  await expect(subRows(page).locator('svg.nav-ico')).toHaveCount(3);
  // 칸 머리와 같은 화면 줄(조직 관리)은 [일정]의 [달력]·[읽기]의 첫 줄처럼 data-goto.
  await expect(subRows(page).nth(0)).toHaveAttribute('data-goto', 'team');
  await expect(subRows(page).nth(1)).toHaveAttribute('data-view', 'meetings');
  await expect(subRows(page).nth(2)).toHaveAttribute('data-view', 'weekly');
  // 다른 묶음과 같은 모양: 하위 줄 높이·글자 크기가 [일정] 하위 줄과 같다.
  const look = loc => loc.evaluate(el => { const cs = getComputedStyle(el); return [Math.round(el.getBoundingClientRect().height), cs.fontSize, cs.paddingLeft]; });
  expect(await look(subRows(page).nth(1))).toEqual(await look(page.locator(`${NAV} .nav-sub-btn[data-view="tasks"]`)));

  await head.click();
  await expectOn(page, 'team');
  await expect(page).toHaveURL(/[?&]view=team(?:&|$)/);
  await subRows(page).nth(1).click();
  await expectOn(page, 'meetings');
  await expect(page).toHaveURL(/[?&]view=reports(?:&|$)/);
  await subRows(page).nth(2).click();
  await expectOn(page, 'weekly');
  await expect(page).toHaveURL(/[?&]view=weekly(?:&|$)/);
  await expect(page.locator('#journalRoot')).toHaveAttribute('data-journal-mode', 'week');
  await subRows(page).nth(0).click();
  await expectOn(page, 'team');
  // 뒤로가기 = 이전 화면.
  await page.goBack();
  await expectOn(page, 'weekly');
  await page.goBack();
  await expectOn(page, 'meetings');
  // 켜진 탭 안 보기 바꾸기는 그대로(사업 관리 [목록|달력|사진]).
  await page.locator('#meetingsView [data-orgbiz-menu="meetings"]').click();
  await expect(page.locator('#orgbizViewMenu [role="menuitemradio"]')).toHaveText([/목록$/, /달력$/, /사진$/]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#orgbizViewMenu')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('PC 1280: 화면을 열 때 왼쪽 메뉴 줄 수·하위 줄이 바뀌지 않는다(처음 보일 때 이미 최종 모양)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    const seen = window.__navSeen = [];
    const note = () => {
      const app = document.querySelector('#appView');
      if (!app || !app.classList.contains('kptu-ui-ready')) return;
      const rows = [...document.querySelectorAll('#appView > .app-nav :is(.nav-btn,.nav-sub-btn)')].filter(el => el.getClientRects().length).length;
      const subs = [...document.querySelectorAll('#appView > .app-nav [data-nav-sub="team"] .nav-sub-btn')].map(el => el.textContent.trim()).join('|');
      seen.push(`${rows}:${subs}`);
    };
    new MutationObserver(note).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  });
  await openHome(page, { menuLayout: null, query: '?view=reports' });
  await expectOn(page, 'meetings');
  await subRows(page).nth(2).click();
  await expectOn(page, 'weekly');
  const seen = await page.evaluate(() => [...new Set(window.__navSeen)]);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatch(/:조직 관리\|사업 관리\|주간 보고$/);
});

test('폰 412: 왼쪽 메뉴 하위 줄은 없고 [조직·사업] 칸 위 큰 탭 셋은 그대로(폰 하위 탭 줄이 겹쳐 생기지 않음)', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openHome(page, { menuLayout: null, query: '?view=team' });
  await expect(page.locator('#teamView')).toBeVisible();
  await expect(page.locator(`${NAV}`)).toBeHidden();
  const strip = page.locator('#teamView [data-orgbiz-tabs] button');
  await expect(strip).toHaveText(['조직', '사업', '주간 보고']);
  await expect(page.locator('#teamView [data-menu-sub-tabs]')).toHaveCount(0);
  await strip.nth(1).click();
  await expect(page.locator('#meetingsView')).toBeVisible();
  await expect(page.locator('#meetingsView [data-orgbiz-tabs] button')).toHaveCount(3);
  await expect(page.locator('#meetingsView [data-menu-sub-tabs]')).toHaveCount(0);
});
