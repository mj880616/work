// NOTE-사진끌어붙이기: 폰에서 사진을 꾹 눌러 끌어 다른 사진의 위·아래·왼쪽·오른쪽에 붙인다. 폰 격자(한 줄이 두 줄로 접힘)에서는 줄 사이에도 놓는다.
// 폰 412·폴드 884는 손가락(꾹 눌러 끌기), PC 1280은 마우스. 놓기·저장 후 다시 열기·↶ 한 번·스크롤과 구분. 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const img = i => ({type: 'image', attrs: {src: `share:p${i}`, alt: '', width: 150}});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const doc = (...nodes) => ({v: 'ed1', doc: {type: 'doc', content: nodes}});
const kinds = async page => (await page.evaluate(() => window.ed.getValue().doc.content)).map(n => (n.type === 'image' ? `p${n.attrs.src.slice(-1)}` : n.type === 'photo_row' ? `[${n.content.map(c => 'p' + c.attrs.src.slice(-1)).join(',')}]` : n.content?.[0]?.text || n.type));
const STACK = doc(para('윗글'), img(1), img(2), img(3), para('아랫글'));
const GRID = doc(para('윗글'), {type: 'photo_row', content: [img(1), img(2), img(3), img(4)]}, img(5), para('아랫글'));
const photo = (page, n) => page.locator('.ed-input .ed-photo').nth(n);

