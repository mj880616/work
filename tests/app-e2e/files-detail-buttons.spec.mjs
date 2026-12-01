import { test, expect } from '@playwright/test';
import { start, openFiles, treeGo } from './helpers/files-server.mjs';
// FILES-자세히버튼크기 ①: [파일] 자세히 보기 버튼 줄은 모든 버튼이 같은 작은 버튼(공용 secondary·danger)이라 높이가 하나다.
// 폭 세 가지: 폰 390 · 폴드 884 · PC 1440(S70-72부터 PC 넓은 폭 상세 칸은 동작 줄 없음, S73-121부터 폰·폴드는 상세 창 자체가 없음). 이름·id는 모두 가짜.
const root = page => page.locator('#filesRoot');
for (const width of [390, 884, 1440]) {
  test(`[파일] ${width}폭: 자세히 보기 버튼 줄은 모두 같은 높이 · 이름 옆 ← → 없음`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors } = await start(page, width);
    await openFiles(page, width);
    await treeGo(page, 'od');
    const list = root(page).locator('[data-fx-list]');
    await list.locator('[data-fx-row]', { hasText: '가짜 문서함' }).click();
    // 같은 종류: 파일을 고르면 나오는 막대(복사·옮기기·자료실로·이름·휴지통)도 높이 하나.
    await list.locator('[data-fx-row]', { hasText: '가짜 안내문.pdf' }).click({ modifiers: ['Control'] });
    const bar = root(page).locator('[data-fx-bar]:not([hidden]) button:visible');
    await expect(bar.first()).toBeVisible();
    expect(await bar.count()).toBeGreaterThanOrEqual(4);
    const bh = await bar.evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height * 10) / 10));
    expect(new Set(bh).size, JSON.stringify(bh)).toBe(1);
    await list.locator('[data-fx-row]', { hasText: '가짜 안내문.pdf' }).click({ modifiers: ['Control'] });
    await list.locator('[data-fx-row]', { hasText: '가짜 안내문.pdf' }).click();
    // S70-72 FILES-상세칸정리: PC 넓은 폭 오른쪽 상세 칸에는 동작 줄이 없다(줄 우클릭 메뉴가 맡음 — files-detail-panel.spec.mjs). 머리는 ★·접기만.
    if (width >= 1200) {
      await expect(root(page).locator('[data-fx-prev] .fx-pv-meta')).toBeVisible();
      await expect(root(page).locator('[data-fx-prev] .fx-pv-acts')).toHaveCount(0);
      await expect(root(page).locator('[data-fx-pv-step]')).toHaveCount(0);
      await expect(root(page).locator('.fx-pv-head button:visible')).toHaveCount(2);
      await expect(root(page).locator('.fx-pv-head [data-fx-star-one], .fx-pv-head [data-fx-pv-fold]')).toHaveCount(2);
      expect(await root(page).evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
      return;
    }
    // S73-121 FILES-누르면열기: 폰·폴드에는 덮는 상세 창(아래 큰 단추 두 줄)이 없다 — 폰은 누르면 바로 열기(files-tap-opens.spec.mjs), 마우스 폴드 폭은 고르기만.
    await expect(root(page).locator('[data-fx-prev]')).toBeHidden();
    await expect(root(page).locator('.fx-pv-acts')).toHaveCount(0);
    expect(await root(page).evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}
