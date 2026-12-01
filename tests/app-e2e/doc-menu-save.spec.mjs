import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
import { pickNowGroup } from './helpers/now-tabs.mjs';
// S73-138(2026-12-01 사용자 결정 "저장도 저기 넣어줘 ... 안에"): 읽을 거리 글 보기 원문 ⋯ 안에 [저장]·[공유].
// - 차례: [모두 선택][복사][저장][공유][원문 다시 가져오기][수정] — 줄 ⋯와 같이 [저장] 다음 [공유].
// - [저장] = 아래 줄 저장 칩과 같은 서버 저장(app_reading_keep). 저장한 글이면 그 자리가 [삭제](이름표 '저장한 글에서 삭제', ui-words.md '저장' 행).
// - 새로고침 뒤 다시 열어도 [삭제] 그대로(서버 값). 서버는 흉내, 글·주소는 모두 예시.
const nd = page => page.locator('#outsideRoot [data-now-detail] .nd');
const menu = page => page.locator('#ndObMenu');
const keeps = server => server.calls.filter(c => c.what === 'reading_keep').map(c => c.body.p_on);
async function openFirst(page) {
  const first = page.locator('#outsideRoot [data-nc-item]').first();
  await expect(first).toBeVisible();
  await first.click({ position: { x: 60, y: 12 } });
  await expect(nd(page).locator('.ds-doc-top')).toBeVisible();
  await expect(nd(page).locator('[data-nd-ob-more]').first()).toBeVisible();
}
async function openMenu(page) {
  await nd(page).locator('[data-nd-ob-more]').first().click();
  await expect(menu(page)).toBeVisible();
}

for (const width of [412, 1280]) {
  test(`읽을 거리 글 보기 ${width}: ⋯ 안 [저장]·[공유], [저장] → 서버 저장 → 다시 열어도 [삭제]`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await start(page, width);
    await openNews(page, width);
    await openFirst(page);
    await openMenu(page);
    const names = await menu(page).locator('button').allTextContents();
    expect(names.slice(names.indexOf('복사'), names.indexOf('복사') + 3)).toEqual(['복사', '저장', '공유']);
    await menu(page).getByRole('button', { name: '저장', exact: true }).click();
    await expect(menu(page)).toBeHidden();
    await expect.poll(() => keeps(server)).toEqual([true]);
    // 아래 줄 저장 칩도 같은 상태(한 상태 주인).
    await expect(nd(page).locator('[data-nd-act="star"]')).toHaveAttribute('aria-pressed', 'true');
    await openMenu(page);
    await expect(menu(page).getByRole('button', { name: '저장', exact: true })).toHaveCount(0);
    await expect(menu(page).getByRole('button', { name: '저장한 글에서 삭제' })).toHaveText('삭제');
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();

    // 새로고침 → 다시 열어도 저장된 그대로(서버 값).
    await page.reload();
    await expect(page.locator('#outsideView')).toBeVisible();
    await pickNowGroup(page, 'media');
    await openFirst(page);
    await openMenu(page);
    await expect(menu(page).getByRole('button', { name: '저장한 글에서 삭제' })).toBeVisible();
    // [삭제] = 저장한 글에서 빼기(같은 서버 함수, 끄기).
    await menu(page).getByRole('button', { name: '저장한 글에서 삭제' }).click();
    await expect.poll(() => keeps(server)).toEqual([true, false]);
    await expect(nd(page).locator('[data-nd-act="star"]')).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
