// V88-UI2 (A안): PC 노트 편집 줄은 위쪽 가는 선 하나만(아래 선·단추 테두리 없음). 게시 줄 합치기는 note-publish.spec.mjs가 지킨다.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;

test.use({viewport: {width: 1280, height: 800}});

test('PC 편집 줄: 아래 선 없음, 위쪽 선은 하나(위에 제목 칸이 없을 때), 단추 테두리 없음', async ({page}) => {
  await page.goto(url);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  const bar = page.locator('.ed-bar').first();
  const w = await bar.evaluate(el => {
    const cs = getComputedStyle(el);
    return {top: cs.borderTopWidth, bottom: cs.borderBottomWidth, first: !el.parentElement.classList.contains('ed-stick') || el.matches(':first-child')};
  });
  expect(w.bottom).toBe('0px');
  if (w.first) expect(w.top).toBe('1px');
  for (const b of await page.locator('.ed-bar .ed-tools > button:visible').all()) {
    const bw = await b.evaluate(el => ['Top', 'Right', 'Bottom', 'Left'].map(s => {
      const cs = getComputedStyle(el); return /rgba\(\d+, \d+, \d+, 0\)|transparent/.test(cs[`border${s}Color`]) ? 0 : parseFloat(cs[`border${s}Width`]);
    }));
    expect(bw, await b.textContent()).toEqual([0, 0, 0, 0]);
  }
});

test('화면을 열 때 편집 줄 단추 개수가 바뀌지 않는다', async ({page}) => {
  await page.goto(url);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  const count = () => page.locator('.ed-bar .ed-tools > button').count();
  const first = await count();
  await page.waitForTimeout(400);
  expect(await count()).toBe(first);
});
