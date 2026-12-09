// NOTE-칸세로선(요청 3681, 2026-12-09 추천안 docs/design/mockups/note-columns.html, standard-interactions ED4). 합성 데이터만.
// - '/' 세로 구분선(넣기 메뉴 세로 구분선도) = 좌우 칸 둘 + 그 사이 세로선. 칸마다 글·사진을 쓴다. 커서는 왼쪽 칸 첫 줄.
// - 선을 좌우로 끌면 왼쪽 몫이 바뀌고(놓을 때 한 번 저장, ↶ 한 번) Esc = 그대로. 키보드: 선에 초점 → ←/→ 5%씩.
// - 읽기(공유 페이지·블로그와 같은 그리기)도 같은 칸·같은 선. 옛 낱개 세로선 글은 그대로 보인다. 폰 412에서도 나란히.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
async function open(page, doc = ed1(p('첫째'))) {
  await page.goto(`${url}?blocks=on&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
}
const value = page => page.evaluate(() => window.ed.getValue().doc.content);
const colTexts = node => node.content.map(c => c.content.map(b => b.content?.[0]?.text ?? '').join('|'));
async function addColumns(page) {
  await page.locator('.ed-input p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/세로');
  await expect(page.locator('.ed-slash').getByRole('option', {name: /세로 구분선/})).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ed-input .ed-cols')).toHaveCount(1);
}
// x of the line between the two columns, as a share of the columns box (0..100).
const lineAt = page => page.locator('.ed-input .ed-cols, .rd .ed-cols').first().evaluate(el => {
  const box = el.querySelector('.ed-cols-in').getBoundingClientRect(), right = el.querySelectorAll('.ed-col')[1].getBoundingClientRect();
  return Math.round((right.left - box.left) / box.width * 100);
});

for (const vp of [{name: 'PC 1280', viewport: {width: 1280, height: 900}}, {name: '폰 412', viewport: {width: 412, height: 915}, hasTouch: true, isMobile: true}]) {
  test.describe(`ED4 ${vp.name}`, () => {
    test.use({viewport: vp.viewport, hasTouch: !!vp.hasTouch, isMobile: !!vp.isMobile});

    test('ED4 /세로 구분선 = 좌우 칸 둘 + 가운데 선 · 칸마다 글 · 나란히', async ({page}) => {
      await open(page);
      await addColumns(page);
      const cols = page.locator('.ed-input .ed-cols .ed-col');
      await expect(cols).toHaveCount(2);
      await page.keyboard.type('왼쪽 글');
      await cols.nth(1).locator('p').click();
      await page.keyboard.type('오른쪽 글');
      const doc = await value(page);
      const node = doc.find(n => n.type === 'columns');
      expect(colTexts(node)).toEqual(['왼쪽 글', '오른쪽 글']);
      expect(node.attrs?.split ?? null).toBe(null);
      // 나란히: 같은 높이에서 시작, 오른쪽 칸 왼쪽에 세로선, 선은 가운데.
      const a = await cols.nth(0).boundingBox(), b = await cols.nth(1).boundingBox();
      expect(Math.abs(a.y - b.y)).toBeLessThan(2);
      expect(b.x).toBeGreaterThan(a.x + a.width / 2);
      expect(parseFloat(await cols.nth(1).evaluate(el => getComputedStyle(el).borderLeftWidth))).toBeGreaterThan(0);
      expect(Math.abs(await lineAt(page) - 50)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test('ED4 선 끌기 = 왼쪽 몫(저장·↶ 한 번) · Esc = 그대로 · 키보드 ←/→', async ({page}) => {
      await open(page);
      await addColumns(page);
      const bar = page.locator('.ed-input .ed-cols-bar'), inner = await page.locator('.ed-input .ed-cols-in').boundingBox();
      const drag = async (toShare, {esc = false} = {}) => {
        const r = await bar.boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2, tx = inner.x + inner.width * toShare / 100;
        await page.evaluate(async ([x, y, tx, esc, touch]) => {
          const el = document.elementFromPoint(x, y), pt = touch ? 'touch' : 'mouse';
          const ev = (type, cx) => el.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 3, pointerType: pt, isPrimary: true, clientX: cx, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1}));
          ev('pointerdown', x);
          for (let i = 1; i <= 5; i++) { ev('pointermove', x + (tx - x) * i / 5); await new Promise(res => setTimeout(res, 16)); }
          if (esc) document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
          else ev('pointerup', tx);
        }, [x, y, tx, esc, !!vp.hasTouch]);
      };
      await drag(30);
      await expect.poll(async () => (await value(page)).find(n => n.type === 'columns').attrs?.split).toBe(30);
      expect(Math.abs(await lineAt(page) - 30)).toBeLessThanOrEqual(1);
      // Esc = 끌던 것 버림
      await drag(70, {esc: true});
      expect((await value(page)).find(n => n.type === 'columns').attrs?.split).toBe(30);
      expect(Math.abs(await lineAt(page) - 30)).toBeLessThanOrEqual(1);
      // ↶ 한 번 = 반반
      await page.evaluate(() => window.ed.view.focus());
      await page.keyboard.press('Control+z');
      await expect.poll(async () => (await value(page)).find(n => n.type === 'columns').attrs?.split ?? null).toBe(null);
      // 키보드
      await bar.focus();
      await page.keyboard.press('ArrowRight');
      await expect.poll(async () => (await value(page)).find(n => n.type === 'columns').attrs?.split).toBe(55);
      await expect(bar).toHaveAttribute('aria-valuenow', '55');
    });

    test('ED4 읽기도 같은 칸·같은 선 · 옛 낱개 세로선은 그대로', async ({page}) => {
      await open(page);
      const doc = ed1(p('위'), {type: 'columns', attrs: {split: 35}, content: [{type: 'column', content: [p('왼')]}, {type: 'column', content: [p('오')]}]}, {type: 'vertical_rule'});
      await page.evaluate(async doc => {
        const {renderDoc} = await import('/app/ed-render.mjs');
        const host = document.createElement('div'); host.className = 'rd'; host.append(renderDoc(doc)); document.body.append(host);
      }, doc);
      const cols = page.locator('.rd .ed-cols .ed-col');
      await expect(cols).toHaveCount(2);
      await expect(cols).toHaveText(['왼', '오']);
      expect(Math.abs(await lineAt(page) - 35)).toBeLessThanOrEqual(1);
      await expect(page.locator('.rd .ed-vr')).toHaveCount(1);
    });
  });
}
