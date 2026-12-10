// NOTE-폰줄손잡이(요청 3723, 2026-12-09 추천안 docs/design/mockups/phone-line-grips.html, standard-interactions P6·P8). 합성 데이터만.
// - 폰(폭 760px 이하·손가락) 노트 편집기: 맨 위 블록마다 글 칸 왼쪽 원래 여백 안에 연한 ⠿가 늘 보인다(화면을 열 때부터, 나중에 생기지 않음).
//   여백을 넓히지 않아 글 폭은 그대로(왼쪽 여백 20px 미만). 손잡이는 그 블록 첫 줄 높이에 선다.
// - 짧게 누름 = 그 블록 메뉴(손잡이 아래, 다시 누르면 닫힘). 0.35초 머물렀다 움직이면 끌어 옮기기(↶ 한 번).
// - 줄이 늘고 줄면 손잡이 수도 따라간다. PC 1280에는 줄 손잡이가 없다(마우스를 올리면 왼쪽 손잡이 하나, 그대로).
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const THREE = ed1(p('첫째'), p('둘째'), p('셋째'));
const texts = page => page.evaluate(() => window.ed.getValue().doc.content.map(n => n.content?.[0]?.text ?? null).filter(Boolean));
async function open(page, doc = THREE) {
  await page.goto(`${url}?blocks=on&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
}
// A finger on (x, y): held for ms, then (optionally) moved to toY and let go.
async function finger(page, {x, y}, {ms = 80, toY = null} = {}) {
  await page.evaluate(async ([x, y, ms, toY]) => {
    const target = document.elementFromPoint(x, y);
    const ev = (type, cx, cy) => target.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: cy, button: 0, buttons: type === 'pointerup' ? 0 : 1}));
    ev('pointerdown', x, y);
    await new Promise(res => setTimeout(res, ms));
    let cy = y;
    if (toY != null) for (let i = 1; i <= 6; i++) { cy = y + (toY - y) * i / 6; ev('pointermove', x, cy); await new Promise(res => setTimeout(res, 16)); }
    ev('pointerup', x, cy);
  }, [x, y, ms, toY]);
}
const center = loc => loc.evaluate(el => { const r = el.getBoundingClientRect(); return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; });

test.describe('P8 폰 412 줄 손잡이', () => {
  test.use({viewport: {width: 412, height: 915}, hasTouch: true, isMobile: true});

  test('P8 열 때부터 줄마다 ⠿ · 여백 안(글 폭 그대로) · 첫 줄 높이 · 줄 수 따라감', async ({page}) => {
    await open(page);
    const grips = page.locator('.ed-line-grip');
    // 화면을 열었을 때 이미 3개(나중에 생기는 깜박임 없음).
    expect(await grips.count()).toBe(3);
    const box = page.locator('.ed-input');
    expect(parseFloat(await box.evaluate(el => getComputedStyle(el).paddingLeft))).toBeLessThan(20);
    for (let i = 0; i < 3; i++) {
      const g = await grips.nth(i).boundingBox(), para = await box.locator('p').nth(i).boundingBox();
      await expect(grips.nth(i)).toBeVisible();
      expect(g.x + g.width).toBeLessThanOrEqual(para.x + 1); // 글자와 겹치지 않음
      expect(Math.abs((g.y + g.height / 2) - (para.y + para.height / 2))).toBeLessThan(4);
      expect(g.x).toBeGreaterThanOrEqual(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // 줄이 늘면 손잡이도.
    await box.locator('p').nth(2).tap();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('넷째');
    await expect(grips).toHaveCount(4);
    const g4 = await grips.nth(3).boundingBox(), p4 = await box.locator('p').nth(3).boundingBox();
    expect(Math.abs((g4.y + g4.height / 2) - (p4.y + p4.height / 2))).toBeLessThan(4);
  });

  test('P8 짧게 누름 = 그 블록 메뉴(다시 누르면 닫힘) · 메뉴로 바꾸기', async ({page}) => {
    await open(page);
    const grips = page.locator('.ed-line-grip'), menu = page.getByRole('menu', {name: '블록 메뉴'});
    await finger(page, await center(grips.nth(1)));
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('data-ed-for', '1');
    await expect(grips.nth(1)).toHaveAttribute('aria-expanded', 'true');
    const m = await menu.boundingBox();
    expect(m.x).toBeGreaterThanOrEqual(0); expect(m.x + m.width).toBeLessThanOrEqual(412);
    await finger(page, await center(grips.nth(1)));
    await expect(menu).toBeHidden();
    // 셋째 손잡이 → 메뉴 → 제목 1
    await finger(page, await center(grips.nth(2)));
    await expect(menu).toHaveAttribute('data-ed-for', '2');
    await menu.getByRole('menuitem', {name: '제목 1'}).tap();
    await expect(page.locator('.ed-input h2.ed-h1')).toHaveText('셋째');
    await expect(grips).toHaveCount(3);
  });

  test('P8 머물렀다 끌면 블록을 옮긴다(↶ 한 번에 되돌림)', async ({page}) => {
    await open(page);
    const grips = page.locator('.ed-line-grip');
    const from = await center(grips.nth(0)), last = await page.locator('.ed-input p').nth(2).boundingBox();
    await finger(page, from, {ms: 500, toY: Math.round(last.y + last.height - 2)});
    await expect.poll(() => texts(page)).toEqual(['둘째', '셋째', '첫째']);
    await expect(page.getByRole('menu', {name: '블록 메뉴'})).toBeHidden();
    await expect(grips).toHaveCount(3);
    await page.evaluate(() => window.ed.view.focus());
    await page.keyboard.press('Control+z');
    await expect.poll(() => texts(page)).toEqual(['첫째', '둘째', '셋째']);
  });
});

test.describe('P8 PC 1280', () => {
  test.use({viewport: {width: 1280, height: 900}});
  test('P8 PC에는 줄 손잡이가 없다(왼쪽 손잡이 하나 그대로)', async ({page}) => {
    await open(page);
    await page.locator('.ed-input p').nth(1).hover();
    await expect(page.locator('.ed-grip')).toBeVisible();
    await expect(page.locator('.ed-line-grip')).toHaveCount(0);
  });
});
