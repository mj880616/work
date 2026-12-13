// EDGRIP2(요청 4326, 2026-12-13 사용자 결정 "양쪽으로 하는데 … 왼쪽 오른쪽 양쪽 선택해서 켜고 끄고", 시안 docs/design/mockups/phone-grip-side.html ③ 양쪽 안). 합성 데이터만.
// 확정 동작 P9: 폰 노트 편집기 줄 손잡이는 기본 양쪽(가로 36 × 세로 최대 44, 화면 끝에서 4px 안쪽). 켠 쪽만 글 칸 여백이 손잡이 폭만큼 넓고(꺼진 쪽은 원래 여백),
// 둘 다 끄면 줄 손잡이가 없다. 설정은 서버 화면 기억 view_prefs.ed_grips_off(이 시험은 fixture의 ?prefs= 가짜 서버). 화면을 열 때 손잡이 개수·여백이 바뀌지 않는다.
// 짧게 누름 = 메뉴(글 그대로), 왼쪽 손잡이로 끌기 = 옮김. PC 1280은 그대로(줄 손잡이 없음, 여백 그대로).
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const THREE = {v: 'ed1', doc: {type: 'doc', content: [p('첫째'), p('둘째'), p('셋째')]}};
const texts = page => page.evaluate(() => window.ed.getValue().doc.content.map(n => n.content?.[0]?.text ?? null).filter(Boolean));
async function open(page, off = null) {
  await page.addInitScript(() => {
    window.__gripCounts = new Set();
    const note = () => window.__gripCounts.add(document.querySelectorAll('.ed-line-grip').length);
    new MutationObserver(note).observe(document, {childList: true, subtree: true});
  });
  const prefs = encodeURIComponent(JSON.stringify(off ? {ed_grips_off: off} : {}));
  await page.goto(`${url}?blocks=on&prefs=${prefs}&doc=${encodeURIComponent(JSON.stringify(THREE))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
}
async function finger(page, {x, y}, {ms = 80, toY = null} = {}) {
  await page.evaluate(async ([x, y, ms, toY]) => {
    const target = document.elementFromPoint(x, y);
    const ev = (type, cx, cy) => target.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: cy}));
    ev('pointerdown', x, y);
    await new Promise(res => setTimeout(res, ms));
    let cy = y;
    if (toY != null) for (let i = 1; i <= 6; i++) { cy = y + (toY - y) * i / 6; ev('pointermove', x, cy); await new Promise(res => setTimeout(res, 16)); }
    ev('pointerup', x, cy);
  }, [x, y, ms, toY]);
}
const center = loc => loc.evaluate(el => { const r = el.getBoundingClientRect(); return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; });
const pad = (page, side) => page.locator('.ed-input').evaluate((el, s) => parseFloat(getComputedStyle(el)[s === 'left' ? 'paddingLeft' : 'paddingRight']), side);
const left = page => page.locator('.ed-line-grip[data-ed-side="left"]');
const right = page => page.locator('.ed-line-grip[data-ed-side="right"]');

for (const [name, width] of [['폰 412', 412], ['폴드 344', 344]]) {
  test.describe(`P9 ${name} 줄 손잡이 양쪽`, () => {
    test.use({viewport: {width, height: 915}, hasTouch: true, isMobile: true});

    test('P9 기본 양쪽 · 36×44 칸 · 화면 끝 4px 안쪽 · 글과 겹치지 않음 · 가로 스크롤 없음', async ({page}) => {
      await open(page);
      await expect(left(page)).toHaveCount(3);
      await expect(right(page)).toHaveCount(3);
      expect(await pad(page, 'left')).toBeGreaterThanOrEqual(40);
      expect(await pad(page, 'right')).toBeGreaterThanOrEqual(40);
      for (let i = 0; i < 3; i++) {
        const l = await left(page).nth(i).boundingBox(), r = await right(page).nth(i).boundingBox(), para = await page.locator('.ed-input p').nth(i).boundingBox();
        expect(Math.round(l.width)).toBe(36); expect(Math.round(r.width)).toBe(36);
        expect(l.height).toBeLessThanOrEqual(44.5); expect(l.height).toBeGreaterThanOrEqual(24);
        expect(Math.abs(l.x - 4)).toBeLessThanOrEqual(1);
        expect(Math.abs(width - (r.x + r.width) - 4)).toBeLessThanOrEqual(1);
        expect(l.x + l.width).toBeLessThanOrEqual(para.x + 1);
        expect(r.x).toBeGreaterThanOrEqual(para.x + para.width - 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test('P9 오른쪽만 끔 = 왼쪽 손잡이만, 오른쪽 여백은 원래대로', async ({page}) => {
      await open(page, ['right']);
      await expect(left(page)).toHaveCount(3);
      await expect(right(page)).toHaveCount(0);
      expect(await pad(page, 'left')).toBeGreaterThanOrEqual(40);
      expect(await pad(page, 'right')).toBeLessThan(20);
    });

    test('P9 왼쪽만 끔 = 오른쪽 손잡이만, 왼쪽 여백은 원래대로', async ({page}) => {
      await open(page, ['left']);
      await expect(left(page)).toHaveCount(0);
      await expect(right(page)).toHaveCount(3);
      expect(await pad(page, 'left')).toBeLessThan(20);
      expect(await pad(page, 'right')).toBeGreaterThanOrEqual(40);
    });

    test('P9 둘 다 끔 = 줄 손잡이 없음 · 도구 줄 ⠿ [블록 메뉴]는 그대로 · 글 쓰기 그대로', async ({page}) => {
      await open(page, ['left', 'right']);
      await expect(page.locator('.ed-line-grip')).toHaveCount(0);
      expect(await pad(page, 'left')).toBeLessThan(20);
      expect(await pad(page, 'right')).toBeLessThan(20);
      await expect(page.locator('[data-ed-cmd="blocks"]')).toHaveCount(1);
    });

    test('P9 화면을 열 때 손잡이 개수·여백이 바뀌지 않는다(0개 → 최종 개수 한 번, 중간 모양 없음)', async ({page}) => {
      await open(page, ['right']);
      await page.waitForTimeout(600);
      const seen = await page.evaluate(() => [...window.__gripCounts].sort((a, b) => a - b));
      expect(seen.every(n => n === 0 || n === 3)).toBe(true);
      expect(await pad(page, 'left')).toBeGreaterThanOrEqual(40);
      expect(await pad(page, 'right')).toBeLessThan(20);
      await expect(left(page)).toHaveCount(3);
    });

    test('P9 설정을 바꾸면 열려 있는 편집기도 바로 따라가고 서버 칸 ed_grips_off로 저장한다', async ({page}) => {
      await open(page);
      await page.evaluate(async () => (await import('/app/ed-grips.js')).setGripSide('right', false));
      await expect(right(page)).toHaveCount(0);
      await expect(left(page)).toHaveCount(3);
      expect(await pad(page, 'right')).toBeLessThan(20);
      await expect.poll(() => page.evaluate(() => (window.prefPatches || []).at(-1)?.ed_grips_off)).toEqual(['right']);
      await page.evaluate(async () => (await import('/app/ed-grips.js')).setGripSide('right', true));
      await expect(right(page)).toHaveCount(3);
      expect(await pad(page, 'right')).toBeGreaterThanOrEqual(40);
      await expect.poll(() => page.evaluate(() => (window.prefPatches || []).at(-1)?.ed_grips_off ?? null)).toBe(null);
    });

    test('P9 양쪽 손잡이 짧게 누름 = 그 블록 메뉴(글 그대로, 다시 누르면 닫힘)', async ({page}) => {
      await open(page);
      const menu = page.getByRole('menu', {name: '블록 메뉴'});
      for (const side of [left, right]) {
        await finger(page, await center(side(page).nth(1)));
        await expect(menu).toBeVisible();
        await expect(menu).toHaveAttribute('data-ed-for', '1');
        expect(await texts(page)).toEqual(['첫째', '둘째', '셋째']);
        await finger(page, await center(side(page).nth(1)));
        await expect(menu).toBeHidden();
      }
    });

    test('P9 왼쪽 손잡이로 머물렀다 끌면 블록을 옮긴다', async ({page}) => {
      await open(page);
      const from = await center(left(page).nth(0)), last = await page.locator('.ed-input p').nth(2).boundingBox();
      await finger(page, from, {ms: 500, toY: Math.round(last.y + last.height - 2)});
      await expect.poll(() => texts(page)).toEqual(['둘째', '셋째', '첫째']);
      await expect(left(page)).toHaveCount(3);
      await expect(right(page)).toHaveCount(3);
    });
  });
}

test.describe('P9 PC 1280', () => {
  test.use({viewport: {width: 1280, height: 900}});
  test('P9 PC는 설정과 상관없이 줄 손잡이 없음 · 글 여백 그대로', async ({page}) => {
    for (const off of [null, ['left', 'right']]) {
      await open(page, off);
      await expect(page.locator('.ed-line-grip')).toHaveCount(0);
      // PC 여백은 설정과 상관없이 그대로: 오른쪽 28, 왼쪽은 블록 모드의 PC 손잡이 자리 34(ed-doc.css .ed-blocks-on:not(.ed-blocks-touch)).
      expect(await pad(page, 'left')).toBe(34);
      expect(await pad(page, 'right')).toBe(28);
    }
  });
});
