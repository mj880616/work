// V89-BM1(이슈 3727): 폰 노트 편집기 블록 ⠿ 메뉴는 자판이 올라와도 항목이 모두 한눈에 보인다(안쪽 스크롤 없음, STD-C12·P7).
// 실제 앱 CSS 전부를 불러온 노트 편집기(helpers/real-note-editor.mjs)에서 잰다. 자판은 두 가지로 흉내 낸다:
//   ① 창 높이가 줄어드는 곳(interactive-widget=resizes-content·폰 앱 adjustResize) = 창 높이를 줄인다.
//   ② 보이는 화면(visualViewport)만 줄어드는 곳 = visualViewport.height를 줄인 값으로 바꾼다.
// 확인: 모든 항목이 메뉴 안·화면 안에 보이고, 메뉴에 안쪽 스크롤이 없고(scrollHeight<=clientHeight), 하단바·자판 자리와 겹치지 않는다.
import {test, expect} from '@playwright/test';
import {openRealNoteEditor, edBar} from './helpers/real-note-editor.mjs';

const PHONE = [
  {name: '자판 닫힘 412×915', h: 915},
  {name: '자판 열림(창 줄어듦) 412×520', h: 520},
  {name: '자판 열림(보이는 화면만 줄어듦) 412×915→520', h: 915, vv: 520},
  {name: '자판 열림(키 큰 자판) 412×440', h: 440},
];

async function measure(menu) {
  return menu.evaluate(m => {
    const r = m.getBoundingClientRect(), vv = window.visualViewport;
    const visBottom = vv ? vv.offsetTop + vv.height : innerHeight;
    const tabs = document.querySelector('nav.mobile-tabs'), tr = tabs && getComputedStyle(tabs).display !== 'none' ? tabs.getBoundingClientRect() : null;
    const items = [...m.querySelectorAll('button')].map(b => { const q = b.getBoundingClientRect(); return {t: q.top, b: q.bottom, l: q.left, r: q.right}; });
    return {top: r.top, bottom: r.bottom, left: r.left, right: r.right, sh: m.scrollHeight, ch: m.clientHeight, vw: innerWidth, visBottom,
      tabsTop: tr && tr.height ? tr.top : null, n: items.length,
      inside: items.every(q => q.t >= r.top - 1 && q.b <= r.bottom + 1 && q.l >= r.left - 1 && q.r <= r.right + 1), cols: m.dataset.cols || ''};
  });
}

for (const s of PHONE) {
  test(`폰 블록 ⠿ 메뉴는 스크롤 없이 항목이 다 보인다 · ${s.name}`, async ({browser}) => {
    const ctx = await browser.newContext({viewport: {width: 412, height: 900}, hasTouch: true, isMobile: true});
    const page = await ctx.newPage();
    const field = await openRealNoteEditor(page, 412);
    await page.setViewportSize({width: 412, height: s.h});
    if (s.vv) {
      await page.evaluate(v => {
        Object.defineProperty(window.visualViewport, 'height', {configurable: true, get: () => v});
        window.visualViewport.dispatchEvent(new Event('resize'));
      }, s.vv);
    }
    await field.click();
    await edBar(page).locator('[aria-label="블록 메뉴"]').first().click();
    const menu = page.locator('[data-note-detail] .ed-block-menu');
    await expect(menu).toBeVisible();
    const m = await measure(menu);
    expect(m.n, '글 블록 메뉴 = 복제·삭제 + 바꾸기 10개').toBe(12);
    expect(m.sh, `안쪽 스크롤 없음 ${JSON.stringify(m)}`).toBeLessThanOrEqual(m.ch);
    expect(m.inside, '모든 항목이 메뉴 안에 보임').toBe(true);
    expect(m.top).toBeGreaterThanOrEqual(0);
    expect(m.left).toBeGreaterThanOrEqual(0);
    expect(m.right).toBeLessThanOrEqual(m.vw);
    expect(m.bottom, '자판(보이는 화면 아래 끝)에 가리지 않음').toBeLessThanOrEqual(m.visBottom);
    if (m.tabsTop !== null) expect(m.bottom, '하단바에 가리지 않음').toBeLessThanOrEqual(m.tabsTop);
    // 항목은 그대로 눌린다(마지막 항목 = 코드로 바꾸기).
    await menu.locator('button:not([disabled])').last().tap();
    await expect(menu).toBeHidden();
    await ctx.close();
  });
}

test('PC 블록 메뉴는 한 줄 목록 그대로 · PC 1280', async ({page}) => {
  await openRealNoteEditor(page, 1280);
  // PC는 [블록 모드]를 켜야 손잡이가 보인다(도구 줄에 없으면 [더 보기] 목록 안).
  await expect.poll(() => edBar(page).locator('.ed-tools > button:visible').count()).toBeGreaterThan(5);
  const onRow = edBar(page).locator('.ed-tools > button[aria-label="블록 모드"]:visible');
  if (await onRow.count()) await onRow.click();
  else { await edBar(page).locator('button[aria-label="더 보기"]').click(); await edBar(page).locator('.ed-pop button[aria-label="블록 모드"]:visible').click(); }
  const p = page.locator('[data-note-detail] .ed-input p').nth(1);
  await p.click(); await p.hover();
  await page.locator('[data-note-detail] .ed-grip').click();
  const menu = page.locator('[data-note-detail] .ed-block-menu');
  await expect(menu).toBeVisible();
  const m = await measure(menu);
  expect(m.cols, 'PC는 두 칸으로 펴지 않는다').toBe('');
  expect(m.sh).toBeLessThanOrEqual(m.ch);
  expect(m.inside).toBe(true);
  const xs = await menu.locator('button').evaluateAll(bs => new Set(bs.map(b => Math.round(b.getBoundingClientRect().left))).size);
  expect(xs, '한 줄(세로 한 칸) 목록').toBe(1);
});
