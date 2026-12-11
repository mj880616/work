import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
import { finger, holdTouch } from './helpers/finger.mjs';
// V93-MD7 (요청 #3908, 사용자 결정 2026-12-09 "ㅇㅇ" — 글 보기 ⋯ [매체 삭제](#3897)를 읽을 거리 목록 줄 메뉴에도):
// 목록 줄 우클릭·Shift+F10(공용 줄 메뉴 row-menu.js, now-row-acts.js bindNowRows 한 곳) 맨 끝 경고색 [매체 삭제] → 확인 창(매체 이름 한 줄) → [삭제]
// → 글 보기 ⋯·[매체 ▾] 창과 같은 서버 요청(끔 저장 1건, 지우기 0건) → 알림 [되돌리기]로 다시 켬. 매체 없는 글·꺼진 매체 글은 항목 자체가 없다.
// V93-MD8(사용자 결정 2026-12-09 "폰 목록 줄에는 넣지 않는다"): 손가락 꾹 누르기 줄 메뉴(PCM2)에는 [매체 삭제]가 없다 — 메뉴 항목을 고르는 한 곳
// (now-row-acts.js menuItems(item, via))이 여는 길을 받아 'mouse'(우클릭·Shift+F10)에만 넣는다. 밀기 칸은 세 칸 기준 S70-65 그대로. 폰의 길은 글 보기 ⋯(news-detail-media-remove.spec.mjs).
// 서버는 흉내(helpers/news-server.mjs), 매체·글은 가짜.
const item = (page, id) => page.locator(`#newsRoot [data-nc-item="${id}"]`);
const menu = page => page.locator('#rowMenu');
const patches = (server, from) => server.calls.slice(from).filter(c => c.what === 'app_outside_sources' && c.method === 'PATCH');
// 줄 메뉴를 열고 항목 이름을 읽는다. 연 직후와 잠시 뒤가 같아야 한다(열 때 한 번에 최종 모양 — 늦게 항목이 붙거나 빠지지 않음).
async function names(page) {
  await expect(menu(page)).toBeVisible();
  const first = await menu(page).locator('button').allTextContents();
  await page.waitForTimeout(400);
  expect(await menu(page).locator('button').allTextContents()).toEqual(first);
  return first;
}
async function rightClick(page, id) {
  const row = item(page, id);
  await expect(row).toBeVisible();
  await row.click({ button: 'right', position: { x: 60, y: 12 } });
  return names(page);
}

test('목록 줄 우클릭 [매체 삭제] 1280: 맨 끝 경고색 → 확인 → 끔 1건 → 줄 메뉴에서 빠짐 → [되돌리기]', async ({ page }) => {
  test.setTimeout(90000);
  const { errors, server } = await start(page, 1280);
  server.items.find(i => i.id === 'c1').source_key = 'news-fake-a';
  await openNews(page, 1280);

  const list = await rightClick(page, 'c1');
  expect(list.at(-1)).toBe('매체 삭제');
  expect(list.filter(n => n === '매체 삭제')).toHaveLength(1);
  const btn = menu(page).getByRole('button', { name: '매체 삭제' });
  await expect(btn).toHaveClass(/row-menu-last/);
  // 위험 동작: 글자만 경고색(공용 row-menu-last) — 계산된 글자색이 위험 색 토큰과 같다.
  const ink = await btn.evaluate(el => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--kptu-danger)';
    el.parentElement.appendChild(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return { fg: getComputedStyle(el).color, want };
  });
  expect(ink.fg).toBe(ink.want);

  const before = server.calls.length;
  await btn.click();
  const ask = page.locator('.kptu-ask');
  await expect(ask).toBeVisible();
  await expect(ask.locator('.kptu-ask-text')).toHaveText("'가짜노동신문' 매체를 목록에서 삭제할까요?");
  await ask.getByRole('button', { name: '삭제' }).click();
  await expect.poll(() => patches(server, before).length).toBe(1);
  const [call] = patches(server, before);
  // 글 보기 ⋯ [매체 삭제](#3897)·[매체 ▾] 창(#3866)과 같은 서버 길·같은 내용.
  expect(call.query).toBe('?workspace_id=eq.w&source_key=eq.news-fake-a&select=source_key,enabled,last_ok_at,last_error');
  expect(call.body.enabled).toBe(false);
  expect(server.calls.slice(before).filter(c => c.method === 'DELETE')).toEqual([]);
  await expect(page.locator('#kptuNotice')).toContainText('매체 1곳 삭제함');

  // 받은 글은 그대로 — 줄이 남아 있고, 다시 열면 [매체 삭제]가 없다.
  expect(await rightClick(page, 'c1')).not.toContain('매체 삭제');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();

  // 표준 R2: 알림 [되돌리기] = 다시 켬(같은 서버 길). 다시 열면 같은 항목.
  await page.locator('#kptuNotice .kptu-notice-undo').click();
  // 화면 쪽 매체 표가 다시 켜진 표시 = '되돌렸어요' 알림(서버 답을 받아 화면 표를 고친 뒤 띄운다). 가짜 서버 값은 요청이 닿을 때 이미 바뀌어,
  // 그것만 보고 줄 메뉴를 열면 화면 갱신보다 앞서 [매체 삭제]가 아직 빠진 메뉴를 읽는다(main #13141에서 남, #4132 — 글 보기 쪽 #3925와 같은 경우).
  await expect(page.locator('#kptuNotice')).toContainText('되돌렸어요');
  expect(server.sources.get('news-fake-a').enabled).toBe(true);
  expect(patches(server, before).length).toBe(2);
  expect(await rightClick(page, 'c1')).toEqual(list);
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('목록 줄 Shift+F10 [매체 삭제] 1280: 우클릭과 같은 메뉴 · 확인 [취소]면 서버 요청 없음', async ({ page }) => {
  test.setTimeout(90000);
  const { errors, server } = await start(page, 1280);
  server.items.find(i => i.id === 'c1').source_key = 'news-fake-a';
  await openNews(page, 1280);
  const byMouse = await rightClick(page, 'c1');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await item(page, 'c1').locator('.now-open').focus(); // 줄의 글 열기 단추에 초점(키보드로 줄에 가는 길)
  await page.keyboard.press('Shift+F10');
  expect(await names(page)).toEqual(byMouse);
  const before = server.calls.length;
  await menu(page).getByRole('button', { name: '매체 삭제' }).click();
  const ask = page.locator('.kptu-ask');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: '취소' }).click();
  await expect(ask).toBeHidden();
  expect(server.calls.slice(before).filter(c => c.method !== 'GET')).toEqual([]);
  expect(errors).toEqual([]);
});

