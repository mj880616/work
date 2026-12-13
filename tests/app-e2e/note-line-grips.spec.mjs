// NOTE-폰줄손잡이(요청 3723, 2026-12-09 추천안 docs/design/mockups/phone-line-grips.html, standard-interactions P6·P8). 합성 데이터만.
// - 폰(폭 760px 이하·손가락) 노트 편집기: 맨 위 블록마다 연한 ⠿가 늘 보인다(화면을 열 때부터, 나중에 생기지 않음).
//   EDGRIP2(요청 4326)부터 기본 양쪽이라 아래 시험은 왼쪽 손잡이만 센다(양쪽·설정은 note-line-grips-sides.spec.mjs). 손잡이는 그 블록 첫 줄 높이에 선다.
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
// 실기기 손가락 누르기는 pointerup 뒤에 같은 누르기의 click(detail 1)을 손가락 자리에 한 번 더 보낸다(요청 4326). 그 click을 흉내 낸다:
// 메뉴 안에서 시작한 누르기(pointerdown)가 없는 click이 메뉴 첫 항목(손잡이 바로 아래)에 떨어진다.
const browserClick = loc => loc.evaluate(el => el.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, composed: true, detail: 1})));

test.describe('P8 폰 412 줄 손잡이', () => {
  test.use({viewport: {width: 412, height: 915}, hasTouch: true, isMobile: true});

  test('P8 열 때부터 줄마다 ⠿ · 여백 안(글 폭 그대로) · 첫 줄 높이 · 줄 수 따라감', async ({page}) => {
    await open(page);
    const grips = page.locator('.ed-line-grip[data-ed-side="left"]');
    // 화면을 열었을 때 이미 3개(나중에 생기는 깜박임 없음).
    expect(await grips.count()).toBe(3);
    const box = page.locator('.ed-input');
    // EDGRIP2: 켠 쪽(기본 양쪽) 글 칸 여백이 손잡이 폭만큼 넓어 글과 겹치지 않는다(P9 시험이 숫자를 지킨다).
    expect(parseFloat(await box.evaluate(el => getComputedStyle(el).paddingLeft))).toBeGreaterThanOrEqual(36);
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
    const grips = page.locator('.ed-line-grip[data-ed-side="left"]'), menu = page.getByRole('menu', {name: '블록 메뉴'});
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

  test('P8 짧게 누름 뒤 따라오는 브라우저 click은 메뉴 항목을 누르지 않는다(글 개수 그대로, 요청 4326)', async ({page}) => {
    await open(page);
    const grips = page.locator('.ed-line-grip[data-ed-side="left"]'), menu = page.getByRole('menu', {name: '블록 메뉴'});
    await finger(page, await center(grips.nth(0)));
    await expect(menu).toBeVisible();
    const first = menu.locator('button:not([disabled])').first();
    await expect(first).toHaveText('복제');
    // 메뉴 첫 항목은 손잡이 바로 아래(손가락이 닿은 자리 곁)에 열린다 — 그래서 실기기에서 그 click이 복제를 눌렀다.
    const g = await grips.nth(0).boundingBox(), f = await first.boundingBox();
    expect(f.y - (g.y + g.height)).toBeLessThan(16);
    await browserClick(first);
    expect(await texts(page)).toEqual(['첫째', '둘째', '셋째']);
    await expect(menu).toBeVisible();
    // 메뉴가 열린 뒤 그 항목을 실제로 누르면 그대로 된다.
    await first.tap();
    await expect.poll(() => texts(page)).toEqual(['첫째', '첫째', '둘째', '셋째']);
  });

  test('P8 머물렀다 제자리에 놓으면 글 그대로(복제·옮김 없음, 요청 4326)', async ({page}) => {
    await open(page);
    const grips = page.locator('.ed-line-grip[data-ed-side="left"]'), menu = page.getByRole('menu', {name: '블록 메뉴'});
    for (const i of [0, 1, 2]) {
      await finger(page, await center(grips.nth(i)), {ms: 500});
      await expect(grips).toHaveCount(3);
      expect(await texts(page)).toEqual(['첫째', '둘째', '셋째']);
    }
    // 놓은 뒤 따라오는 click도 손잡이(또는 그 자리 아래)에서 아무것도 바꾸지 않는다.
    const c = await center(grips.nth(1));
    await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, detail: 1})), [c.x, c.y + 18]);
    expect(await texts(page)).toEqual(['첫째', '둘째', '셋째']);
    await expect(menu).toBeHidden();
  });

  test('P8 머물렀다 끌면 블록을 옮긴다(↶ 한 번에 되돌림)', async ({page}) => {
    await open(page);
    const grips = page.locator('.ed-line-grip[data-ed-side="left"]');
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
    await expect(page.locator('.ed-line-grip[data-ed-side="left"]')).toHaveCount(0);
  });
  test('P8 PC 손잡이 메뉴도 메뉴 밖에서 시작한 click은 항목을 누르지 않는다 · 마우스·키보드는 그대로(요청 4326)', async ({page}) => {
    await open(page);
    await page.locator('.ed-input p').nth(1).hover();
    await page.locator('.ed-grip').click();
    const menu = page.getByRole('menu', {name: '블록 메뉴'}), first = menu.locator('button:not([disabled])').first();
    await expect(menu).toBeVisible();
    await expect(first).toHaveText('복제');
    await browserClick(first);
    expect(await texts(page)).toEqual(['첫째', '둘째', '셋째']);
    // 키보드(Enter = detail 0 click)는 그대로: 메뉴를 열면 첫 항목에 초점이 있다.
    await expect(first).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => texts(page)).toEqual(['첫째', '둘째', '둘째', '셋째']);
    // 마우스로 항목을 누르는 것도 그대로.
    await page.locator('.ed-input p').nth(0).hover();
    await page.locator('.ed-grip').click();
    await menu.getByRole('menuitem', {name: '삭제'}).click();
    await expect.poll(() => texts(page)).toEqual(['둘째', '둘째', '셋째']);
  });
});
