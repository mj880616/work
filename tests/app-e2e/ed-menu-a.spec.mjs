// V88-UI2 ①: 편집기 메뉴(블록 ⠿ 메뉴 · 서식 줄 펼침 상자)는 한 부품(.ed-pop)·한 모양 — 테두리 없는 글자 목록(A안).
// 항목 높이는 PC 28px·폰 44px(--ds-menu-row-height), 지금 블록 종류는 ✓ + 연한 배경, 삭제만 경고색, 키보드 위아래·Esc. 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const doc = {v: 'ed1', doc: {type: 'doc', content: [p('첫째'), p('둘째'), p('셋째')]}};
async function open(page) {
  await page.goto(`${url}?blocks=on&photos=1&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
}
const css = (loc, prop) => loc.evaluate((el, pr) => getComputedStyle(el)[pr], prop);

async function openBlockMenu(page, phone) {
  await page.locator('.ed-input p').nth(1).click();
  if (phone) await page.getByRole('button', {name: '블록 메뉴'}).click();
  else { await page.locator('.ed-input p').nth(1).hover(); await page.locator('.ed-grip').click(); }
  const menu = page.getByRole('menu', {name: '블록 메뉴'});
  await expect(menu).toBeVisible();
  return menu;
}

for (const s of [{name: 'PC 1280', w: 1280, h: 700, phone: false, row: 28}, {name: '폰 412', w: 412, h: 800, phone: true, row: 44}]) {
  test.describe(s.name, () => {
    test.use({viewport: {width: s.w, height: s.h}, hasTouch: s.phone, isMobile: s.phone});

    test(`블록 메뉴 A안: 항목 높이 ${s.row}px · 테두리 없음 · 지금 종류 ✓ · 삭제만 경고색`, async ({page}) => {
      await open(page, s.phone);
      const menu = await openBlockMenu(page, s.phone);
      expect(await css(menu, 'borderTopWidth')).toBe('0px');
      const items = menu.getByRole('menuitem');
      for (const i of [0, 1, 2, 3]) {
        const it = items.nth(i);
        expect(Math.round((await it.boundingBox()).height), `항목 ${i} 높이`).toBe(s.row);
        expect(await css(it, 'borderTopWidth'), `항목 ${i} 테두리`).toBe('0px');
      }
      const cur = items.filter({hasText: /^본문/});
      await expect(cur).toBeEnabled();
      await expect(cur).toHaveAttribute('aria-pressed', 'true');
      expect(await cur.evaluate(el => getComputedStyle(el, '::before').content)).toBe('"✓"');
      expect(await items.filter({hasText: '제목 1'}).evaluate(el => getComputedStyle(el, '::before').content)).not.toBe('"✓"');
      expect(await css(cur, 'backgroundColor')).not.toBe('rgba(0, 0, 0, 0)');
      await expect(items.filter({hasText: '제목 1'})).toHaveAttribute('aria-pressed', 'false');
      const danger = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kptu-danger').trim());
      const rgb = await css(menu.getByRole('menuitem', {name: '삭제'}), 'color');
      const probe = await page.evaluate(c => { const d = document.createElement('i'); d.style.color = c; document.body.append(d); const v = getComputedStyle(d).color; d.remove(); return v; }, danger);
      expect(rgb).toBe(probe);
      expect(await css(menu.getByRole('menuitem', {name: '복제'}), 'color')).not.toBe(probe);
    });
  });
}

test.describe('PC 1280 키보드', () => {
  test.use({viewport: {width: 1280, height: 700}});
  test('손잡이 메뉴: 위아래 이동·Home/End·Esc 닫힘, 지금 종류 줄을 눌러도 글이 안 바뀜', async ({page}) => {
    await open(page);
    const menu = await openBlockMenu(page, false);
    const items = menu.getByRole('menuitem');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(items.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await page.locator('.ed-input p').nth(1).hover(); await page.locator('.ed-grip').click();
    await menu.getByRole('menuitem', {name: '본문'}).click();
    await expect(menu).toBeHidden();
    expect(await page.evaluate(() => window.ed.getValue().doc.content.map(n => n.type))).toEqual(['paragraph', 'paragraph', 'paragraph']);
  });

  test('서식 줄 펼침 상자도 같은 부품: 테두리 없는 컨테이너 · 항목 28px · 고른 줄 ✓', async ({page}) => {
    await open(page);
    await page.locator('.ed-input p').nth(1).click();
    await page.locator('.ed-style').first().click();
    const pop = page.locator('.ed-pop:not([hidden]):not(.ed-block-menu)').first();
    await expect(pop).toBeVisible();
    expect(await css(pop, 'borderTopWidth')).toBe('0px');
    const first = pop.locator('button').first();
    expect(Math.round((await first.boundingBox()).height)).toBe(28);
    expect(await css(first, 'borderTopWidth')).toBe('0px');
  });
});

test.describe('PC 1280 펼침 상자 잔여 테두리(V88-UI2 ②)', () => {
  test.use({viewport: {width: 1280, height: 700}});
  test('표 크기 칸·기호 상자·링크 상자 안 단추에 보이는 테두리가 없다', async ({page}) => {
    await open(page);
    await page.locator('.ed-input p').nth(1).click();
    await page.getByRole('button', {name: /표/}).first().click();
    const pop = page.locator('.ed-pop:not([hidden])').first();
    await expect(pop).toBeVisible();
    const bad = await pop.locator('button').evaluateAll(bs => bs.filter(b => { const c = getComputedStyle(b); return parseFloat(c.borderTopWidth) > 0 && c.borderTopColor !== 'rgba(0, 0, 0, 0)'; }).length);
    expect(bad).toBe(0);
    const cells = await pop.locator('.ed-grid button').count();
    expect(cells).toBeGreaterThan(10);
    expect(await css(pop.locator('.ed-grid button').first(), 'borderTopWidth')).toBe('0px');
  });
});
