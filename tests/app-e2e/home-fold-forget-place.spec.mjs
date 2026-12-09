import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
// FHM1(요청 #3949, 시안 docs/design/mockups/home-fold-forget-place.html 'B'): 폴드 펼침(600~1199px) 홈 [하루] 카드.
// ① 카드 맨 위에 빈 띠·반쪽 가로선이 없다 — '잊지 말기 ›' 입구가 빈 첫 줄(다가오는 일이 없는 날)로 올라가지 않는다.
// ② 잊지 말기 입구는 홈 내용 맨 아래 두 칸 폭 한 줄(NAV-잊지말기홈맨아래 '홈 내용 맨 아래').
// ③ 두 칸 균형: 줄마다 [일정·할 일 | 오늘 한 일], [그날 사진·읽을 글 | 주간 보고 재료] — 사진 칸은 왼쪽, 재료 칸은 오른쪽 같은 줄.
// 폰 412·PC 1280은 지금 배치 그대로(한 단 / PC 좌우 + 맨 아래 입구 전체 폭).
// 시계 2026-10-06(화) 10:00 KST(openHome), 가짜 서버·가짜 자료만 쓴다. 10-06 = 다가오는 일 있음, 10-07 = 없음(첫 줄 빔).
const FOLD = [[884, 1104], [690, 1000]];
const OTHER = [[412, 915], [1280, 900]];
const DAYS = ['2026-10-06', '2026-10-07'];

const open = async (page, width, height, day) => {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  await expect(page.locator('#journalRoot [data-journal-date]')).toHaveCount(7);
  await expect(page.locator('#journalRoot [data-journal-tasks] [data-journal-task]').first()).toBeVisible();
  if (day !== '2026-10-06') {
    await page.locator(`#journalRoot [data-journal-date="${day}"]`).click();
    await expect(page.locator('#journalRoot [data-journal-title]')).toHaveText('10월 7일 수요일');
    await expect(page.locator('#journalRoot [data-journal-dday]')).toHaveCount(0);
  } else {
    await expect(page.locator('#journalRoot [data-journal-dday]')).toHaveCount(1);
  }
  await expect(page.locator('#journalRoot [data-home-forget-end]')).toHaveCount(1);
  await expect(page.locator('#journalRoot [data-journal-fill]')).toBeVisible();
  return errors;
};
const measure = page => page.evaluate(() => {
  const box = sel => { const e = document.querySelector('#journalRoot ' + sel); if (!e) return null; const b = e.getBoundingClientRect(); return b.width || b.height ? { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom } : null; };
  const day = document.querySelector('#journalRoot [data-journal-day]'), cs = getComputedStyle(day);
  const inner = { top: day.getBoundingClientRect().top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop), left: day.getBoundingClientRect().left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), right: day.getBoundingClientRect().right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) };
  // 카드 안 맨 위에 그려진 것(상자가 있는 자식 중 가장 위)
  const kids = ['[data-journal-dday]', '.journal-schedule-body', '[data-journal-schedule]', '[data-journal-tasks]', '[data-journal-done-day]', '[data-journal-fill]', '[data-journal-materials]', '[data-journal-forget-end]'];
  const firstTop = Math.min(...kids.map(box).filter(Boolean).map(b => b.y));
  const sched = box('.journal-schedule-body') || box('[data-journal-schedule]');
  return { inner, firstTop, sched, dday: box('[data-journal-dday]'), tasks: box('[data-journal-tasks]'), done: box('[data-journal-done-day]'), fill: box('[data-journal-fill]'), mats: box('[data-journal-materials]'), forget: box('[data-journal-forget-end]'), docW: document.documentElement.scrollWidth, vw: innerWidth };
});

for (const [width, height] of FOLD) for (const day of DAYS) {
  test(`폴드 ${width} ${day}: 카드 맨 위 빈 띠 없음 · 잊지 말기는 맨 아래 두 칸 폭 · 두 칸 줄마다 균형`, async ({ page }) => {
    const errors = await open(page, width, height, day);
    const m = await measure(page);
    expect(m.docW).toBeLessThanOrEqual(m.vw);
    // ① 빈 띠 없음: 카드 안 첫 줄은 다가오는 일(있으면) 또는 일정·오늘 한 일이고, 카드 안쪽 위끝에 바로 붙는다.
    expect(m.firstTop - m.inner.top).toBeLessThanOrEqual(1);
    const top = m.dday || m.sched;
    expect(Math.abs(top.y - m.firstTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.done.y - m.sched.y)).toBeLessThanOrEqual(2);
    // ② 잊지 말기: 모든 칸 아래, 두 칸 폭 전체.
    const lowest = Math.max(m.tasks.bottom, m.done.bottom, m.fill.bottom, m.mats ? m.mats.bottom : 0);
    expect(m.forget.y).toBeGreaterThanOrEqual(lowest - 1);
    expect(Math.abs(m.forget.x - m.inner.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.forget.right - m.inner.right)).toBeLessThanOrEqual(1);
    // ③ 두 칸 균형: 사진·읽을 글은 왼쪽(일정 x), 재료는 오른쪽(오늘 한 일 x), 둘은 같은 줄이고 위 두 칸이 끝난 뒤 시작한다.
    expect(Math.abs(m.fill.x - m.sched.x)).toBeLessThanOrEqual(1);
    expect(m.fill.y).toBeGreaterThanOrEqual(Math.max(m.tasks.bottom, m.done.bottom) - 1);
    expect(m.mats).not.toBeNull();
    expect(Math.abs(m.mats.x - m.done.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.mats.y - m.fill.y)).toBeLessThanOrEqual(2);
    // 두 칸 폭은 같다(5:5).
    expect(Math.abs(m.sched.w - m.done.w)).toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
  });
}

for (const [width, height] of OTHER) for (const day of DAYS) {
  test(`폴드 밖 ${width} ${day}: 잊지 말기 입구는 홈 내용 맨 아래 전체 폭(지금 그대로)`, async ({ page }) => {
    const errors = await open(page, width, height, day);
    const m = await measure(page);
    expect(m.docW).toBeLessThanOrEqual(m.vw);
    expect(m.firstTop - m.inner.top).toBeLessThanOrEqual(1);
    const lowest = Math.max(m.tasks.bottom, m.done.bottom, m.fill.bottom, m.mats ? m.mats.bottom : 0);
    expect(m.forget.y).toBeGreaterThanOrEqual(lowest - 1);
    expect(Math.abs(m.forget.x - m.inner.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.forget.right - m.inner.right)).toBeLessThanOrEqual(1);
    // 사진·재료는 한 단으로 오늘 한 일 아래(폰) / 전체 폭(PC) — 지금 배치 그대로.
    expect(Math.abs(m.fill.x - m.done.x)).toBeLessThanOrEqual(1);
    expect(m.fill.y).toBeGreaterThanOrEqual(m.done.bottom - 1);
    expect(errors).toEqual([]);
  });
}
