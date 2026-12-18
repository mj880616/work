import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
// FHM1(요청 #3949, 시안 docs/design/mockups/home-fold-forget-place.html 'B'): 폴드 펼침(600~1199px) 홈 [하루] 카드.
// ① 카드 맨 위에 빈 띠·반쪽 가로선이 없다 — '잊지 말기 ›' 입구가 빈 첫 줄(다가오는 일이 없는 날)로 올라가지 않는다.
// ② 잊지 말기 입구는 홈 내용 맨 아래 두 칸 폭 한 줄(NAV-잊지말기홈맨아래 '홈 내용 맨 아래').
// ③ 두 칸 균형(HOME-줄마다두칸, 재발 #3949): 보이는 칸을 읽는 순서대로 줄마다 두 칸씩 짝짓는다 — 줄 안 두 칸은 위끝이 같고, 짝 없는 마지막 칸은 전체 폭, 칸 수가 바뀌어도 그대로.
// 폰 412·PC 1280은 지금 배치 그대로(한 단 / PC 좌우 + 맨 아래 입구 전체 폭).
// HOME-오늘한장 TODAY-1(2026-12-12 사용자 결정 2): 잊지 말기 입구는 홈 맨 아래가 아니라 '오늘 한 장'(일정 칸 아래 줄들) 맨 끝.
//   폴드 두 단에서 '오늘 한 장'은 칸 목록(home-cells.mjs)에서 일정 다음 칸 — 첫 줄 [일정 | 오늘 한 장].
// 시계 2026-10-06(화) 10:00 KST(openHome), 가짜 서버·가짜 자료만 쓴다. 10-06 = 다가오는 일 있음, 10-07 = 없음(첫 줄 빔).
const FOLD = [[884, 1104], [690, 1000], [1024, 900], [1199, 900]];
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
  const kids = ['[data-journal-dday]', '.journal-schedule-body', '[data-journal-schedule]', '[data-journal-tasks]', '[data-journal-done-day]', '.journal-photos', '[data-journal-materials]', '[data-journal-forget-end]'];
  const firstTop = Math.min(...kids.map(box).filter(Boolean).map(b => b.y));
  const sched = box('.journal-schedule-body') || box('[data-journal-schedule]');
  return { inner, firstTop, sched, sheet: box('[data-today-sheet]'), head: box('[data-journal-schedule] .journal-schedule-head'), dday: box('[data-journal-dday]'), tasks: box('[data-journal-tasks]'), done: box('[data-journal-done-day]'), fill: box('.journal-photos'), mats: box('[data-journal-materials]'), forget: box('[data-journal-forget-end]'), docW: document.documentElement.scrollWidth, vw: innerWidth };
});

