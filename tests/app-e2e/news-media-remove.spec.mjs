import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
import { mediaPicker, openPane } from './helpers/media-picker.mjs';
import { clickView } from './helpers/shell-navigation.mjs';
// V93-MD5 (요청 #3862 "매체 수집을 아예 멈추는 기능도 … 골라서 멈출 수 있게 아예 목록에서 삭제"): 읽을 거리 [매체 ▾] 창.
// ① 창 아래 [매체 삭제] → 같은 창이 여러 개 고르기(켠 매체 한 줄 목록)로 열린다 ② 둘 고르고 [삭제 2개] → 확인 한 번 → 서버에 끔(enabled=false) 저장
// ③ 다시 열면 그 매체가 목록에서 빠져 있다 ④ ⋯ [언론 매체 켜고 끄기]에서 켜면(다시 받기) 창에 돌아온다. 매체는 가짜.
const catalog = [
  { key: 'news-fake-a', name: '가짜 가', region: 'domestic', lang: 'ko' },
  { key: 'news-fake-b', name: '가짜 나', region: 'domestic', lang: 'ko' },
  { key: 'news-fake-c', name: '가짜 다', region: 'domestic', lang: 'ko' },
];

for (const width of [412, 1280]) {
  test(`매체 삭제 ${width}: 고르기 → 삭제 → 목록에서 빠짐 → 켜고 끄기에서 다시 받기`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await start(page, width);
    server.catalog = catalog;
    for (const c of catalog) server.sources.set(c.key, { source_key: c.key, enabled: true, last_ok_at: '2026-10-06T00:07:00Z', last_error: null });
    await openNews(page, width);
    const pick = mediaPicker(page);
    const button = page.locator('.sf-tools [data-nw-media]');

    // ① [매체 삭제]
    await button.click();
    await expect(pick).toBeVisible();
    const act = pick.locator('[data-lu-move-act]');
    await expect(act).toHaveText('매체 삭제');
    // VF31: [매체 삭제]는 글자만 경고색 — 계산된 글자색이 위험 색 토큰(--kptu-danger)과 같아야 한다(창 단추 공통 규칙에 지면 안 됨).
    const actInk = await act.evaluate(el => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--kptu-danger)';
      el.parentElement.appendChild(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return { fg: getComputedStyle(el).color, want };
    });
    expect(actInk.want).not.toBe('');
    expect(actInk.fg).toBe(actInk.want);
    await act.click();
    const rows = pick.locator('.lu-move-item[aria-pressed]');
    await expect(rows).toHaveCount(3);
    await expect(pick.locator('.lu-move-name')).toHaveText(['언론 국내 › 가짜 가', '언론 국내 › 가짜 나', '언론 국내 › 가짜 다']);
    // 묶음 줄(전체 글·언론 국내 전체)은 고를 수 없다 — 매체 줄만.
    await expect(pick.locator('[data-lu-move-folder^="t:"], [data-lu-move-folder^="r:"], [data-lu-move-pane]')).toHaveCount(0);
    const done = pick.locator('[data-lu-move-done]');
    await expect(done).toBeDisabled();

    // ② 둘 고르기 → [삭제 2개] → 확인
    await pick.locator('[data-lu-move-folder="n:news-fake-a"]').click();
    await pick.locator('[data-lu-move-folder="n:news-fake-b"]').click();
    await expect(done).toHaveText('삭제 2개');
    // VF30: 경고 단추는 글자와 바탕이 달라야 보인다(밝은 창 위 흰 글자·투명 바탕 금지).
    const look = await done.evaluate(el => {
      const c = getComputedStyle(el), probe = document.createElement('span');
      probe.style.color = 'var(--kptu-danger)';
      el.parentElement.appendChild(probe);
      const danger = getComputedStyle(probe).color;
      probe.remove();
      return { fg: c.color, bg: c.backgroundColor, danger };
    });
    expect(look.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(look.fg).not.toBe(look.bg);
    expect(look.bg).toBe(look.danger);
    const before = server.calls.length;
    await done.click();
    const ask = page.locator('.kptu-ask');
    await expect(ask).toBeVisible();
    await expect(ask.locator('.kptu-ask-text')).toHaveText('매체 2곳을 목록에서 삭제할까요?');
    await ask.getByRole('button', { name: '삭제' }).click();
    await expect.poll(() => server.calls.slice(before).filter(c => c.what === 'app_outside_sources' && c.method === 'PATCH').map(c => c.query).sort())
      .toEqual(['?workspace_id=eq.w&source_key=eq.news-fake-a&select=source_key,enabled,last_ok_at,last_error', '?workspace_id=eq.w&source_key=eq.news-fake-b&select=source_key,enabled,last_ok_at,last_error']);
    for (const c of server.calls.slice(before).filter(c => c.what === 'app_outside_sources' && c.method === 'PATCH')) expect(c.body.enabled).toBe(false);
    expect(server.sources.get('news-fake-c').enabled).toBe(true);
    await expect(page.locator('#kptuNotice')).toContainText('매체 2곳 삭제함');
    // 이미 받은 글은 지우지 않는다(지우기 요청 없음).
    expect(server.calls.slice(before).filter(c => c.method === 'DELETE')).toEqual([]);

    // ③ 다시 열면 빠져 있다
    await button.click();
    await expect(pick).toBeVisible();
    await openPane(page, 'r:domestic');
    await expect(pick.locator('.lu-move-right .lu-move-name')).toHaveText(['「언론 국내」 전체 보기', '가짜 다']);
    await page.keyboard.press('Escape');
    await expect(pick).toBeHidden();

    // ④ 다시 받기: ⋯ → 언론 매체 켜고 끄기 → 켬
    await page.locator('.sf-tools [data-os-more]').click();
    await page.locator('#osMenu').getByRole('button', { name: '수집 설정…' }).click(); await page.locator('#osSetSheet').getByRole('button', { name: '언론 매체 켜고 끄기', exact: true }).click(); // MU2-5: 수집 설정 줄은 [수집 설정…] 하위 창 안
    const sw = page.locator('#newsRoot [data-nc-source="news-fake-a"]');
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await page.goBack();
    await button.click();
    await openPane(page, 'r:domestic');
    await expect(pick.locator('.lu-move-right .lu-move-name')).toHaveText(['「언론 국내」 전체 보기', '가짜 가', '가짜 다']);
    expect(errors).toEqual([]);
  });
}

