// S73-123 BRIEF-칸너비(사용자 요청 "브리핑룸 여기도 폭조절 가능하게해줘", PC [파일] › 브리핑 룸 — 이름이 '…'로 잘리고 오른쪽은 비어 있음):
// ① 목록 머리 칸(이름·넣은 날·크기) 오른쪽 금을 끌면 그 칸 너비가 바뀌고, 서버(view_prefs.col_widths.brief)에 기억돼 다시 열어도 그대로 — [파일] 목록과 같은 공용 부품(col-resize.js).
//    금 두 번 누르기 = 글자 길이에 맞춤, 키보드 ←/→ 8px·Home 기본.
// ② 이름 칸 기본은 남는 자리 전부: 머리 칸과 줄 칸 자리가 같고, 줄마다 상태(받기·못 만듦) 폭이 달라도 이름·날짜 칸 자리가 흔들리지 않는다.
//    오른쪽에 연 브리핑이 없으면 목록이 두 칸 폭을 다 쓴다(오른쪽 빈 곳 없음).
// ③ 열 때 저장된 너비로 한 번에 그린다(처음 보이는 순간부터 저장 너비). 폰 412는 머리 줄·손잡이 없이 두 줄 그대로, 옆으로 넘치지 않음.
// 서버는 흉내(기기 저장 없음). 자료 이름은 모두 예시.
import { test, expect } from '@playwright/test';
import { D, openBriefRoom } from './helpers/brief-room-server.mjs';

const view = page => page.locator('#briefView');
const list = page => view(page).locator('[data-br-list]');
const head = page => list(page).locator('.br-fhead');
const grip = (page, key) => head(page).locator(`[data-col-grip="${key}"]`);
const headCell = (page, key) => grip(page, key).locator('xpath=..');
const cellWidth = async (page, key) => (await headCell(page, key).boundingBox()).width;
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const reopen = async page => {
  await page.reload();
  await page.waitForFunction(() => window.KPTURouter?.go);
  await page.evaluate(() => window.KPTURouter.go('brief'));
  await expect(view(page).locator('.br-row')).toHaveCount(3);
};
// 머리 칸과 각 줄 칸의 왼쪽 자리(그림 · 이름 · 넣은 날 · 크기 · 종류)
const columnLefts = page => page.evaluate(() => {
  const v = document.querySelector('#briefView [data-br-list]');
  const xs = el => [...el.children].filter(c => getComputedStyle(c).display !== 'none' && !c.matches('.fx-sub,.br-pick')).map(c => Math.round(c.getBoundingClientRect().left));
  return { head: xs(v.querySelector('.br-fhead')), rows: [...v.querySelectorAll('.br-rows>.br-row')].map(xs) };
});

async function dragBy(page, key, dx) {
  const g = await grip(page, key).boundingBox(), y = g.y + g.height / 2, x = g.x + g.width / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 }); await page.mouse.move(x + dx, y, { steps: 4 }); await page.mouse.up();
  await settle(page);
}