// 줄마다 두 칸 규칙(칸 목록이 늘거나 줄어도 성립): 칸 상자를 위끝(y)으로 묶어 — 줄은 한두 칸, 두 칸 줄은 왼쪽·오른쪽이 위끝이 같고 폭이 같으며,
// 한 칸 줄은 마지막 줄 하나뿐이고 안쪽 폭 전체를 쓴다. 두 칸 줄에서 한쪽만 비는 높이 차는 한도 안(내용이 짧은 쪽 아래 빈 곳 ≤ 220px).
// 칸이 셋 이상이면 오른쪽 칸도 둘 이상(왼쪽만 길게 쌓이고 오른쪽이 비는 모양 재발 방지).
const expectRows = async (page, inner) => {
  const cells = await page.evaluate(() => [...document.querySelectorAll('#journalRoot [data-journal-day] [data-cell-col]')].map(e => {
    const b = e.getBoundingClientRect(), kids = [...e.children].filter(k => k.getBoundingClientRect().height), last = kids.length ? Math.max(...kids.map(k => k.getBoundingClientRect().bottom)) : b.top;
    return { col: e.dataset.cellCol, x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom, blank: b.bottom - last };
  }).filter(c => c.w > 0 && c.h > 0));
  expect(cells.length).toBeGreaterThanOrEqual(3);
  const rows = [];
  for (const c of cells) { const r = rows.find(r => Math.abs(r[0].y - c.y) <= 2); if (r) r.push(c); else rows.push([c]); }
  rows.forEach((r, i) => {
    expect(r.length, `줄 ${i}`).toBeLessThanOrEqual(2);
    if (r.length === 2) {
      r.sort((a, b) => a.x - b.x);
      expect(r[0].col).toBe('1'); expect(r[1].col).toBe('2');
      expect(Math.abs(r[0].w - r[1].w)).toBeLessThanOrEqual(2);
      expect(Math.abs(r[0].bottom - r[1].bottom)).toBeLessThanOrEqual(2); // 줄 높이를 같이 맞춘다
      for (const c of r) expect(c.blank, `줄 ${i} 빈 곳`).toBeLessThanOrEqual(220);
    } else {
      expect(i, '한 칸 줄은 마지막 줄뿐').toBe(rows.length - 1);
      expect(r[0].col).toBe('solo');
      expect(Math.abs(r[0].x - inner.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(r[0].right - inner.right)).toBeLessThanOrEqual(1);
    }
  });
  if (cells.length >= 3) expect(cells.filter(c => c.col === '2').length).toBeGreaterThanOrEqual(Math.floor(cells.length / 2));
};

for (const [width, height] of FOLD) for (const day of DAYS) {
  test(`폴드 ${width} ${day}: 카드 맨 위 빈 띠 없음 · 잊지 말기는 왼쪽 칸 '오늘 한 장' 끝(일정 아래·할 일 위) · 두 칸 줄마다 균형`, async ({ page }) => {
    const errors = await open(page, width, height, day);
    const m = await measure(page);
    expect(m.docW).toBeLessThanOrEqual(m.vw);
    // ① 빈 띠 없음: 카드 안 첫 줄은 다가오는 일(있으면) 또는 일정·오늘 한 일이고, 카드 안쪽 위끝에 바로 붙는다.
    expect(m.firstTop - m.inner.top).toBeLessThanOrEqual(1);
    const top = m.dday || m.sched;
    expect(Math.abs(top.y - m.firstTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.sheet.y - m.sched.y)).toBeLessThanOrEqual(2); // 첫 줄은 [일정 | 오늘 한 장]
    // ② 잊지 말기: '오늘 한 장' 칸 맨 끝 줄(그 칸 안). 칸은 줄 높이를 옆 칸(일정)에 맞춰 늘어나므로 아래끝 대신 마지막 줄인지를 본다.
    expect(await page.locator('#journalRoot [data-journal-forget-end]').evaluate(el => el.matches('[data-today-sheet] > :last-child'))).toBe(true);
    expect(m.forget.y).toBeGreaterThanOrEqual(m.sheet.y - 1);
    expect(m.forget.bottom).toBeLessThanOrEqual(m.sheet.bottom + 1);
    expect(m.forget.x).toBeGreaterThanOrEqual(m.sheet.x - 1);
    expect(m.forget.right).toBeLessThanOrEqual(m.sheet.right + 1);
    // ③ 두 칸 균형: 보이는 칸 자리(data-cell-col)를 읽어 줄마다 두 칸 규칙을 확인한다. 칸 수가 바뀌어도(사진 칸을 빼 본 뒤) 같은 규칙이 성립한다.
    await expectRows(page, m.inner);
    await page.evaluate(async () => { document.querySelector('#journalRoot .journal-photos').hidden = true; (await import(location.origin + '/app/home-cells.mjs')).applyHomeCells(document.querySelector('#journalRoot [data-journal-day]')); });
    await expectRows(page, m.inner);
    expect(errors).toEqual([]);
  });
}

for (const [width, height] of OTHER) for (const day of DAYS) {
  test(`폴드 밖 ${width} ${day}: 잊지 말기 입구는 '오늘 한 장' 끝 — 일정 칸 아래, 할 일보다 앞`, async ({ page }) => {
    const errors = await open(page, width, height, day);
    const m = await measure(page);
    expect(m.docW).toBeLessThanOrEqual(m.vw);
    expect(m.firstTop - m.inner.top).toBeLessThanOrEqual(1);
    expect(m.sheet.y).toBeGreaterThanOrEqual(m.head.bottom - 1);
    expect(Math.abs(m.forget.bottom - m.sheet.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.forget.x - m.sheet.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.forget.right - m.sheet.right)).toBeLessThanOrEqual(1);
    // 폰은 한 단(할 일이 그 아래), PC는 왼쪽 칸(할 일은 오른쪽 칸).
    if (width < 761) expect(m.tasks.y).toBeGreaterThanOrEqual(m.forget.bottom - 1);
    else expect(m.sheet.right).toBeLessThanOrEqual(m.tasks.x + 1);
    // 사진·재료는 한 단으로 오늘 한 일 아래(폰) / 전체 폭(PC) — 지금 배치 그대로.
    expect(Math.abs(m.fill.x - m.done.x)).toBeLessThanOrEqual(1);
    expect(m.fill.y).toBeGreaterThanOrEqual(m.done.bottom - 1);
    expect(errors).toEqual([]);
  });
}
