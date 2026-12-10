import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
import { mediaPicker } from './helpers/media-picker.mjs';
// V92-MD3 (요청 #3848 "이거 굳이 스크롤 만들 필요 있나 화면 더 써서 다 한번에 보여줘"): 읽을 거리 [매체 ▾] 두 칸 창은 줄이 많아도 안쪽 칸마다 따로 스크롤하지 않는다.
// 폰(412): 위 묶음 칸·아래 매체 칸 모두 높이 제한 없이 줄을 다 보이고, 창은 하단 메뉴 위까지 쓴다(스크롤이 필요하면 창 전체 하나만).
// PC(1280): 두 칸 모양은 C안 그대로, 줄이 칸 높이에 잘리지 않는다. 매체·묶음은 모두 가짜.
const REGIONS = ['domestic', 'opinion', 'tech', 'football', 'life', 'culture', 'history', 'foreign'];
const catalog = REGIONS.flatMap(r => [1, 2, 3].map(i => ({ key: `news-fake-${r}-${i}`, name: `가짜 ${r} ${i}`, region: r, lang: 'ko' })));
const noInner = (loc) => loc.evaluate(el => el.scrollHeight <= el.clientHeight + 1);

for (const width of [412, 1280]) {
  test(`매체 고르기 ${width}: 두 칸 모두 안쪽 스크롤 없이 줄을 다 보인다`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await start(page, width);
    server.catalog = catalog;
    for (const c of catalog) server.sources.set(c.key, { source_key: c.key, enabled: true, last_ok_at: '2026-10-06T00:07:00Z', last_error: null });
    await openNews(page, width);
    await page.locator('.sf-tools [data-nw-media]').click();
    const pick = mediaPicker(page);
    await expect(pick).toBeVisible();
    const left = pick.locator('.lu-move-left'), right = pick.locator('.lu-move-right');
    await expect(left.locator('.lu-move-item')).toHaveCount(3 + REGIONS.length);
    expect(await noInner(left)).toBe(true);
    expect(await noInner(right)).toBe(true);
    // 마지막 묶음 줄이 칸 안에서 통째로 보인다(반쯤 잘리지 않음).
    const last = await left.locator('.lu-move-item').last().boundingBox(), box = await pick.boundingBox();
    expect(last.y + last.height).toBeLessThanOrEqual(box.y + box.height + 1);
    expect(last.y).toBeGreaterThanOrEqual(box.y);
    if (width <= 760) {
      // 창이 아래 막대 위까지 쓴다(뒤 목록이 비치는 빈 자리 없음), 하단바·아래 막대를 가리지 않는다.
      // RTB2: [읽기] 아래 막대(공용 전환 줄, --kptu-switch-dock)가 하단바 바로 위에 있어 창 아래 끝은 그 막대 위.
      const tabs = await page.locator('nav.mobile-tabs').boundingBox(), dock = await page.locator('[data-read-bar]:visible').boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(dock.y + 1);
      expect(box.y + box.height).toBeGreaterThanOrEqual(dock.y - 16);
      expect(dock.y + dock.height).toBeLessThanOrEqual(tabs.y + 1);
      // 두 칸 각각이 아니라 창 전체 하나만 스크롤한다(안쪽 칸 둘은 위에서 스크롤 없음 확인).
      const ov = await Promise.all([left, right].map(l => l.evaluate(el => getComputedStyle(el).overflowY)));
      expect(ov).not.toContain('auto');
      expect(ov).not.toContain('scroll');
    }
    // 묶음을 눌러도 창 크기가 그대로.
    await pick.locator('[data-lu-move-pane="r:foreign"]').click();
    expect((await pick.boundingBox()).height).toBe(box.height);
    expect(await noWide(page)).toBe(true);
    expect(errors).toEqual([]);
  });
}
const noWide = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
