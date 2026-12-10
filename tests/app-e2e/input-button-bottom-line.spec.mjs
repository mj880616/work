// HOME-저장줄맞춤(2026-12-09 사용자 요청: PC 홈 '오늘 한 일' 입력칸과 [저장]의 아래 선이 미세하게 안 맞음).
// 원인(사실): 배치 좌표의 아래 끝은 같았다(차이 0px). 공용 채운 단추(.primary, base-ui.css)의 1px 테두리가 투명이라,
// 배율이 소수(PC 140%·폴드 2.625)일 때 단추 바탕의 아래 끝이 옆 입력칸의 테두리 선보다 1 화면점 위에서 흐려져 어긋나 보였다.
// 고침: 공용 .primary 테두리를 바탕과 같은 색으로(한 곳). 단추·입력칸 높이는 그대로.
// 같은 종류 전수: '입력칸 + 옆 채운 단추' 한 줄 — 홈 일지 한 줄 [저장], 노트(바구니)·할 일 빠른 입력 [추가].
// AL2(2026-12-10, 요청 #3900 다시): 글을 쓰는 동안(초점) 입력칸 바깥에 옅은 3px 초점 띠가 그려져 칸의 보이는 아래 끝이 [저장]보다 3px 낮았다.
// 고침: 공용 초점 둘레(base-ui.css input:focus, --ds-focus-ring)를 칸 안쪽에. 시험: 초점·3줄로 늘어난 상태에서도 같은 선, 칸 바깥에 초점 띠 없음.
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { expectSameBottomLine } from './helpers/bottom-line.mjs';

const SIZES = [
  { name: 'PC 1280 (140%)', width: 1280, height: 900, dpr: 1.4 },
  { name: 'PC 1440 (125%)', width: 1440, height: 900, dpr: 1.25 },
  { name: 'PC 1920 (140%)', width: 1920, height: 1000, dpr: 1.4 },
  { name: '폴드 884 (2.5)', width: 884, height: 900, dpr: 2.5 },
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
      // 쓰는 중(초점)·3줄로 늘어난 뒤에도 같은 선. 초점 띠는 칸 안쪽(바깥 그림자 없음)이라 보이는 아래 끝이 내려가지 않는다.
      await page.locator('#homeView [data-journal-line]').evaluate(el => { el.style.marginTop = ''; });
      await input.focus();
      await expectSameBottomLine(page, input, save, `${size.name} 초점`);
      await input.fill('첫 줄\n둘째 줄\n셋째 줄');
      await expect.poll(() => input.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(60);
      await expectSameBottomLine(page, input, save, `${size.name} 초점·3줄`);
      const ring = await input.evaluate(el => getComputedStyle(el).boxShadow);
      expect(ring === 'none' || /inset/.test(ring), `초점 띠는 칸 안쪽: ${ring}`).toBe(true);
      const h = await save.evaluate(el => [el.getBoundingClientRect().height, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kptu-control-height'))]);
      expect(h[0]).toBeCloseTo(h[1], 1);
    });
  });
}
