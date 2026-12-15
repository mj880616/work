import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T, gotoRepeatDetail, REPEAT_TODAY } from './helpers/repeat-server.mjs';
// HABITCHIP(요청 #4469 댓글 결정 3): 홈 습관 줄 칩이 시트 달력 칸과 같다 — 음주 = 누를 때마다 조금 → 적당히 → 많이 → 안 마심(같은 저장),
// 근력 = 한 번 눌러 칠하기 ↔ 지우기. 잔 수·무게·횟수 칸은 칩에서 열리지 않는다. 가짜 서버만(실제 기록 없음).
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const chip = (page, name) => line(page).locator('[data-repeat-chip]', { hasText: name });
const TRACKS = [T('d', '음주', { shape: 'drink', cadence: 'daily', sort: 0 }), T('s', '근력 운동', { shape: 'sets', cadence: 'weekly_n', per_week: 3, sort: 1 })];
const saved = (f, id, day = REPEAT_TODAY) => f.state.checks.find(c => c.track_id === id && c.day === day);

async function boot(page, width, height, opts = {}) {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const srv = repeatServer(page, { tracks: TRACKS, ...opts });
  const home = await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(page.locator('#journalRoot [data-journal-date]')).toHaveCount(7);
  return { ...srv, home, errors };
}

for (const [width, height] of [[412, 915], [1280, 900]]) {
  test(`${width}: 음주 칩 = 누를 때마다 조금 → 적당히 → 많이 → 안 마심, 칸은 안 열림, 시트 달력과 같은 값`, async ({ page }) => {
    const f = await boot(page, width, height);
    const c = chip(page, '음주');
    await expect(c).toHaveText('음주');
    for (const [word, num] of [['조금', 1], ['적당히', 2], ['많이', 3]]) {
      await c.click();
      await expect(c).toHaveAttribute('aria-label', `음주 ${word}`);
      await expect(c).toHaveAttribute('data-lv', String(num));
      await expect.poll(() => saved(f, 'd')?.num).toBe(num);
      await expect(line(page).locator('.hrp-field, .hrp-md')).toHaveCount(0); // 잔 수 칸이 열리지 않음
    }
    await c.click();
    await expect(c).toHaveText('음주');
    await expect(c).not.toHaveAttribute('data-lv', /.+/);
    await expect.poll(() => saved(f, 'd')).toBeUndefined();
    await c.click(); // 다시 조금 → 시트 달력 오늘 칸이 같은 값
    await expect.poll(() => saved(f, 'd')?.num).toBe(1);
    await line(page).locator('[data-repeat-open]').click();
    const sheet = page.locator('#repeatSheet[open], #repeatPanel');
    await gotoRepeatDetail(sheet, 'd');
    await expect(sheet.locator(`[data-repeat-item="d"] [data-hv-drink="${REPEAT_TODAY}"]`)).toHaveAttribute('aria-label', /조금/);
    expect(f.errors).toEqual([]);
  });

  test(`${width}: 시트 달력에서 바꾼 음주 단계가 칩에 같은 말·단계로 보이고, 새로고침 뒤에도 유지`, async ({ page }) => {
    const f = await boot(page, width, height, { checks: [{ track_id: 'd', day: REPEAT_TODAY, num: 3 }] });
    await expect(chip(page, '음주')).toHaveAttribute('aria-label', '음주 많이');
    await page.reload();
    await expect(page.locator('#journalRoot [data-journal-date]')).toHaveCount(7);
    await expect(chip(page, '음주')).toHaveAttribute('aria-label', '음주 많이');
    expect(f.errors).toEqual([]);
  });

  test(`${width}: 옛 음주 기록(단계 없음)은 칩에서도 '적당히'로 보이고 다음 한 번 = 많이`, async ({ page }) => {
    const f = await boot(page, width, height, { checks: [{ track_id: 'd', day: REPEAT_TODAY }] });
    await expect(chip(page, '음주')).toHaveAttribute('aria-label', '음주 적당히');
    await chip(page, '음주').click();
    await expect.poll(() => saved(f, 'd')?.num).toBe(3);
    expect(f.errors).toEqual([]);
  });

  test(`${width}: 근력 칩 = 한 번 눌러 칠하기 ↔ 지우기, 무게·횟수 칸은 안 열림, 시트 달력 같은 날 칠해짐`, async ({ page }) => {
    const f = await boot(page, width, height);
    const c = chip(page, '근력');
    await c.click();
    await expect(c).toHaveAttribute('aria-pressed', 'true');
    await expect(c).toHaveAttribute('data-lv', '3');
    await expect.poll(() => !!saved(f, 's')).toBe(true);
    await expect(line(page).locator('.hrp-field, .hrp-ex')).toHaveCount(0);
    await line(page).locator('[data-repeat-open]').click();
    const sheet = page.locator('#repeatSheet[open], #repeatPanel');
    await gotoRepeatDetail(sheet, 's');
    await expect(sheet.locator(`[data-repeat-item="s"] [data-hv-paint="${REPEAT_TODAY}"]`)).toHaveAttribute('aria-label', /함$/);
    await page.keyboard.press('Escape');
    await c.click();
    await expect(c).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => saved(f, 's')).toBeUndefined();
    expect(f.errors).toEqual([]);
  });
}

test('412: 음주 단계는 아이콘 색 진하기로 보인다(조금 < 적당히 < 많이)', async ({ page }) => {
  const f = await boot(page, 412, 915, { checks: [{ track_id: 'd', day: REPEAT_TODAY, num: 1 }] });
  const ink = () => chip(page, '음주').evaluate(el => ({ ic: getComputedStyle(el.querySelector('svg.hrp-ic')).color, bg: getComputedStyle(el).backgroundColor }));
  const c1 = await ink();
  await chip(page, '음주').click();
  const c2 = await ink();
  await chip(page, '음주').click();
  const c3 = await ink();
  expect(new Set([c1.ic, c2.ic, c3.ic]).size, '단계마다 아이콘 색이 다름').toBe(3);
  expect(f.errors).toEqual([]);
});