async function open(page, d) {
  await page.goto(`${fixture}?photos=1&blocks=off&doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}
// 손가락으로 사진 n을 꾹 눌러 (dx, dy)자리로 끌어 놓는다. hold: 누른 뒤 가만히 있는 시간. release=false면 놓지 않고 선만 본다.
async function touchDrag(page, n, to, {hold = 650, release = true, steps = 8, grip = false} = {}) {
  let a;
  if (grip) { // 폴드 펼침(760px 위)은 블록 꾹 누르기가 없다: 사진을 눌러 고르고 손잡이(⠿)를 꾹 눌러 끈다
    await photo(page, n).tap();
    await expect.poll(async () => { const g = await page.locator('.ed-grip').boundingBox(), p = await photo(page, n).boundingBox(); return !!g && g.y >= p.y - 30 && g.y <= p.y + p.height; }).toBe(true);
    const g = await page.locator('.ed-grip').boundingBox(); a = {x: g.x + g.width / 2, y: g.y + g.height / 2};
  } else { const b = await photo(page, n).boundingBox(); a = {x: b.x + b.width / 2, y: b.y + b.height / 2}; }
  return page.evaluate(async ([a, to, hold, release, steps, grip]) => {
    const target = document.elementFromPoint(a.x, a.y);
    const ev = (type, x, y, el) => (el || document.body).dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, composed: true, pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1}));
    ev('pointerdown', a.x, a.y, target);
    await new Promise(r => setTimeout(r, hold));
    for (let i = 1; i <= steps; i++) { const x = a.x + (to.x - a.x) * i / steps, y = a.y + (to.y - a.y) * i / steps; ev('pointermove', x, y, grip ? target : document.elementFromPoint(x, y) || target); await new Promise(r => setTimeout(r, 16)); }
    const l = document.querySelector('.ed-drop-line');
    const seen = l && !l.hidden ? {vertical: l.classList.contains('ed-drop-line-v')} : null;
    if (release) ev('pointerup', to.x, to.y, grip ? target : document.elementFromPoint(to.x, to.y) || target);
    return seen;
  }, [a, to, hold, release, steps, grip]);
}
const edge = async (page, m, side) => { const b = await photo(page, m).boundingBox(); return {x: side < 0 ? b.x + 8 : b.x + b.width - 8, y: b.y + b.height / 2}; };
const half = async (page, m, h) => { const b = await photo(page, m).boundingBox(); return {x: b.x + b.width / 2, y: h < 0 ? b.y + 6 : b.y + b.height - 6}; };

for (const [name, viewport, grip] of [['폰 412', {width: 412, height: 800}, false], ['폴드 884', {width: 884, height: 800}, true]]) {
  test.describe(`${name} 끌어 붙이기`, () => {
    test.use({viewport, hasTouch: true, isMobile: true});
    const drag = (page, n, to, o = {}) => touchDrag(page, n, to, {grip, ...o});

    test('오른쪽·왼쪽에 놓으면 같은 줄에 나란히(세로선)', async ({page}) => {
      await open(page, STACK);
      expect(await drag(page, 0, await edge(page, 1, 1))).toEqual({vertical: true});
      await expect.poll(() => kinds(page)).toEqual(['윗글', '[p2,p1]', 'p3', '아랫글']);
      await open(page, STACK);
      await drag(page, 2, await edge(page, 0, -1));
      await expect.poll(() => kinds(page)).toEqual(['윗글', '[p3,p1]', 'p2', '아랫글']);
    });

    test('위·아래에 놓으면 새 줄(가로선)로 붙는다', async ({page}) => {
      await open(page, STACK);
      expect(await drag(page, 2, await half(page, 1, -1))).toEqual({vertical: false});
      await expect.poll(() => kinds(page)).toEqual(['윗글', 'p1', 'p3', 'p2', '아랫글']);
      await open(page, STACK);
      await drag(page, 0, await half(page, 1, 1));
      await expect.poll(() => kinds(page)).toEqual(['윗글', 'p2', 'p1', 'p3', '아랫글']);
    });

    test('붙인 모양이 저장 값에 남아 다시 열어도 같고, ↶ 한 번에 돌아온다', async ({page}) => {
      await open(page, STACK);
      await drag(page, 0, await edge(page, 1, 1));
      await expect.poll(() => kinds(page)).toEqual(['윗글', '[p2,p1]', 'p3', '아랫글']);
      const saved = await page.evaluate(() => window.ed.getValue());
      await page.evaluate(() => window.ed.undo?.());
      await page.keyboard.press('Control+z');
      await expect.poll(() => kinds(page)).toEqual(['윗글', 'p1', 'p2', 'p3', '아랫글']);
      await open(page, saved);
      expect(await kinds(page)).toEqual(['윗글', '[p2,p1]', 'p3', '아랫글']);
    });

    test('빨리 끌면(꾹 누르기 전) 끌기가 아니라 스크롤이라 아무것도 바뀌지 않는다', async ({page}) => {
      await open(page, STACK);
      await touchDrag(page, 0, await edge(page, 1, 1), {hold: 60});
      expect(await kinds(page)).toEqual(['윗글', 'p1', 'p2', 'p3', '아랫글']);
    });

    test('Esc는 끌기 취소, 원래 자리에 놓으면 그대로', async ({page}) => {
      await open(page, STACK);
      await drag(page, 1, await edge(page, 2, 1), {release: false});
      await page.keyboard.press('Escape');
      expect(await kinds(page)).toEqual(['윗글', 'p1', 'p2', 'p3', '아랫글']);
      await drag(page, 1, await half(page, 1, 1));
      expect(await kinds(page)).toEqual(['윗글', 'p1', 'p2', 'p3', '아랫글']);
    });
  });
}

test.describe('폰 412 사진 격자 줄 사이', () => {
  test.use({viewport: {width: 412, height: 800}, hasTouch: true, isMobile: true});

  test('두 줄로 접힌 격자에서 둘째 줄 사진 위·첫 줄 사진 아래에 놓으면 줄 사이로 들어간다', async ({page}) => {
    await open(page, GRID);
    const b1 = await photo(page, 0).boundingBox(), b3 = await photo(page, 2).boundingBox();
    expect(b3.y).toBeGreaterThan(b1.y + b1.height / 2); // 정말 두 줄로 접혔다
    expect(await touchDrag(page, 4, await half(page, 2, -1))).toEqual({vertical: false});
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p1,p2]', 'p5', '[p3,p4]', '아랫글']);
    await page.keyboard.press('Control+z');
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p1,p2,p3,p4]', 'p5', '아랫글']);
  });

  test('첫 줄 사진 아래 반쪽도 같은 줄 사이', async ({page}) => {
    await open(page, GRID);
    await touchDrag(page, 4, await half(page, 0, 1));
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p1,p2]', 'p5', '[p3,p4]', '아랫글']);
  });

  test('격자 안 사진을 다른 줄 사이로 옮겨도 남은 사진이 한 장이면 한 장 사진이 된다', async ({page}) => {
    await open(page, doc(para('윗글'), {type: 'photo_row', content: [img(1), img(2), img(3)]}, para('아랫글')));
    // 3장: 첫 줄 p1,p2 / 둘째 줄 p3. p3을 첫 줄 아래 반쪽 = 줄 사이로 → 자기 자리라 [p1,p2],p3
    await touchDrag(page, 2, await half(page, 0, 1));
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p1,p2]', 'p3', '아랫글']);
  });

  test('격자 안 사진의 옆 가장자리에는 그대로 나란히 들어간다', async ({page}) => {
    await open(page, doc(para('윗글'), {type: 'photo_row', content: [img(1), img(2), img(3)]}, img(5), para('아랫글')));
    await touchDrag(page, 3, await edge(page, 2, -1));
    await expect.poll(async () => (await kinds(page))[1]).toBe('[p1,p2,p5,p3]');
  });
});

test.describe('PC 1280 마우스 끌기는 한 줄이라 줄 사이로 갈라지지 않는다', () => {
  test.use({viewport: {width: 1280, height: 800}});
  test('격자 사진 가운데 아래 반쪽 = 묶음 아래 줄', async ({page}) => {
    await open(page, GRID);
    await photo(page, 4).click();
    const g = await page.locator('.ed-grip').boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
    const t = await half(page, 1, 1);
    await page.mouse.move(t.x, t.y, {steps: 10}); await page.mouse.up();
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p1,p2,p3,p4]', 'p5', '아랫글']);
  });
});
