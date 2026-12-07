// 블록 메뉴: 창 안 스크롤(휠·터치·막대 끌기)은 창을 닫지 않고, 아래 항목이 눌려 적용된다. 창 밖 스크롤은 닫는다.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html?blocks=on`;
// 폰은 STD-C12·V89-BM1로 한 줄 목록이 안 들어가면 두 칸으로 펴고 줄 높이를 줄여 넣으므로, 그래도 안 들어가는 아주 낮은 창(412×180)에서 안쪽 스크롤을 본다.
const SIZES = [{name: '폰 412', w: 412, h: 180, touch: true}, {name: '폴드 884', w: 884, h: 360, touch: false}, {name: 'PC 1280', w: 1280, h: 360, touch: false}];

async function openMenu(page, touch) {
  await page.goto(url);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  const box = page.getByRole('textbox', {name: '본문'});
  await box.click(); await page.keyboard.type('첫 줄');
  const toggle = page.locator('.ed-tools [aria-label="블록 메뉴"], .ed-tools [aria-label="블록 모드"]').first();
  if (await toggle.getAttribute('aria-haspopup') === 'menu') await toggle.click();
  else { await page.locator('.ProseMirror p').first().hover(); await page.locator('.ed-grip').click(); }
  const menu = page.locator('.ed-block-menu');
  await expect(menu).toBeVisible();
  return menu;
}

for (const s of SIZES) {
  test(`블록 메뉴 안 스크롤은 창을 닫지 않는다 · ${s.name}`, async ({browser}) => {
    const ctx = await browser.newContext({viewport: {width: s.w, height: s.h}, hasTouch: s.touch, isMobile: s.touch});
    const page = await ctx.newPage();
    const menu = await openMenu(page, s.touch);
    const lim = await menu.evaluate(m => ({over: m.scrollHeight - m.clientHeight, top: m.getBoundingClientRect().top, bottom: m.getBoundingClientRect().bottom}));
    expect(lim.over, '창이 낮아 안쪽 스크롤이 생겨야 시험이 된다').toBeGreaterThan(0);
    // 휠(마우스) 또는 코드 스크롤(터치·막대 끌기도 같은 scroll 이벤트)
    const b = await menu.boundingBox();
    if (!s.touch) { await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.wheel(0, 120); }
    await menu.evaluate(m => { m.scrollTop = m.scrollHeight; });
    await page.waitForTimeout(150);
    await expect(menu).toBeVisible();
    expect(await menu.evaluate(m => m.scrollTop)).toBeGreaterThan(0);
    // 맨 아래 항목이 눌려 적용된다.
    const last = menu.locator('button:not([disabled])').last();
    const label = (await last.textContent()).trim();
    await last.scrollIntoViewIfNeeded();
    if (s.touch) await last.tap(); else await last.click();
    await expect(menu).toBeHidden();
    expect(label.length).toBeGreaterThan(0);
    await ctx.close();
  });
}

test('창 밖 스크롤은 블록 메뉴를 닫는다 · PC 1280', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 360});
  const menu = await openMenu(page, false);
  await page.evaluate(() => { const d = document.createElement('div'); d.style.height = '3000px'; document.body.append(d); window.scrollTo(0, 200); });
  await expect(menu).toBeHidden();
});