test('목록 줄 우클릭 1280: 매체 없는 글·꺼진 매체 글은 [매체 삭제] 없음', async ({ page }) => {
  test.setTimeout(90000);
  const { errors, server } = await start(page, 1280);
  server.items.find(i => i.id === 'c1').source_key = null; // 매체 없는 글
  server.items.find(i => i.id === 'k1').source_key = 'news-fake-b'; // 매체 표에는 있으나 켜지 않은 매체
  await openNews(page, 1280);
  for (const id of ['c1', 'k1']) {
    const list = await rightClick(page, id);
    expect(list).not.toContain('매체 삭제');
    expect(list.length).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();
  }
  expect(server.calls.filter(c => c.what === 'app_outside_sources' && c.method !== 'GET')).toEqual([]);
  expect(errors).toEqual([]);
});

// 폰 412: 줄 밀기 칸은 세 칸 기준 그대로 — [매체 삭제]는 글 보기 ⋯가 길(#3897).
test('목록 줄 412: 밀기 칸은 [수정][저장][숨기기] 그대로', async ({ page }) => {
  test.setTimeout(90000);
  const { errors, server } = await start(page, 412);
  server.items.find(i => i.id === 'c1').source_key = 'news-fake-a';
  await openNews(page, 412);
  const row = item(page, 'c1');
  await expect(row).toBeVisible();
  await expect(async () => {
    await row.evaluate(el => {
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const fire = (type, cx) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: y }));
      fire('pointerdown', x); for (let i = 1; i <= 10; i++) fire('pointermove', x - 5 * i); fire('pointerup', x - 50);
    });
    const cells = page.locator('#newsRoot [data-row-swipe-act="end"]:not(.row-swipe-half)');
    expect(await cells.evaluateAll(els => els.map(e => e.getAttribute('aria-label')))).toEqual(['수정', '저장', '숨기기']);
  }).toPass({ timeout: 10000 });
  await expect(menu(page)).toBeHidden();
  expect(server.calls.filter(c => c.what === 'app_outside_sources' && c.method !== 'GET')).toEqual([]);
  expect(errors).toEqual([]);
});

// V93-MD8: 폰 412 손가락 꾹 누르기 = 우클릭과 같은 줄 메뉴(PCM2)지만 [매체 삭제]만 없다. 나머지 항목은 PC 우클릭 메뉴와 같은 차례.
test('목록 줄 412 꾹 누르기 메뉴: [매체 삭제] 없음 · 나머지는 1280 우클릭 메뉴와 같음', async ({ page }) => {
  test.setTimeout(90000);
  const pc = await start(page, 1280);
  pc.server.items.find(i => i.id === 'c1').source_key = 'news-fake-a';
  await openNews(page, 1280);
  const byMouse = await rightClick(page, 'c1');
  expect(byMouse.at(-1)).toBe('매체 삭제');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();

  const phone = await page.context().newPage();
  await finger(phone);
  const { errors, server } = await start(phone, 412);
  server.items.find(i => i.id === 'c1').source_key = 'news-fake-a';
  await openNews(phone, 412);
  await holdTouch(item(phone, 'c1'));
  const byFinger = await names(phone);
  expect(byFinger).not.toContain('매체 삭제');
  expect(byFinger).toEqual(byMouse.slice(0, -1));
  expect(server.calls.filter(c => c.what === 'app_outside_sources' && c.method !== 'GET')).toEqual([]);
  expect(errors).toEqual([]);
  expect(pc.errors).toEqual([]);
});
