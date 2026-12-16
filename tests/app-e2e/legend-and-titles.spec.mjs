import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { appOrigin, testOrigin } from './helpers/test-origin.mjs';
import { bootLibrary, libFolder, libDoc } from './helpers/library-folder-server.mjs';
// SMALLFIX(요청 #4514·#4515, 2026-12-16 사용자 결정 "CC 의견대로"): ① 색·숫자의 뜻이 화면에 있다(작은 한 줄 범례·홈 숫자 뜻)
// ② 한 화면에 같은 제목 글자가 두 번 보이지 않는다(홈 '오늘 한 일' 카드·업무 자료 한 칸 탐색기). 폰 412·PC 1280. 가짜 자료만 쓴다.
const WIDTHS = [[412, 915], [1280, 900]];

// 보이는 잎 글자(안내문 placeholder 포함)를 모아 같은 글자가 몇 번 나오는지 센다.
const visibleTexts = (page, selector) => page.evaluate(sel => {
  const root = document.querySelector(sel);
  const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'; };
  const out = [];
  for (const e of root.querySelectorAll('*')) {
    if (!vis(e) || getComputedStyle(e).position === 'absolute' && e.classList.contains('a11y-only')) continue;
    if (!e.children.length && e.textContent.trim() && !e.classList.contains('a11y-only')) out.push(e.textContent.trim());
    if (e.placeholder) out.push(e.placeholder.trim());
  }
  return out;
}, selector);

for (const [width, height] of WIDTHS) {
  test(`${width}: 홈 '오늘 한 일' 카드 — 제목 글자가 안내문에서 또 나오지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openHome(page, {});
    const card = page.locator('#journalRoot [data-journal-done-day]');
    await expect(card.locator('[data-journal-done-title]')).toHaveText('오늘 한 일');
    const texts = await visibleTexts(page, '#journalRoot [data-journal-done-day]');
    expect(texts.filter(t => t.includes('오늘 한 일'))).toEqual(['오늘 한 일']);
    expect(new Set(texts).size).toBe(texts.length); // 같은 글자 두 줄 없음
  });

  test(`${width}: 홈 숫자(잊지 말기 건수)의 뜻이 이름·말풍선에 있다`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openHome(page, {});
    const home = page.locator(width > 760 ? '#appView > .app-nav .sidebar-brand' : '#appView > .mobile-tabs > button[data-view="home"]');
    // 앱이 처리 전 건수를 다 센 뒤에 숫자를 넣는다(셈이 늦게 끝나 덮어쓰면 시험이 흔들림).
    await expect.poll(() => page.evaluate(async () => (await import('/app/home-asks.js')).homeAsksKnown())).toBe(true);
    await page.evaluate(async () => (await import('/app/home-asks.js')).setHomeAsks(3));
    await expect(page.locator('#appView')).toHaveAttribute('data-home-asks', '3');
    await expect(home).toHaveAttribute('aria-label', /잊지 말기 3건/);
    await expect(home).toHaveAttribute('title', /잊지 말기 3건/);
    if (width > 760) {
      await expect.poll(() => home.evaluate(el => getComputedStyle(el, '::after').content)).toContain('잊지 말기 3'); // PC 메뉴: 숫자 옆에 뜻 글자
    }
    await page.evaluate(async () => (await import('/app/home-asks.js')).setHomeAsks(0));
    await expect(home).not.toHaveAttribute('title', /.+/);
    await expect(home).toHaveAttribute('aria-label', '홈');
  });

  test(`${width}: 달력 — 일정 색 뜻 범례가 작은 한 줄로 있고 누르면 펼쳐진다`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openHome(page, { query: '?view=calendar' });
    const legend = page.locator('#calendarLegend details.ui-legend');
    await expect(legend).toHaveCount(1);
    const head = legend.locator('summary');
    await expect(head).toHaveText('일정 색 뜻');
    expect((await head.boundingBox()).height).toBeLessThan(40); // 큰 칸이 아니라 한 줄
    await expect(legend.locator('.ui-legend-item').first()).toContainText('기본 일정'); // 기본 색 + 연결된 캘린더 이름·색(가짜 서버의 보이는 캘린더)
    expect(await legend.locator('.ui-legend-item').count()).toBeGreaterThanOrEqual(1);
    await expect(legend.locator('li').first()).not.toBeVisible();
    await head.click();
    await expect(legend.locator('li').first()).toBeVisible();
    await expect(legend.locator('.ui-color-dot').first()).toBeVisible();
  });
}

for (const [width, height] of WIDTHS) {
  test(`${width}: 조직 목록 — 점 색 뜻 범례(7일 안·8~20일·21일 넘음)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`${appOrigin}/tests/app-e2e/suborganization-filters-canonical-fixture.html`);
    await page.evaluate(() => window.__KPTU_SUBORGANIZATIONS_READY__);
    const legend = page.locator('#soOrganizationList details.ui-legend');
    await expect(legend).toBeVisible();
    await expect(legend.locator('summary')).toHaveText('점 색 뜻');
    await legend.locator('summary').click();
    await expect(legend.locator('.ui-legend-item')).toHaveText(['7일 안 기록', '8~20일 전 기록', '21일 넘음·기록 없음']);
    await expect(legend.locator('.ui-color-dot')).toHaveCount(3);
    // 목록을 다시 그려도(찾기) 범례는 한 번만, 연 채로 남는다.
    await expect(page.locator('#soOrganizationList details.ui-legend')).toHaveCount(1);
    await expect(legend).toHaveAttribute('open', '');
  });
}

test('1280 업무 자료 한 칸 탐색기: 지금 폴더 이름은 한 번만(왼쪽 나무), 위치 줄 끝에 또 없다', async ({ page }) => {
  const folders = [libFolder('t0', null, { name: '가상 묶음 0', sort_order: 1 }), libFolder('c0', null, { name: '가상 칸 0', parent_id: 't0', sort_order: 1 })];
  await bootLibrary(page, 1280, { folders, items: [], docs: [libDoc('d1', null)], init: { viewPrefs: { library_two: false } } });
  await page.locator('#libraryGroupBy').selectOption({ label: '폴더' });
  await page.locator('#libraryFolderNav [data-lu-nav="t0"]').click();
  await expect(page.locator('#libraryFolderNav .ft-current')).toContainText('가상 묶음 0');
  const texts = await visibleTexts(page, '#libraryListCard');
  expect(texts.filter(t => t === '가상 묶음 0')).toHaveLength(1);
  await expect(page.locator('#libraryPath .fp-here')).toHaveCount(0);
});

// 폰 412 달력 목록 보기(기본): 범례는 길게 늘어나는 목록 밑이 아니라 머리 줄 근처 — 첫 화면에서 보이고 한 번 눌러 펼쳐진다.
test('412 달력 목록 보기: 일정 색 뜻 범례가 첫 화면(목록 위)에서 닿고 펼쳐진다', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await openHome(page, { query: '?view=calendar' });
  await expect(page.locator('#calendarList')).toBeVisible();
  const head = page.locator('#calendarLegend details.ui-legend summary');
  await expect(head).toBeVisible();
  const [h, list] = [await head.boundingBox(), await page.locator('#calendarList').boundingBox()];
  expect(h.y + h.height).toBeLessThanOrEqual(list.y + 1); // 목록 위
  expect(h.y + h.height).toBeLessThan(915 - 120);        // 하단 탭 줄 위, 첫 화면 안
  await head.click();
  await expect(page.locator('#calendarLegend .ui-legend-item').first()).toBeVisible();
});
