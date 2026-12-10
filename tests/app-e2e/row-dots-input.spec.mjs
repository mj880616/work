// S73-137 UI-PC줄⋯없앰(사용자 2026-12-01 "그냥 pc에선 우클릭하면 되니깐 없애든지" → CC 제안 "ㄱ", 기준표 C11):
// 기준은 폭이 아니라 입력 방식(공용 판정 app/input-kind.mjs). 마우스 기기(PC 1280 마우스)는 줄 끝 ⋯를 그리지 않고, 그 줄 우클릭·Shift+F10이
// ⋯와 같은 메뉴를 연다. 손가락 기기(폰 412·펼친 폴드 884)는 ⋯ 그대로(눌러 열기는 row-more-press.spec.mjs).
// 같은 항목: 같은 폭(884)에서 마우스 우클릭 메뉴와 손가락 ⋯ 메뉴의 항목 글자가 같다.
// 화면 표는 helpers/row-menu-screens.mjs SCREENS의 rowOnly 화면(①: 업무 자료·파일). 다음 화면은 그 표에 rowOnly를 더한다.
import { test, expect } from '@playwright/test';
import { SCREENS, MENUS } from './helpers/row-menu-screens.mjs';
import { holdTouch, SEL_BAR_MENU } from './helpers/finger.mjs';

const ROW_ONLY = SCREENS.filter(([, , opt]) => opt?.rowOnly);
// 지금 열린 메뉴 상자의 항목 글자(보이는 단추만, 아이콘·키 글자 빼고 이름만).
const menuItems = page => page.locator(MENUS).filter({ visible: true }).first().evaluate(box =>
  [...box.querySelectorAll('button')].filter(b => b.checkVisibility()).map(b => (b.querySelector('span:not(.lu-menu-key)')?.textContent ?? b.textContent).replace(/\s+/g, ' ').trim()).filter(Boolean));
const menuShown = page => expect.poll(() => page.locator(MENUS).filter({ visible: true }).count(), { message: '메뉴가 열림' }).toBeGreaterThan(0);
const firstRow = async (page, { root, row }) => {
  const r = page.locator(`${root} ${row}`).filter({ visible: true }).first();
  await expect(r).toBeVisible(); // 따로 스크롤하지 않는다 — 뒤의 click·tap이 스스로 옮기고, 다시 그려진 줄을 다시 찾는다(helpers/finger.mjs와 같은 까닭)
  return r;
};
// 브라우저 기본 메뉴가 막혔는지(앱 메뉴가 맡음) 보려고 마지막 contextmenu의 defaultPrevented를 적는다.
const watchContext = page => page.evaluate(() => { window.__ctxPrevented = null; window.addEventListener('contextmenu', e => { window.__ctxPrevented = e.defaultPrevented; }); });

for (const [name, open] of ROW_ONLY) test.describe(`${name} PC 1280 마우스`, () => {
  test.use({ hasTouch: false, isMobile: false });
  test('줄 ⋯가 없고, 우클릭·Shift+F10이 그 줄 메뉴를 연다', async ({ page }) => {
    const screen = await open(page, 1280);
    const row = await firstRow(page, screen);
    expect(await page.locator(`${screen.root} ${screen.pick}`).count(), '마우스 기기에는 줄 ⋯가 없다(숨김이 아니라 없음)').toBe(0);
    await watchContext(page);
    await row.click({ button: 'right', position: { x: 12, y: 8 } });
    await menuShown(page);
    expect(await page.evaluate(() => window.__ctxPrevented), '브라우저 기본 메뉴 대신 앱 메뉴').toBe(true);
    expect((await menuItems(page)).length).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(page.locator(MENUS).filter({ visible: true })).toHaveCount(0);
    // 키보드: 줄에 초점을 두고 Shift+F10 = 같은 메뉴(초점 받은 줄 자리에).
    await page.locator(`${screen.root} ${screen.focus}`).filter({ visible: true }).first().focus();
    await page.keyboard.press('Shift+F10');
    await menuShown(page);
    expect(screen.errors).toEqual([]);
  });
});

// 펼친 폴드 884(마우스 없음): 넓은 화면이라 줄 ⋯ 없음. 꾹 누르기 = 메뉴인 줄(holdMenu, PCM2)은 꾹 눌러 메뉴,
// 꾹 누르기 = 고르기인 줄(PCM3, 2026-12-09 사용자 결정 대안 ①)은 꾹 눌러 고른 뒤 고르기 막대 [메뉴] = 그 줄 우클릭 메뉴(같은 항목·같은 순서).
// 마우스 쪽은 같은 폭에서 그 줄 우클릭(고르기가 메뉴를 바꾸는 줄은 Ctrl+클릭으로 같은 상태를 만든 뒤).
for (const [name, open] of ROW_ONLY) test(`${name} 폴드 884 손가락: ⋯ 없음 · 메뉴 = 마우스 우클릭 메뉴`, async ({ browser }) => {
  const touchCtx = await browser.newContext({ hasTouch: true, isMobile: false, viewport: { width: 884, height: 900 } });
  const mouseCtx = await browser.newContext({ hasTouch: false, isMobile: false, viewport: { width: 884, height: 900 } });
  try {
    const tp = await touchCtx.newPage(), ts = await open(tp, 884);
    const trow = await firstRow(tp, ts);
    expect(await tp.locator(`${ts.root} ${ts.pick}`).count(), '넓은 화면은 손가락 기기도 줄 ⋯ 없음').toBe(0);
    await holdTouch(trow);
    if (!ts.holdMenu) {
      const barMenu = tp.locator(SEL_BAR_MENU).filter({ visible: true });
      await expect(barMenu, '꾹 눌러 고르면 고르기 막대에 [메뉴]').toHaveCount(1);
      await expect(tp.locator(MENUS).filter({ visible: true }), '꾹 누르기는 고르기(메뉴는 아직)').toHaveCount(0);
      await barMenu.tap();
    }
    await menuShown(tp);
    const byFinger = await menuItems(tp);
    expect(byFinger.length).toBeGreaterThan(0);
    const mp = await mouseCtx.newPage(), ms = await open(mp, 884);
    const row = await firstRow(mp, ms);
    expect(await mp.locator(`${ms.root} ${ms.pick}`).count()).toBe(0);
    // 같은 상태(그 줄 하나 고름)에서 우클릭: Ctrl+클릭으로 고르는 줄(자료 줄·폴더 머리)은 골라 두고, 나무 폴더 줄(파일·업무 자료 왼쪽 나무 —
    // 폴더 머리 줄(summary) — Ctrl+클릭이 고르기가 아니거나 펼침을 바꿈)은 고르지 않은 채 우클릭(그 줄 메뉴는 고르기와 상관없이 같다).
    if (!ms.holdMenu && !(await row.evaluate(el => el.matches('summary,.ft-row')))) await row.click({ modifiers: ['ControlOrMeta'], position: { x: 12, y: 8 } });
    await (await firstRow(mp, ms)).click({ button: 'right', position: { x: 12, y: 8 } });
    await menuShown(mp);
    const byRight = await menuItems(mp);
    expect(byFinger, '손가락 메뉴 = 우클릭 메뉴(같은 항목·같은 순서)').toEqual(byRight);
    expect([...ts.errors, ...ms.errors]).toEqual([]);
  } finally {
    await touchCtx.close(); await mouseCtx.close();
  }
});
