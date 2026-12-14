// AL2(2026-12-10 사용자 "버튼 단추 색깔도 화면 색상에서 정한 색과 연동이 안 되는 듯", 요청 #3900).
// 사실: 주 단추([저장] 등)는 화면 색(data-theme)의 강조색은 따랐지만, 화면 색 창 아래 '버튼·탭 색'(view_prefs.pick_tone → html data-pick-tone)은
// 탭 고른 칸·▾ 상자에만 칠해지고 주 단추에는 안 칠해졌다. 고침: 주 단추 바탕·글자 토큰 한 곳(theme-tokens.css --ds-primary-fill*)이
// '버튼·탭 색'을 고르면 그 색을 따른다. 고르지 않으면(기본) 화면 색 강조색 그대로.
// 같은 종류 전수: '버튼·탭 색'을 고른 채 여러 화면을 돌며, 화면 색 강조색으로 칠해진 채 남은 단추가 없는지 본다(화면 표 SCREENS에 한 줄씩).
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

const SCREENS = ['home', 'tasks', 'basket', 'diary', 'library', 'calendar', 'reading', 'team', 'meetings', 'projects', 'files', 'photos', 'profile'];

const tokenColor = (page, name) => page.evaluate(n => {
  const probe = document.createElement('i'); probe.style.color = `var(${n})`; document.body.append(probe);
  const c = getComputedStyle(probe).color; probe.remove(); return c;
}, name);
const setTone = (page, tone) => page.evaluate(t => {
  const root = document.documentElement;
  if (t) root.setAttribute('data-pick-tone', t); else root.removeAttribute('data-pick-tone');
}, tone);

for (const [width, name] of [[1280, 'PC 1280'], [412, '폰 412']]) {
  // CAMPOS(요청 #4407, 2026-12-14 사용자 결정): 홈 [저장]은 칸 아래 줄의 테두리 없는 글자 단추라 바탕을 채우지 않는다(주 색 채움·'버튼·탭 색' 채움 모두 없음).
  // 글자는 화면 색 강조 글자색(--kptu-primary-ink)을 따른다. 글이 비면 흐리고, 글이 있으면 보통 진하기.
  test(`${name}: 홈 [저장]은 바탕 없는 글자 단추(화면 색 글자색), '버튼·탭 색'을 골라도 칠하지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openHome(page);
    const save = page.locator('#homeView [data-journal-save]');
    await expect(save).toBeVisible();
    await page.locator('#homeView #journalLineInput').fill('채운 글');
    for (const tone of [null, 'forest', 'sand']) {
      await setTone(page, tone);
      for (const theme of ['ink', 'navy']) {
        await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
        await expect(save).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(save).toHaveCSS('border-top-width', '0px');
        await expect(save).toHaveCSS('color', await tokenColor(page, '--kptu-primary-ink'));
      }
    }
  });
}

test("'버튼·탭 색'을 고르면 화면 색 강조색으로 칠해진 단추가 남지 않는다(화면 표 전수)", async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHome(page);
  await setTone(page, 'sand');
  const left = [];
  let painted = 0;
  for (const view of SCREENS) {
    await page.evaluate(v => window.KPTURouter.go(v), view);
    await page.waitForTimeout(800);
    const found = await page.evaluate(() => {
      const color = n => { const p = document.createElement('i'); p.style.color = `var(${n})`; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
      const theme = color('--kptu-primary'), pick = color('--ds-pick-bg');
      const shown = [...document.querySelectorAll('button,a,[role="button"]')].filter(b => {
        const r = b.getBoundingClientRect(); return r.width > 14 && r.height > 14 && getComputedStyle(b).visibility !== 'hidden';
      });
      return {
        left: shown.filter(b => getComputedStyle(b).backgroundColor === theme).map(b => `${b.tagName.toLowerCase()}.${b.className}「${(b.textContent || '').trim().slice(0, 12)}」`),
        painted: shown.filter(b => getComputedStyle(b).backgroundColor === pick).length,
      };
    });
    for (const item of found.left) left.push(`${view}: ${item}`);
    painted += found.painted;
  }
  expect(left, '화면 색 강조색으로 남은 단추').toEqual([]);
  expect(painted, '고른 색으로 칠해진 단추가 있어야 시험이 뜻이 있다').toBeGreaterThan(3);
});
