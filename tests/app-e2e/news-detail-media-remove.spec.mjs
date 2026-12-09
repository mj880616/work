import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
// V93-MD6 (요청 #3895 "글을 읽다가 그 위에 메뉴에서 그 점점점 누르면은 매체 삭제가 나오고 거기서 삭제를 누르면은 그 해당 글 매체가 삭제되는 방식으로"):
// 읽을 거리 글 보기 원문 ⋯ 맨 끝 [매체 삭제](글자만 경고색) → 확인 창(매체 이름 한 줄) → [삭제] → [매체 ▾] 창 [매체 삭제]와 같은 서버 요청(끔 저장 1건, 지우기 0건)
// → 보던 글은 그대로 → 다시 열면 항목 없음 → 알림 [되돌리기]로 다시 켬. 매체 없는 글(손으로 넣은 글 등)은 항목 자체가 없다. 서버는 흉내, 매체·글은 가짜.
const nd = page => page.locator('#outsideRoot [data-now-detail] .nd');
const menu = page => page.locator('#ndObMenu');
const patches = (server, from) => server.calls.slice(from).filter(c => c.what === 'app_outside_sources' && c.method === 'PATCH');
async function openFirst(page) {
  const first = page.locator('#outsideRoot [data-nc-item]').first();
  await expect(first).toBeVisible();
  await first.click({ position: { x: 60, y: 12 } });
  await expect(nd(page).locator('.ds-doc-top')).toBeVisible();
  await expect(nd(page).locator('[data-nd-ob-more]').first()).toBeVisible();
}
// 메뉴를 열고 항목 이름을 읽는다. 연 직후와 잠시 뒤가 같아야 한다(열 때 한 번에 최종 모양 — 늦게 항목이 붙거나 빠지지 않음).
async function openMenu(page) {
  await nd(page).locator('[data-nd-ob-more]').first().click();
  await expect(menu(page)).toBeVisible();
  const first = await menu(page).locator('button').allTextContents();
  await page.waitForTimeout(400);
  expect(await menu(page).locator('button').allTextContents()).toEqual(first);
  return first;
}

for (const width of [412, 1280]) {
  test(`글 보기 ⋯ [매체 삭제] ${width}: 확인 → 끔 1건 → 글 그대로 → 항목 빠짐 → [되돌리기]`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await start(page, width);
    server.items.find(i => i.id === 'c1').source_key = 'news-fake-a';
    await openNews(page, width);
    await openFirst(page);
    const title = await nd(page).locator('.ds-doc-title, h1, h2').first().textContent();

    const names = await openMenu(page);
    expect(names.at(-1)).toBe('매체 삭제');
    expect(names.filter(n => n === '매체 삭제')).toHaveLength(1);
    const item = menu(page).getByRole('button', { name: '매체 삭제' });
    // 위험 동작: 글자만 경고색(공용 row-act.is-danger) — 계산된 글자색이 위험 색 토큰과 같다.
    const ink = await item.evaluate(el => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--kptu-danger)';
      el.parentElement.appendChild(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return { fg: getComputedStyle(el).color, want };
    });
    expect(ink.fg).toBe(ink.want);

    const before = server.calls.length;
    await item.click();
    const ask = page.locator('.kptu-ask');
    await expect(ask).toBeVisible();
    await expect(ask.locator('.kptu-ask-text')).toHaveText("'가짜노동신문' 매체를 목록에서 삭제할까요?");
    await ask.getByRole('button', { name: '삭제' }).click();
    await expect.poll(() => patches(server, before).length).toBe(1);
    const [call] = patches(server, before);
    expect(call.query).toBe('?workspace_id=eq.w&source_key=eq.news-fake-a&select=source_key,enabled,last_ok_at,last_error');
    expect(call.body.enabled).toBe(false);
    expect(server.calls.slice(before).filter(c => c.method === 'DELETE')).toEqual([]);
    await expect(page.locator('#kptuNotice')).toContainText('매체 1곳 삭제함');
    // 보던 글은 그대로.
    await expect(nd(page)).toBeVisible();
    expect(await nd(page).locator('.ds-doc-title, h1, h2').first().textContent()).toBe(title);

    // 표준 R2: 알림 [되돌리기] = 다시 켬(같은 서버 길).
    await page.locator('#kptuNotice .kptu-notice-undo').click();
    await expect.poll(() => server.sources.get('news-fake-a').enabled).toBe(true);
    expect(patches(server, before).length).toBe(2);
    // 화면 쪽 매체 표가 다시 켜진 표시 = '되돌렸어요' 알림(서버 답을 받아 화면 표를 고친 뒤 띄운다). 가짜 서버 값은 요청이 닿을 때 이미 바뀌어,
    // 그것만 보고 메뉴를 열면 화면 갱신보다 앞서 [매체 삭제]가 아직 빠진 메뉴를 읽는다(main 실행에서 한 번 남, #3925).
    await expect(page.locator('#kptuNotice')).toContainText('되돌렸어요');
    expect(await openMenu(page)).toEqual(names);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

// 지운 뒤 다시 열면 항목이 빠져 있고, 폰 뒤로가기는 이전 화면(목록) 하나.
test('글 보기 ⋯ [매체 삭제] 412: 지운 뒤 메뉴에 항목 없음 · 뒤로가기 한 번 = 목록', async ({ page }) => {
  test.setTimeout(90000);
  const { errors, server } = await start(page, 412);
  server.items.find(i => i.id === 'c1').source_key = 'news-fake-a';
  await openNews(page, 412);
  await openFirst(page);
  await openMenu(page);
  await menu(page).getByRole('button', { name: '매체 삭제' }).click();
  await page.locator('.kptu-ask').getByRole('button', { name: '삭제' }).click();
  await expect.poll(() => server.sources.get('news-fake-a').enabled).toBe(false);
  await expect(page.locator('.kptu-ask')).toBeHidden();
  // 화면 쪽 매체 표 갱신이 끝난 표시 = 알림(서버 답을 받은 뒤 화면 표를 고치고 나서 띄운다). 서버 값만 보고 메뉴를 열면 화면 갱신보다 앞설 수 있다(CI에서 한 번 남).
  await expect(page.locator('#kptuNotice')).toContainText('매체 1곳 삭제함');
  const names = await openMenu(page);
  expect(names).not.toContain('매체 삭제');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await expect(nd(page)).toBeVisible();
  await page.goBack();
  await expect(nd(page)).toBeHidden();
  await expect(page.locator('#outsideRoot [data-nc-item]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

// 매체 없는 글(매체 키 없음)·꺼진 매체 글은 항목을 그리지 않는다.
for (const width of [412, 1280]) {
  test(`글 보기 ⋯ ${width}: 매체 없는 글·꺼진 매체 글은 [매체 삭제] 없음`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await start(page, width);
    server.items.find(i => i.id === 'c1').source_key = null;
    await openNews(page, width);
    await openFirst(page);
    expect(await openMenu(page)).not.toContain('매체 삭제');
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();
    expect(server.calls.filter(c => c.what === 'app_outside_sources' && c.method !== 'GET')).toEqual([]);
    expect(errors).toEqual([]);
  });
}
test('글 보기 ⋯ 1280: 꺼진 매체 글은 [매체 삭제] 없음', async ({ page }) => {
  test.setTimeout(90000);
  const { errors, server } = await start(page, 1280);
  server.items.find(i => i.id === 'c1').source_key = 'news-fake-b'; // 매체 표에는 있으나 켜지 않은 매체
  await openNews(page, 1280);
  await openFirst(page);
  expect(await openMenu(page)).not.toContain('매체 삭제');
  expect(errors).toEqual([]);
});
