// S73-136 줄메뉴먹통(사용자 2026-12-01 "업무자료에서 파일 옆 ... 눌러도 반응 없음"): 목록·나무 줄 끝 ⋯(⋮)는 사람 손처럼 눌러도(누르는 사이 1~2px 흔들림,
// 0.1초 남짓 누름) 그 메뉴가 열려야 한다. 원인(사실): 공용 눌림 규칙(ui-standard.css)의 :active가 누른 ⋯의 바깥 단추류(자료 줄 role=button,
// 폴더 머리 summary)에도 걸려 넓은 줄 전체가 .94배로 작아졌다 — 줄 끝 ⋯가 마우스 밑에서 수십 px 빠져나가 손을 뗀 자리가 ⋯ 밖이 되고 클릭이 ⋯에 가지 않았다.
// 화면 표 방식: ⋯가 있는 목록·나무 화면이 생기면 SCREENS에 한 줄 더한다(open(page, width) → {errors, root, pick?}).
// 브리핑 룸 자료 줄은 ⋯가 없다(S63-08 — 폰 왼쪽 밀기·PC 우클릭 메뉴)라 표에 없다.
// 검사 두 가지(PC 1280 마우스 — 마우스 기기에서 ⋯ 없는 화면은 폴드 884 손가락 · 폰 412 손가락): ① 누르는 동안 ⋯가 제자리(처음 가운데 점이 계속 그 ⋯ 위) ② 떼면 메뉴가 열림(⋯ aria-expanded 또는 메뉴 상자) · 화면 오류 없음.
// 가짜 서버만. 사진: ROW_MORE_SHOTS 폴더가 있으면 화면마다 메뉴가 열린 모습을 남긴다.
import { test, expect } from '@playwright/test';
import { SCREENS, MENUS } from './helpers/row-menu-screens.mjs';

const SHOTS = process.env.ROW_MORE_SHOTS || '';



// 화면 안 보이는 ⋯(⋮) 하나를 고른다: pick이 있으면 그것, 없으면 글자가 ⋯·⋮인 단추.
async function moreButton(page, { root, pick }) {
  const sel = `${root} ${pick || ':is(button,summary,[role="button"])'}`;
  await expect(page.locator(sel).filter({ visible: true }).first()).toBeVisible();
  // 화면이 막 다시 그려지는 중이면 한 번 더 본다(그 순간 크기 0인 줄을 '없음'으로 보지 않게).
  const find = () => page.locator(sel).evaluateAll((xs, plain) => xs.findIndex(x => {
    const r = x.getBoundingClientRect();
    if (!r.width || !r.height || !x.checkVisibility()) return false;
    return !plain || ['\u22EF', '\u22EE'].includes(x.textContent.trim());
  }), !pick);
  await expect.poll(find, { message: '⋯ 단추가 있다' }).toBeGreaterThanOrEqual(0);
  const i = await find();
  const b = page.locator(sel).nth(i);
  await b.scrollIntoViewIfNeeded();
  return b;
}
// 누르는 동안 처음 가운데 점이 여전히 그 ⋯ 위인지(바깥 줄이 작아져 ⋯가 빠져나가지 않는지).
const stillUnder = (b, x, y) => b.evaluate((el, [px, py]) => { const hit = document.elementFromPoint(px, py); return !!hit && (hit === el || el.contains(hit)); }, [x, y]);
// 사람 손처럼: 내려놓고 1~2px 흔들리며 0.12초 누른 뒤 뗀다(마우스) · 손가락은 닿고 1px 움직였다 뗀다.
async function press(page, b, touch) {
  const box = await b.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (!touch) {
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 2, y + 1, { steps: 3 });
    await page.waitForTimeout(120);
    const under = await stillUnder(b, x, y);
    await page.mouse.up();
    return under;
  }
  const cdp = await page.context().newCDPSession(page);
  const pt = (dx = 0) => [{ x: x + dx, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt() });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(1) });
  await page.waitForTimeout(120);
  const under = await stillUnder(b, x, y);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  return under;
}

// S73-137 UI-PC줄⋯없앰: 마우스 기기에서 ⋯를 그리지 않는 화면(rowOnly)은 PC 1280 마우스 대신 펼친 폴드 884 손가락으로 ⋯를 누른다
// (PC 마우스 쪽은 row-dots-input.spec.mjs — ⋯ 없음·우클릭·Shift+F10).
// PCM2: holdMenu 화면은 넓은 화면에 ⋯가 없다(꾹 누르기 = 메뉴, pcm2-hold-menu.spec.mjs) — ⋯는 폰 412만.
// PCM3: rowOnly 화면은 펼친 폴드(마우스 없음)에도 ⋯가 없다(꾹 눌러 고른 뒤 고르기 막대 [메뉴] — row-dots-input.spec.mjs·pcm3-bar-menu.spec.mjs) — ⋯는 폰 412만.
for (const [name, open, opt = {}] of SCREENS) for (const width of opt.holdMenu || opt.rowOnly ? [412] : [1280, 412]) test.describe(`${name} ${width}`, () => {
  const touch = width <= 760 || !!opt.rowOnly;
  test.use({ hasTouch: touch, isMobile: false });
  test(`⋯를 사람 손처럼 눌러도 제자리에 있고 메뉴가 열린다`, async ({ page }) => {
    const screen = await open(page, width);
    const b = await moreButton(page, screen);
    const under = await press(page, b, touch);
    expect(under, '누르는 동안 ⋯가 손 밑에 그대로').toBe(true);
    await expect.poll(async () => (await b.getAttribute('aria-expanded')) === 'true' || (await page.locator(MENUS).filter({ visible: true }).count()) > 0, { message: '메뉴가 열림' }).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${width}-${name.replace(/[^\p{L}\p{N}]+/gu, '-')}.png` });
    expect(screen.errors).toEqual([]);
  });
});
