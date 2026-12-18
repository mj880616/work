import { test, expect } from '@playwright/test';
import { phonePhotosFixture, openPhotos, ANDROID } from './helpers/phone-photos-fixture.mjs';
// GESTURE-꾹끌기고르기(2026-11-29 사용자 "꾹 눌러서 아래로 스와이프 하면 드래그 여러개 선택을 기대했는데 앱 새로고침으로 동작해서 당황함.
// 꾹 누른 뒤 손을 땠다가 드래그해야 정상 작동함 지금은"):
// 원인(코드로 확인): 화면 맨 위에서 손가락을 대면 웹이 앱 껍데기에 'pull:on'을 보내고, 껍데기(SwipeRefreshLayout)는 손가락이 아래로
// touchSlop만 내려가도 '당기기'로 가져간다(ShellRules.pullBlocked는 움직일 때마다 pull:on만 본다). 꾹 누른 뒤 끄는 손가락도 아래로 가니
// 당겨서 새로고침이 됐다. 브라우저 합성 터치에는 껍데기가 없어 보이지 않으므로, 이 시험은 앱 다리(가짜)에 간 글로 본다.
// 고침: 꾹 누른 손가락(HOLD_PX 안에서 HOLD_MS)은 'pull:off'(phone-pull-refresh.js — 모든 화면 한 곳).
test.use({ hasTouch: true, isMobile: true, userAgent: ANDROID });

async function finger(page, cdp, pts, holdMs = 0) {
  await page.evaluate(() => { window.__photoSent.length = 0; });
  const [a, ...rest] = pts;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a[0], y: a[1] }] });
  if (holdMs) await page.waitForTimeout(holdMs);
  for (const p of rest) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p[0], y: p[1] }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
  return page.evaluate(() => window.__photoSent.filter(m => m.startsWith('pull:')));
}
const line = (a, b, n = 12) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);

test('폰 앱 사진 412: 맨 위 칸 꾹 누름 → 떼지 않고 아래로 끌면 pull:off·지나간 칸 골라짐, 꾹 누르지 않고 당기면 pull:on 그대로', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 412, height: 860 });
  const { state } = await phonePhotosFixture(page, { app: true });
  await openPhotos(page, 412);
  const cells = page.locator('#photosView [data-photos-open]:visible');
  await expect.poll(() => cells.count()).toBeGreaterThanOrEqual(4);
  await expect.poll(() => page.evaluate(() => window.__KPTU_PULL_REFRESH__ === true)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  const cdp = await page.context().newCDPSession(page);
  // MENU125: [사진]은 [파일] 칸 하위 줄이라 폰에서 하단바 바로 위에 전환 줄이 뜬다 — 그 줄에 가린 칸은 손가락이 닿지 못하니 끌 곳(끝 칸)은 줄 위에 온전히 보이는 칸까지로 본다.
  const dockTop = await page.evaluate(() => { const el = document.querySelector('#photosView [data-menu-sub-tabs]'), r = el?.getBoundingClientRect(); return r && r.height ? r.top : innerHeight; });
  // 고르기가 시작되면 그 전환 줄 바로 위에 아래 줄([공유]·[삭제] …, .photos-act)이 하나 더 서므로, 가운데가 그 줄 자리까지 가리지 않는 칸만 센다.
  const ACT_ROW = 52;
  const boxes = (await cells.evaluateAll(list => list.map(el => { const r = el.getBoundingClientRect(); return {x: r.x, y: r.y, width: r.width, height: r.height}; }))).filter(r => r.y + r.height / 2 < dockTop - ACT_ROW);
  const first = boxes[0], last = boxes.at(-1);
  const a = [first.x + first.width / 2, first.y + first.height / 2], b = [last.x + last.width / 2, last.y + last.height / 2];
  expect(b[1], '끝 칸이 첫 칸보다 아래(아래로 끄는 손가락)').toBeGreaterThan(a[1] + 20);

  // ① 꾹 누르지 않고 맨 위에서 아래로 당기기: 앱에는 pull:on만(새로고침은 앱 몫 그대로), 고르기 없음.
  let pull = await finger(page, cdp, line(a, [a[0], a[1] + 240]));
  expect(pull).toEqual(['pull:on']);
  await expect(page.locator('#photosView [data-photos-sel]')).toBeHidden();

  // ② 맨 위 칸 꾹 누름(0.6초) → 떼지 않고 끝 칸까지 끌기: 앱에는 pull:on 뒤 pull:off(껍데기가 가져가지 않음), 지나간 칸이 모두 골라짐.
  await page.evaluate(() => window.scrollTo(0, 0));
  pull = await finger(page, cdp, line(a, b), 650);
  expect(pull, '꾹 누른 손가락은 당기기가 아니다').toEqual(['pull:on', 'pull:off']);
  const n = boxes.length;
  await expect(page.locator('#photosView [data-photos-sel-count]')).toHaveText(`${n}개 선택됨`);
  expect(state.errors).toEqual([]);
});
