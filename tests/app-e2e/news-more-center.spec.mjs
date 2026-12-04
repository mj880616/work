import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
// READ-더보기가운데(12/04): 읽을 거리(언론) 글 목록 맨 아래 [더 보기]는 가로 가운데 — 폰 412·PC 1280.
// 목록 칸이 세로 정렬 칸이 아니라 align-self가 먹지 않아 왼쪽에 붙었다(고치기 전 main에서 이 시험이 실패). 글은 모두 가짜.
// 서버 흉내는 개수 제한을 따르지 않고 다 돌려주므로, 한 쪽(40개)보다 많이 넣으면 [더 보기]가 나온다.
const more = page => page.locator('#newsRoot [data-nc-more-items]');
for (const width of [412, 1280]) {
  test(`읽을 거리 목록 ${width}: 맨 아래 [더 보기]는 목록 칸 가로 가운데`, async ({ page }) => {
    const { errors, server } = await start(page, width);
    const base = server.items.find(i => i.id === 'c1');
    for (let n = 0; n < 45; n++) server.items.push({ ...base, id: `m${n}`, url: `https://example.org/m${n}`, title: `가짜 기사 ${n}` });
    await openNews(page, width);
    await expect(more(page)).toHaveCount(1);
    // 목록이 다시 그려지면 단추가 새로 바뀌므로, 재는 순간마다 새로 찾아 한 번에 잰다(자리 잡힐 때까지 기다림).
    const geo = () => page.evaluate(() => {
      const el = document.querySelector('#newsRoot [data-nc-more-items]'), list = document.querySelector('#newsRoot [data-nc-list]');
      if (!el || !list) return null;
      const r = el.getBoundingClientRect(), p = list.getBoundingClientRect();
      return { left: r.left - p.left, right: p.right - r.right, width: r.width, listWidth: p.width };
    });
    await expect.poll(async () => { const g = await geo(); return !!g && g.width < g.listWidth && Math.abs(g.left - g.right) <= 1; }, { message: '[더 보기] 가로 가운데' }).toBe(true);
    expect(errors).toEqual([]);
  });
}
