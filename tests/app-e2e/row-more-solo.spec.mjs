import { appOrigin } from './helpers/test-origin.mjs';
import { test, expect } from '@playwright/test';
// MNU2(요청 3791번, 재발 방지 점검표 RC1-08·MN3): 항목이 늘 1개뿐인 ⋯는 두지 않는다 — 공용 rowMore(row-more.js)는 solo: true를 준 ⋯의 항목이 하나면
// ⋯(<details>) 대신 그 항목을 줄 끝 작은 글자 단추로 바로 그린다(원래 항목의 data-*·읽기 이름·꺼짐 그대로, [삭제]·[빼기]는 메뉴와 같은 경고색).
// solo를 안 준 ⋯(항목이 1~2개로 바뀌는 줄·다른 칸과 나란한 줄 끝 ⋯)와 항목이 둘 이상인 ⋯는 ⋯ 메뉴 그대로. 주간 보고의 기억 [삭제]·거절 [풀기]·내 양식 [다른 모양 선택]이 이 한 곳을 지난다.
const url = `${appOrigin}/tests/app-e2e/row-more-solo-fixture.html`;
const color = l => l.evaluate(el => getComputedStyle(el).color);
for (const [label, width, touch] of [['PC 1280', 1280, false], ['폰 412', 412, true]]) {
  test.describe(`${label}`, () => {
    test.use({ hasTouch: touch, isMobile: touch });
    test('solo 항목 1개 = 줄 끝 글자 단추(⋯ 없음), solo 아님·둘 이상 = ⋯ 메뉴', async ({ page }) => {
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.setViewportSize({ width, height: 700 });
      await page.goto(url);
      for (const id of ['one-danger', 'one-plain', 'one-off']) {
        await expect(page.locator(`#${id} details.row-more, #${id} summary`), `${id}에 ⋯가 없다`).toHaveCount(0);
        await expect(page.locator(`#${id} button.row-act.row-more-solo`)).toHaveCount(1);
      }
      await expect(page.locator('#one-menu details.row-more > summary'), 'solo를 안 준 1개짜리는 ⋯ 그대로').toHaveCount(1);
      await expect(page.locator('#two details.row-more > summary')).toHaveCount(1);
      await expect(page.locator('#two button.row-more-solo')).toHaveCount(0);
      // 원래 항목의 글자·data·읽기 이름 그대로.
      const del = page.locator('#one-danger [data-fixture-delete]');
      await expect(del).toHaveText('삭제');
      await expect(del).toHaveAttribute('aria-label', '기억 삭제: 가상 줄 하나');
      await expect(page.locator('#one-plain [data-fixture-release]')).toHaveAttribute('aria-label', '가상 줄 둘 메뉴');
      await expect(page.locator('#one-off [data-fixture-hide]')).toBeDisabled();
      // RC1-06: [삭제]·[빼기]는 메뉴 안 [삭제]와 같은 경고색, 보통 항목은 경고색이 아니다.
      await page.locator('#two summary').click();
      const menuDanger = await color(page.locator('#two .row-more-menu button.row-more-danger'));
      expect(await color(del)).toBe(menuDanger);
      expect(await color(page.locator('#one-plain [data-fixture-release]'))).not.toBe(menuDanger);
      // 누르면 그 줄 처리(onClick)가 바로 돈다 — 메뉴를 한 번 여는 단계가 없다.
      await page.locator('#one-plain [data-fixture-release]').click();
      expect(await page.evaluate(() => window.__clicks)).toEqual(['release']);
      // 줄 끝 단추는 폰에서도 누르는 범위가 작지 않다(row-act ::after 44px 범위), 가로로 넘치지 않는다.
      const box = await del.boundingBox();
      expect(box.height).toBeLessThanOrEqual(24);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    });
  });
}
