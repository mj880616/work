// S71-29 FORGET-머리한줄(사용자 결정 11/26 — 다른 화면처럼 한 줄로) → RADAR-AI없앰(2026-12-12 사용자 결정 "업무 쪽 잊지 말기 찾기 AI는 쓸모가 없어 없앤다"):
// 머리 줄에 있던 최신화(↻ = 잊지 말기 다시 찾기, 서버 ai-assist todo_radar)는 단추·상자째 없앴다.
// 지금 한 줄 = [W] 잊지 말기 · (빈 칸) · 찾기. 따로 된 둘째 줄은 그리지 않는다(숨김 아님). PC 틀은 맨 위 줄에 이 화면 단추가 없다.
// 화면을 열어도 todo_radar는 부르지 않는다. 서버는 흉내(openHome 기본: 후보 없음). 글·이름은 지어낸 것.
import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';

async function openForget(page, width) {
  await page.setViewportSize({width, height: 900});
  const radar = [];
  page.on('request', req => {
    if (!req.url().endsWith('/functions/v1/ai-assist') || req.method() !== 'POST') return;
    let body = null; try { body = req.postDataJSON(); } catch { body = null; }
    if (body?.kind === 'todo_radar') radar.push(body);
  });
  await openHome(page);
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  return {radar};
}
const box = loc => loc.evaluate(el => { const r = el.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, mid: r.y + r.height / 2}; });

for (const width of [344, 390, 690]) test(`폰·폴드 ${width}: 앱 머리 줄 한 줄 = [W] 잊지 말기 · 찾기, ↻ 없음, 따로 된 둘째 줄 없음`, async ({page}) => {
  const f = await openForget(page, width);
  const head = page.locator('#appView > .mobile-shell-header');
  // ↻(다시 찾기)와 그 상자는 어디에도 없다. 옛 둘째 줄도 그리지 않는다.
  await expect(page.locator('[data-sf-tools="forget"], [data-inbox-find], .forget-tools')).toHaveCount(0);
  await expect(page.locator('#basketView [data-forget-view-open], #basketView .forget-head, #basketView .basket-switch-row')).toHaveCount(0);
  const name = await box(head.locator('[data-mobile-view-name]')), h = await box(head);
  const search = await box(head.locator('[data-screen-find-slot] > :is(.sf-open, .gs-field):visible').first());
  // 한 줄 높이(머리 줄 44px 이하), 이름과 찾기가 같은 줄 가운데, 찾기는 이름 뒤.
  expect(h.h).toBeLessThanOrEqual(44);
  for (const b of [name, search]) { expect(Math.abs(b.mid - name.mid)).toBeLessThanOrEqual(3); expect(b.y).toBeGreaterThanOrEqual(h.y - 1); expect(b.bottom).toBeLessThanOrEqual(h.bottom + 1); }
  expect(search.x).toBeGreaterThan(name.right - 1);
  // 목록은 머리 줄 바로 아래(둘째 줄 자리 없음).
  const list = await box(page.locator('#basketView [data-forget-section]'));
  expect(list.y).toBeGreaterThanOrEqual(h.bottom);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // 폰 찾기를 펼쳐도 같은 한 줄(칸이 남은 폭을 쓴다).
  if (width < 600) {
    await head.locator('[data-screen-find-slot] .sf-open').click();
    const field = await box(head.locator('[data-screen-find-slot] .gs-field'));
    expect(field.w).toBeGreaterThan(120);
    expect(Math.abs(field.mid - h.mid)).toBeLessThanOrEqual(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.waitForTimeout(300);
  expect(f.radar).toEqual([]);
});

test('PC 1280: 맨 위 줄에 ↻ 없음 — 화면 안 첫 줄은 빈 띠 없이, 목록이 맨 위 줄 바로 아래', async ({page}) => {
  const f = await openForget(page, 1280);
  const top = page.locator('#appView > .app-topline');
  const line = page.locator('#basketView > .basket-head');
  await expect(page.locator('[data-sf-tools="forget"], [data-inbox-find], .forget-tools')).toHaveCount(0);
  await expect(page.locator('#basketView .forget-head, #basketView .basket-switch-row, #basketView [data-forget-view-open]')).toHaveCount(0);
  const t = await box(top);
  // 화면 안 첫 줄(.basket-head)은 높이가 없고(빈 띠 없음), 목록이 맨 위 줄 바로 아래에서 시작한다.
  expect((await box(line)).h).toBeLessThanOrEqual(1);
  const list = await box(page.locator('#basketView [data-forget-section]'));
  expect(list.y).toBeGreaterThanOrEqual(t.bottom - 1);
  await page.waitForTimeout(300);
  expect(f.radar).toEqual([]);
});
