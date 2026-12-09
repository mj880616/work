// HOME-저장줄맞춤(2026-12-09 사용자 요청: PC 홈 '오늘 한 일' 입력칸과 [저장]의 아래 선이 미세하게 안 맞음).
// 원인(사실): 배치 좌표의 아래 끝은 같았다(차이 0px). 공용 채운 단추(.primary, base-ui.css)의 1px 테두리가 투명이라,
// 배율이 소수(PC 140%·폴드 2.625)일 때 단추 바탕의 아래 끝이 옆 입력칸의 테두리 선보다 1 화면점 위에서 흐려져 어긋나 보였다.
// 고침: 공용 .primary 테두리를 바탕과 같은 색으로(한 곳). 단추·입력칸 높이는 그대로.
// 같은 종류 전수: '입력칸 + 옆 채운 단추' 한 줄 — 홈 일지 한 줄 [저장], 노트(바구니)·할 일 빠른 입력 [추가].
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { expectSameBottomLine } from './helpers/bottom-line.mjs';

const SIZES = [
  { name: 'PC 1280 (140%)', width: 1280, height: 900, dpr: 1.4 },
  { name: 'PC 1920 (140%)', width: 1920, height: 1000, dpr: 1.4 },
  { name: '폰 412 (2.625)', width: 412, height: 900, dpr: 2.625 },
];

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ deviceScaleFactor: size.dpr, viewport: { width: size.width, height: size.height } });

    test('홈 오늘 한 일: 입력칸 아래 선과 [저장] 아래 끝이 같은 선, 단추 높이는 기준값 그대로', async ({ page }) => {
      await openHome(page);
      const input = page.locator('#homeView #journalLineInput'), save = page.locator('#homeView [data-journal-save]');
      await expect(input).toBeVisible();
      await expect(save).toBeVisible();
      // 화면 위 소수 자리를 바꿔 가며(배율이 소수면 줄마다 반올림이 달라진다) 모두 같은 선이어야 한다.
      for (const offset of [0, 0.3, 0.5, 0.7]) {
        await page.locator('#homeView [data-journal-line]').evaluate((el, o) => { el.style.marginTop = `${o}px`; }, offset);
        await expectSameBottomLine(page, input, save, `${size.name} +${offset}px`);
      }
      const h = await save.evaluate(el => [el.getBoundingClientRect().height, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kptu-control-height'))]);
      expect(h[0]).toBeCloseTo(h[1], 1);
    });
  });
}
