import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer } from './helpers/repeat-server.mjs';
import { habitViewFixture, HV_NOW, HV_TODAY, farSession } from './helpers/habit-view-fixture.mjs';
// 요청 #4599(WEEK-일요일시작): 습관 달력(카드의 최근 5주·세부 달 달력)의 요일 머리는 '일'부터 '토'까지이고,
// 오늘(화요일) 칸은 셋째 자리, 주마다 세는 횟수는 일요일~토요일 한 줄이다(토→일에서 주가 바뀐다). 가짜 자료·가짜 날짜(오늘 = 2026-12-15 화).
const HEAD = ['일', '월', '화', '수', '목', '금', '토'];
const dow = day => new Date(`${day}T00:00:00Z`).getUTCDay();

for (const [width, mobile] of [[1280, false], [412, true]]) {
  test(`${width}: 습관 달력 요일 머리 일~토, 오늘 칸 자리, 주마다 횟수는 일~토`, async ({ browser }) => {
    test.setTimeout(90000);
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const srv = repeatServer(page, habitViewFixture());
    await openHome(page, { repeatLine: true, beforeLoad: async () => { await srv.install(); await farSession(page); }, now: HV_NOW });
    await page.locator('#journalRoot [data-journal-repeat] [data-repeat-open]').click();
    await page.locator('[data-repeat-sheet] .hv-card').first().waitFor();

    // 카드 목록: 근력(무게·횟수) 달력 — 요일 머리, 오른쪽 주마다 횟수가 그 줄(일~토)의 칠한 칸 수와 같다.
    const gym = page.locator('[data-repeat-card="gym"]').locator('xpath=ancestor::li[1]');
    const heads = gym.locator('.hv-dcal.hv-wc > .hv-h');
    expect((await heads.allTextContents()).slice(0, 7)).toEqual(HEAD);
    const rows = await gym.locator('.hv-dcal.hv-wc').evaluate(grid => {
      const cells = [...grid.children].filter(c => !c.classList.contains('hv-h')), out = [];
      for (let i = 0; i < cells.length; i += 8) {
        const days = cells.slice(i, i + 7), wn = cells[i + 7];
        out.push({ first: days[0].dataset.hvPaint || '', today: days.findIndex(c => c.classList.contains('hv-today')), on: days.filter(c => c.classList.contains('hv-on')).length, n: parseInt(wn.textContent, 10) });
      }
      return out;
    });
    expect(rows.length).toBe(5);
    for (const r of rows) { expect(r.n, `${r.first} 줄 횟수`).toBe(r.on); if (r.first) expect(dow(r.first), `${r.first}은 일요일`).toBe(0); }
    expect(rows.at(-1).today).toBe(dow(HV_TODAY)); // 오늘(화) = 셋째 칸(인덱스 2)
    expect(rows.at(-1).today).toBe(2);

    // 카드 목록: 음주 달력 — 요일 머리 일~토, 오늘 칸이 일곱 칸 중 셋째.
    const drink = page.locator('[data-repeat-card="drink"]').locator('xpath=ancestor::li[1]');
    expect((await drink.locator('.hv-dcal > .hv-h').allTextContents()).slice(0, 7)).toEqual(HEAD);
    const todayAt = await drink.locator('.hv-dcal').evaluate(grid => [...grid.children].filter(c => !c.classList.contains('hv-h')).findIndex(c => c.classList.contains('hv-today')));
    expect(todayAt % 7).toBe(2);

    // 세부 화면(그 달 달력): 요일 머리 일~토.
    await page.locator('[data-repeat-card="gym"]').click();
    await page.locator('[data-repeat-item="gym"]').waitFor();
    expect(await page.locator('[data-repeat-item="gym"] .hv-cal > .hv-wd').allTextContents()).toEqual(HEAD);
    const monthToday = await page.locator('[data-repeat-item="gym"] .hv-cal').evaluate(grid => [...grid.children].filter(c => !c.classList.contains('hv-wd')).findIndex(c => c.classList.contains('hv-today')));
    expect(monthToday % 7).toBe(2);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
