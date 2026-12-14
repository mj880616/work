// HOME-저장줄맞춤(2026-12-09)에서 시작: 입력칸 아래 선과 옆 [저장]이 소수 배율에서 어긋나 보이던 문제.
// CAMPOS(요청 #4407, 2026-12-14 사용자 결정 시안 '가'): [저장]은 이제 옆이 아니라 칸 아래 줄이라 '아래 선 맞춤' 대상이 없다. 대신 같은 배율(소수 포함)에서
// 칸 안 오른쪽 아래 카메라가 칸 안에 온전히 들어가고(칸 테두리 위에 겹치지 않음), 글이 길어 칸이 늘어도 늘 칸 아래 끝에 붙어 있으며, [저장]이 그 아래 줄 오른쪽에 있는지 본다.
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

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

    test('홈 오늘 한 일: 카메라는 칸 안 오른쪽 아래, [저장]은 칸 아래 줄 오른쪽(칸이 늘어도 그대로)', async ({ page }) => {
      await openHome(page);
      const input = page.locator('#homeView #journalLineInput'), save = page.locator('#homeView [data-journal-save]'), cam = page.locator('#homeView [data-journal-add-photo]');
      await expect(input).toBeVisible();
      const check = async label => {
        const i = await input.boundingBox(), s = await save.boundingBox(), c = await cam.boundingBox();
        expect(c.x, label + ' 카메라 칸 안(왼쪽)').toBeGreaterThanOrEqual(i.x);
        expect(c.x + c.width, label + ' 카메라 칸 안(오른쪽)').toBeLessThanOrEqual(i.x + i.width + 0.5);
        expect(c.y + c.height, label + ' 카메라 칸 안(아래)').toBeLessThanOrEqual(i.y + i.height + 0.5);
        expect(i.y + i.height - (c.y + c.height), label + ' 카메라는 칸 아래 끝').toBeLessThanOrEqual(8);
        expect(s.y, label + ' [저장]은 칸 아래').toBeGreaterThanOrEqual(i.y + i.height - 0.5);
        expect(s.x + s.width, label + ' [저장] 오른쪽 끝').toBeGreaterThan(i.x + i.width - 16);
      };
      await check(size.name);
      await input.focus();
      await check(size.name + ' 초점');
      await input.fill('첫 줄\n둘째 줄\n셋째 줄');
      await expect.poll(() => input.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(60);
      await check(size.name + ' 3줄');
      const ring = await input.evaluate(el => getComputedStyle(el).boxShadow);
      expect(ring === 'none' || /inset/.test(ring), `초점 띠는 칸 안쪽: ${ring}`).toBe(true);
      const h = await save.evaluate(el => [el.getBoundingClientRect().height, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ds-compact-height'))]);
      expect(h[0]).toBeCloseTo(h[1], 1);
    });
  });
}