// 표준 R2: 지운 직후 알림 [되돌리기] = 끈 매체를 다시 켬.
test('매체 삭제 412: 알림 [되돌리기]로 다시 받기', async ({ page }) => {
  test.setTimeout(90000);
  const { errors, server } = await start(page, 412);
  server.catalog = catalog;
  for (const c of catalog) server.sources.set(c.key, { source_key: c.key, enabled: true, last_ok_at: '2026-10-06T00:07:00Z', last_error: null });
  await openNews(page, 412);
  const pick = mediaPicker(page);
  await page.locator('.sf-tools [data-nw-media]').click();
  await pick.locator('[data-lu-move-act]').click();
  await pick.locator('[data-lu-move-folder="n:news-fake-c"]').click();
  await pick.locator('[data-lu-move-done]').click();
  await page.locator('.kptu-ask').getByRole('button', { name: '삭제' }).click();
  await expect.poll(() => server.sources.get('news-fake-c').enabled).toBe(false);
  await page.locator('#kptuNotice .kptu-notice-undo').click();
  await expect.poll(() => server.sources.get('news-fake-c').enabled).toBe(true);
  await page.locator('.sf-tools [data-nw-media]').click();
  await openPane(page, 'r:domestic');
  await expect(pick.locator('.lu-move-right .lu-move-name')).toHaveText(['「언론 국내」 전체 보기', '가짜 가', '가짜 나', '가짜 다']);
  expect(errors).toEqual([]);
});

// 매체 표가 창을 연 뒤에 도착해도 열린 창이 그 줄을 그린다(늦게 온 자료로 다시 그림 — 창은 그대로, 줄만 채움).
// CI spec-repeat에서 '창을 열었는데 묶음 줄이 없어 누를 수 없음'으로 한 번 실패한 경우(자료보다 창이 먼저)를 고정한다.
test('매체 창 1280: 매체 표가 늦게 와도 열린 창에 매체 줄이 채워진다', async ({ page }) => {
  test.setTimeout(90000);
  const { errors, server } = await start(page, 1280);
  server.catalog = catalog;
  for (const c of catalog) server.sources.set(c.key, { source_key: c.key, enabled: true, last_ok_at: '2026-10-06T00:07:00Z', last_error: null });
  let release;
  const gate = new Promise(r => { release = r; });
  await page.route(u => u.pathname === '/rest/v1/app_outside_sources' && u.searchParams.get('source_key') === 'like.news-*', async route => {
    if (route.request().method() === 'GET') await gate;
    await route.fallback();
  });
  await clickView(page, 'outside');
  await expect(page.locator('#outsideView')).toBeVisible();
  const pick = mediaPicker(page);
  await page.locator('.sf-tools [data-nw-media]').click();
  await expect(pick).toBeVisible();
  await expect(pick.locator('[data-lu-move-pane="r:domestic"]')).toHaveCount(0);
  release();
  await expect(pick).toBeVisible();
  await openPane(page, 'r:domestic');
  await expect(pick.locator('.lu-move-right .lu-move-name')).toHaveText(['「언론 국내」 전체 보기', '가짜 가', '가짜 나', '가짜 다']);
  expect(errors).toEqual([]);
});
