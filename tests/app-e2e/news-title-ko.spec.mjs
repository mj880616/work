import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
// V91-TT1(사용자 12/08 "제목 부터 한국어로 번역해서 보여줘야 호기심이 감. 영어 모름"): 외국어 글은 목록에서 처음부터 한국어 제목(title_ko —
// 서버가 수집 때 Google 번역으로 채움). 아직 번역이 없으면 원문 제목(lang 표시). 글 보기 머리는 한국어 제목 + 원문 제목 한 줄 작게(회색).
// 서버는 흉내, 글은 모두 가짜.
const E2 = 'd9100000-0000-4000-8000-000000000002';
const item = (page, id) => page.locator(`#newsRoot [data-nc-item="${id}"]`);
const nd = page => page.locator('#nowDetail .nd');

for (const width of [412, 1280]) {
  test(`외국어 글 제목 ${width}: 목록은 한국어 제목 먼저, 번역 전 글은 원문(lang), 글 보기 머리 원문 제목 한 줄 작게`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await start(page, width);
    const e1 = server.items.find(i => i.id === 'e1');
    server.items.push({ ...e1, id: E2, url: 'https://example.org/en2', title: 'A fake story without Korean title', title_ko: null, translated_at: null, created_at: '2026-10-05T03:05:00Z', published_at: '2026-10-05T02:55:00Z' });
    await openNews(page, width);
    // 번역된 글: 목록 줄 제목은 한국어, 원문 언어 표시 없음.
    const t1 = item(page, 'e1').locator('.nw-title');
    await expect(t1).toHaveText('가짜 외국 기사');
    await expect(t1).not.toHaveAttribute('lang', /.+/);
    // 아직 번역 없는 글: 원문 그대로 + lang="en"(읽기 프로그램·글꼴).
    const t2 = item(page, E2).locator('.nw-title');
    await expect(t2).toHaveText('A fake story without Korean title');
    await expect(t2).toHaveAttribute('lang', 'en');
    // 글 보기 머리: 한국어 제목 + 원문 제목 한 줄(제목보다 작고 흐린 글자).
    await item(page, 'e1').locator('.now-open').click();
    const d = nd(page);
    await expect(d.locator('.nd-title')).toHaveText('가짜 외국 기사');
    const orig = d.locator('.nd-orig');
    await expect(orig).toHaveText('A fake foreign story');
    await expect(orig).toHaveAttribute('lang', 'en');
    const look = await d.evaluate(el => {
      const t = getComputedStyle(el.querySelector('.nd-title')), o = getComputedStyle(el.querySelector('.nd-orig'));
      return { tSize: parseFloat(t.fontSize), oSize: parseFloat(o.fontSize), tColor: t.color, oColor: o.color };
    });
    expect(look.oSize).toBeLessThan(look.tSize);
    expect(look.oColor).not.toBe(look.tColor);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
