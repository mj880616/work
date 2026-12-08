import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
import { mediaPicker } from './helpers/media-picker.mjs';
// V92-MD4 (요청 #3861 "동그라미 없애줘 / 사회운동 묶음이랑 사회운동 차이? 합쳐줘"): 읽을 거리 [매체 ▾] 창.
// ① 중분류·매체 줄에 색 동그라미가 없다 ② 묶음 이름은 '사회운동 전체'·'언론 전체' ③ 중분류는 자기 묶음 줄 아래에 모여 있다(화면 위치) ④ 안쪽 스크롤 없음 유지. 매체·묶음은 가짜.
const REGIONS = ['domestic', 'opinion', 'tech', 'football', 'life', 'culture', 'history', 'foreign'];
const catalog = REGIONS.flatMap(r => [1, 2].map(i => ({ key: `news-fake-${r}-${i}`, name: `가짜 ${r} ${i}`, region: r, lang: 'ko' })));
const MOVE = ['labor', 'party', 'movement', 'foreign'];

for (const width of [412, 1280]) {
  test(`매체 고르기 ${width}: 동그라미 없음 · 묶음 이름 · 묶음별로 모여 있음`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await start(page, width);
    server.catalog = catalog;
    for (const c of catalog) server.sources.set(c.key, { source_key: c.key, enabled: true, last_ok_at: '2026-10-06T00:07:00Z', last_error: null });
    await openNews(page, width);
    await page.locator('.sf-tools [data-nw-media]').click();
    const pick = mediaPicker(page);
    await expect(pick).toBeVisible();
    await expect(pick.locator('.lu-move-dot, .ui-color-dot')).toHaveCount(0);
    const left = pick.locator('.lu-move-left');
    const names = await left.locator('.lu-move-name').allInnerTexts();
    expect(names.slice(0, 2)).toEqual(['전체 글', '사회운동 전체']);
    expect(names).toContain('언론 전체');
    expect(names.join('|')).not.toMatch(/묶음/);
    // 화면 위치: 전체 글 → 사회운동 전체 → (사회운동 중분류) → 언론 전체 → (언론 중분류), 세로로 한 줄씩 겹침 없이.
    const box = async id => (await left.locator(`[data-lu-move-pane="${id}"], [data-lu-move-folder="${id}"]`).first().boundingBox());
    const mv = await box('t:movement'), me = await box('t:media'), all = await box('t:all');
    expect(all.y).toBeLessThan(mv.y);
    expect(mv.y).toBeLessThan(me.y);
    for (const r of REGIONS) {
      const b = await box('r:' + r);
      expect(b.y, `${r}은 언론 전체 아래`).toBeGreaterThan(me.y);
    }
    // 사회운동 중분류는 이 시험 서버에 단체가 없어 없을 수 있다 — 있으면 사회운동 전체와 언론 전체 사이에 있어야 한다.
    for (const g of MOVE) {
      const l = left.locator(`[data-lu-move-pane="g:${g}"]`);
      if (await l.count()) { const b = await l.boundingBox(); expect(b.y).toBeGreaterThan(mv.y); expect(b.y).toBeLessThan(me.y); }
    }
    // 같은 줄에 두 묶음이 섞이지 않는다(왼쪽 모든 줄의 위쪽 자리가 서로 다름 = 한 줄씩 세로 목록).
    const xs = new Set(await left.locator('.lu-move-item').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top))));
    expect(xs.size).toBe(await left.locator('.lu-move-item').count());
    // 안쪽 스크롤 없음 유지(#3850).
    for (const l of [left, pick.locator('.lu-move-right')]) expect(await l.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    expect(errors).toEqual([]);
  });
}
