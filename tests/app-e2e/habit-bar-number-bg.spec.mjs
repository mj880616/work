import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer } from './helpers/repeat-server.mjs';
import { habitViewFixture, HV_NOW, farSession } from './helpers/habit-view-fixture.mjs';
// HABITNUMBG(요청 #4478): 막대 높이가 목표선 근처일 때 점선이 막대 위 숫자를 가로지르지 않는다.
// 숫자(b)에 카드 바탕 토큰 색이 깔리고 목표선(.hv-goal)보다 위 층이어야 한다. 7일·주별 막대는 같은 부품(.hv-bars) 하나.
for (const [width, mobile] of [[412, true], [1280, false]]) {
  test(`${width}: 걸음 막대 숫자는 목표선과 겹쳐도 점선 위 층에 카드 바탕색으로 그려진다`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const srv = repeatServer(page, habitViewFixture());
    await openHome(page, { repeatLine: true, beforeLoad: async () => { await srv.install(); await farSession(page); }, now: HV_NOW });
    await page.locator('#journalRoot [data-journal-repeat] [data-repeat-open]').click();
    await page.locator('[data-repeat-sheet] .hv-card').first().waitFor();
    await page.locator('[data-repeat-card="walk"]').click();
    await page.locator('[data-repeat-item="walk"]').waitFor();
    const r = await page.evaluate(() => {
      const surface = getComputedStyle(document.querySelector('[data-repeat-sheet] .hv-card')).backgroundColor;
      return [...document.querySelectorAll('[data-repeat-sheet] .hv-bars')].map(g => {
        const goal = g.querySelector('.hv-goal'), gl = goal.getBoundingClientRect(), gz = getComputedStyle(goal).zIndex;
        const nums = [...g.querySelectorAll('.hv-bar b')].filter(b => b.textContent.trim());
        return { surface, gz, n: nums.length,
          over: nums.filter(b => { const q = b.getBoundingClientRect(); return q.top < gl.top && q.bottom > gl.top; }).length,
          bad: nums.filter(b => { const s = getComputedStyle(b); return s.backgroundColor !== surface || Number(s.zIndex) <= (gz === 'auto' ? 0 : Number(gz)) || s.position !== 'absolute'; }).length };
      });
    });
    expect(r.length).toBe(2); // 7일 막대 + 주별 막대
    for (const g of r) { expect(g.n).toBeGreaterThan(0); expect(g.surface).not.toBe('rgba(0, 0, 0, 0)'); expect(g.bad).toBe(0); }
    expect(r.reduce((n, g) => n + g.over, 0), '목표선과 겹치는 숫자가 시험 자료에 하나는 있어야 한다').toBeGreaterThan(0);
    await ctx.close();
  });
}
