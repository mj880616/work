import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T } from './helpers/repeat-server.mjs';
// HABITCHIPB(요청 #4527 뒤 폰 412 지적): ① 칩 글자 크기 = 바로 아래 열린 칸 글자 크기 ② 지금 열린 칩에 '열림' 표시(aria-expanded + 모양), 다시 누르면 꺼짐.
// '오늘 했음'(아이콘 색 진하게, data-rec)과 '지금 열림'(data-open, 글자 진하게 + 아래 짧은 줄)은 서로 다른 표시. 가짜 서버·가짜 이름만.
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const chip = (page, name) => line(page).locator('[data-repeat-chip]', { hasText: name });
const TRACKS = [
  T('a', '걷기', { shape: 'distance', cadence: 'weekly_n', per_week: 3 }),
  T('b', '근력 운동', { shape: 'sets', cadence: 'weekly_n', per_week: 3, sort: 1 }),
  T('m', '식사', { shape: 'meal', cadence: 'log', sort: 2 }),
  T('d', '음주', { shape: 'drink', cadence: 'log', sort: 3 }),
  T('r', '달리기', { shape: 'distance', cadence: 'weekly_n', per_week: 2, sort: 4 }),
];
async function boot(page) {
  await page.setViewportSize({ width: 412, height: 915 });
  const srv = repeatServer(page, { tracks: TRACKS });
  await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(chip(page, '식사')).toBeVisible();
}
const fs = (loc) => loc.evaluate(el => parseFloat(getComputedStyle(el).fontSize));

// 근력(칠하기)·음주(단계 돌리기)는 아래 칸이 없는 토글이라 '열림'이 없다(HABITCHIP) — 칸이 있는 종류만.
for (const name of ['식사', '걷기', '달리기']) {
  test(`412 홈: ${name} 칩 누르면 열림 표시·aria-expanded, 다시 누르면 꺼짐`, async ({ page }) => {
    await boot(page);
    const c = chip(page, name);
    await expect(c).toHaveAttribute('aria-expanded', 'false');
    await expect(c).not.toHaveAttribute('data-open', 'true');
    await c.click();
    await expect(c).toHaveAttribute('aria-expanded', 'true');
    await expect(c).toHaveAttribute('data-open', 'true');
    // 열린 칩은 다른 칩과 모양이 다르다(글자 굵기 또는 아래 줄) — 같은 칩 줄에서 한 개만 열림.
    await expect(line(page).locator('[data-repeat-chip][data-open="true"]')).toHaveCount(1);
    const mark = await c.evaluate(el => { const s = getComputedStyle(el, '::before'); return { w: getComputedStyle(el).fontWeight, c: s.content, h: s.height }; });
    expect(mark.c, '아래 짧은 줄').not.toBe('none');
    await c.click();
    await expect(c).toHaveAttribute('aria-expanded', 'false');
    await expect(c).not.toHaveAttribute('data-open', 'true');
  });
}

test('412 홈: 칩 글자 크기 = 열린 칸 글자 크기, 칩 5개 한 줄 유지', async ({ page }) => {
  await boot(page);
  const chipFs = await fs(chip(page, '식사'));
  for (const name of ['식사', '걷기', '달리기']) {
    await chip(page, name).click();
    const field = line(page).locator('[data-repeat-field]');
    await expect(field).toBeVisible();
    const sizes = await field.evaluate(box => [...box.querySelectorAll('button:not(.icon-btn,.ds-seg-btn), input, select')].filter(e => e.offsetParent && (e.textContent.trim() || e.tagName === 'INPUT')).map(e => parseFloat(getComputedStyle(e).fontSize)));
    expect(sizes.length).toBeGreaterThan(0);
    for (const s of sizes) expect(s, `${name} 열린 칸 글자 = 칩 글자`).toBe(chipFs);
    const m = await page.evaluate(() => { const box = document.querySelector('[data-repeat-chips]'), cs = [...box.children]; return { fits: box.scrollWidth <= box.clientWidth, ys: new Set(cs.map(c => Math.round(c.getBoundingClientRect().top))).size, n: cs.length }; });
    expect(m.n).toBe(5); expect(m.ys, '한 줄').toBe(1); expect(m.fits, '넘치지 않음').toBe(true);
    await chip(page, name).click();
  }
});