test('PC 1280: 이름 칸 금 끌기 → 너비 바뀜·서버 기억·다시 열어도 유지, 두 번 누르기 맞춤, 키보드 ←/→·Home', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1280, height: 860 });
  const { prefs: server } = await openBriefRoom(page);
  await expect(head(page).locator('[data-col-grip]')).toHaveCount(3); // 이름·넣은 날·크기 오른쪽 금([파일]과 같음)
  await expect(grip(page, 'name')).toHaveAttribute('role', 'separator');
  await settle(page);
  const stored = () => server.value?.col_widths?.brief ?? null;
  expect(stored()).toBeNull();

  // 이름 칸 금을 왼쪽으로 90px → 이름 칸이 90px 좁아지고(맞춤 길이와 다른 값), 서버에 PC 값으로.
  const before = await cellWidth(page, 'name');
  await dragBy(page, 'name', -90);
  expect(Math.abs((await cellWidth(page, 'name')) - (before - 90))).toBeLessThan(3);
  await expect.poll(() => Math.abs((stored()?.name ?? 0) - (before - 90))).toBeLessThan(3);
  const dragged = stored().name;
  await head(page).hover();
  await page.screenshot({ path: 'docs/design/screens/s73-123/pc-1280-dragged.png', fullPage: false });
  // 줄 칸도 머리 칸과 같은 자리
  const lefts = await columnLefts(page);
  for (const r of lefts.rows) expect(r).toEqual(lefts.head);
  // 끈 손짓이 정렬로 번지지 않음(이름 오름 그대로)
  await expect(list(page).locator('.br-row .fx-name')).toHaveText(['가 예시 계획', '나 예시 공문', '예시 연구 보고서']);

  // 다시 열어도 그대로(같은 서버 값), 처음 보이는 순간부터(열 때 한 번에 최종 모양).
  await reopen(page);
  await expect.poll(() => page.evaluate(() => document.querySelector('#briefView [data-br-list]').style.getPropertyValue('--br-w-name'))).toBe(`${dragged}px`);
  await expect.poll(async () => Math.abs((await cellWidth(page, 'name')) - dragged)).toBeLessThan(3);

  // 두 번 누르기 = 글자 길이에 맞춤(저장됨, 40~800).
  const g = await grip(page, 'name').boundingBox();
  await page.mouse.dblclick(g.x + g.width / 2, g.y + g.height / 2); await settle(page);
  await expect.poll(() => stored()?.name).not.toBe(dragged);
  expect(stored().name).toBeGreaterThanOrEqual(40); expect(stored().name).toBeLessThanOrEqual(800);

  // 키보드: 넣은 날 금에 초점 → → 8px 넓힘, ← 되돌림, Home = 기본(서버 값 지움).
  await grip(page, 'day').focus();
  const w0 = await cellWidth(page, 'day');
  await page.keyboard.press('ArrowRight'); await settle(page);
  expect(Math.abs((await cellWidth(page, 'day')) - (w0 + 8))).toBeLessThan(2);
  await expect.poll(() => stored()?.day).toBeGreaterThan(w0);
  await page.keyboard.press('ArrowLeft'); await settle(page);
  expect(Math.abs((await cellWidth(page, 'day')) - w0)).toBeLessThan(2);
  await page.keyboard.press('Home'); await settle(page);
  await expect.poll(() => stored()?.day ?? null).toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('PC 1280: 이름 칸 기본 = 남는 자리 전부 · 못 만든 줄도 머리 칸과 같은 자리 · 연 브리핑 없으면 목록이 두 칸 폭', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openBriefRoom(page, { status: 'failed' });
  await page.screenshot({ path: 'docs/design/screens/s73-123/pc-1280-failed.png', fullPage: false });
  await expect(view(page).locator('[data-br-detail]')).toBeHidden();
  const wrap = await view(page).locator('.br-wrap').boundingBox(), lb = await list(page).boundingBox();
  expect(Math.abs(lb.width - wrap.width)).toBeLessThan(2); // 오른쪽 칸 자리를 비워 두지 않는다
  // 이름 칸이 남는 자리를 다 쓴다: 머리 줄 맨 끝 칸(종류)의 오른쪽 = 목록 오른쪽.
  const hb = await head(page).boundingBox(), last = await head(page).locator('[role=columnheader]').last().boundingBox();
  expect(Math.abs((last.x + last.width) - (hb.x + hb.width))).toBeLessThanOrEqual(12); // 머리 줄 안쪽 여백(8px)·틈 만큼
  // 이름이 잘리지 않는다(넓은 자리).
  for (const n of await list(page).locator('.br-row .fx-name').all()) expect(await n.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
  // 상태(못 만듦 + 다시 만들기)는 이름 칸 안 끝 — 줄 칸 자리 = 머리 칸 자리.
  await expect(list(page).locator('.br-row .fx-nm .br-retry')).toHaveCount(3);
  const lefts = await columnLefts(page);
  for (const r of lefts.rows) expect(r).toEqual(lefts.head);
  await expect(view(page).locator('.split-resize-handle:visible')).toHaveCount(0);
});

test('폰 412: 머리 줄·손잡이 없음, 두 줄(이름 / 날짜·크기·종류)과 오른쪽 상태 그대로, 옆으로 넘치지 않음', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 900 });
  await openBriefRoom(page, { status: 'failed' });
  await page.screenshot({ path: 'docs/design/screens/s73-123/phone-412-failed.png', fullPage: false });
  await expect(head(page)).toHaveCount(0);
  await expect(list(page).locator('[data-col-grip]')).toHaveCount(0);
  const r = list(page).locator(`.br-row[data-br-open="${D(2)}"]`);
  const name = await r.locator('.fx-name').boundingBox(), sub = await r.locator('.fx-sub').boundingBox(), st = await r.locator('.br-st-retry').boundingBox();
  expect(sub.y).toBeGreaterThan(name.y + name.height - 2); // 두 줄
  expect(st.x).toBeGreaterThanOrEqual(name.x + name.width - 1); // 상태는 이름 오른쪽 칸
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
