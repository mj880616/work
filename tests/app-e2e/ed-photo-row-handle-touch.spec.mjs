// S87-08 사진 묶음 크기 손잡이: 실제 손가락(CDP touchStart/Move/End)으로 좌우로 미는 줄에서도 끌어서 크기가 바뀐다.
// 원인(사실): 줄 안에서 폭을 정한 사진(flex:0 1 auto)이 옆 사진들이 이미 넘친 줄에서는 0까지 줄어, 끌어도 '변화 없음'으로 되돌려졌다.
// 설계: 줄 안 사진 한 장의 크기를 바꾸면 그 줄 전체(접힌 사진 포함)가 같은 크기가 된다. 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const doc = content => ({v: 'ed1', doc: {type: 'doc', content}});
const plain = n => ({type: 'image', attrs: {src: `share:p${n}`, alt: ''}});
const lined = (n, row) => ({type: 'image', attrs: {src: `share:p${n}`, alt: '', row}});
const side = n => doc([para('윗글'), {type: 'photo_row', content: Array.from({length: n}, (_, i) => plain(i + 1))}, para('아랫글')]);
const stack = (cols, lines, attrs) => { const c = []; let k = 1; for (let l = 0; l < lines; l++) for (let i = 0; i < cols; i++) c.push(lined(k++, l)); return doc([para('윗글'), {type: 'photo_row', ...(attrs ? {attrs} : {}), content: c}, para('아랫글')]); };
async function open(page, d) {
  await page.goto(`${fixture}?photos=1&blocks=off&doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}
const widths = page => page.locator('.ed-input .ed-photo-row > .ed-photo').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().width)));
const saved = page => page.evaluate(() => window.ed.getValue().doc.content.find(n => n.type === 'photo_row').content.map(c => c.attrs.width || 0));
const tileOf = page => page.evaluate(() => window.ed.getValue().doc.content.find(n => n.type === 'photo_row').attrs?.tile ?? null);
const center = async loc => { const b = await loc.boundingBox(); return {x: b.x + b.width / 2, y: b.y + b.height / 2}; };

test.describe('폰 412 실제 손가락', () => {
  test.use({viewport: {width: 412, height: 800}, hasTouch: true, isMobile: true});
  // 실제 터치 입력(브라우저가 스크롤·끌기를 가르는 길 그대로)
  async function finger(page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, p) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: p ? [{x: p.x, y: p.y, id: 1}] : []});
    return {
      async drag(from, dx, {end = true, steps = 10} = {}) {
        await send('touchStart', from);
        for (let i = 1; i <= steps; i++) { await send('touchMove', {x: from.x + dx * i / steps, y: from.y}); await page.waitForTimeout(16); }
        if (end) { await send('touchEnd'); await page.waitForTimeout(150); }
      },
      cancel: () => send('touchCancel'),
    };
  }
  const handleOf = (page, n) => page.locator('.ed-input .ed-photo').nth(n).locator('.ed-photo-handle');

  test('좌우로 미는 줄(6장)에서 손잡이를 끌면 줄 전체가 같은 크기로 바뀌어 저장된다', async ({page}) => {
    await open(page, side(6));
    expect((await page.evaluate(() => { const r = document.querySelector('.ed-input .ed-photo-row'); return r.scrollWidth > r.clientWidth; }))).toBe(true);
    await page.locator('.ed-input .ed-photo').nth(0).tap();
    const f = await finger(page), before = await widths(page);
    await f.drag(await center(handleOf(page, 0)), -60);
    const after = await widths(page);
    expect(after[0]).toBeLessThan(before[0] - 30);
    expect(new Set(after).size).toBe(1); // 옆 사진도 같은 크기
    expect(await saved(page)).toEqual(after);
  });

  test('줄 끝 사진(밀어서 보이는 쪽)의 손잡이도 끌린다', async ({page}) => {
    await open(page, side(6));
    await page.evaluate(() => { document.querySelector('.ed-input .ed-photo-row').scrollLeft = 9999; });
    await page.locator('.ed-input .ed-photo').nth(5).tap();
    const f = await finger(page), before = await widths(page);
    await f.drag(await center(handleOf(page, 5)), -60);
    const after = await widths(page);
    expect(after[5]).toBeLessThan(before[5] - 30);
    expect(new Set(after).size).toBe(1);
    expect(await saved(page)).toEqual(after);
  });

  test('손잡이 밖을 끌면 줄은 그대로 좌우로 밀린다', async ({page}) => {
    await open(page, side(6));
    await page.locator('.ed-input .ed-photo').nth(0).tap();
    const f = await finger(page), b = await page.locator('.ed-input .ed-photo').nth(1).boundingBox();
    await f.drag({x: b.x + b.width / 2, y: b.y + b.height * 0.3}, -120);
    expect(await page.evaluate(() => document.querySelector('.ed-input .ed-photo-row').scrollLeft)).toBeGreaterThan(40);
    expect(await saved(page)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  test('끌다가 손가락이 취소되면(터치 취소) 크기가 그대로다', async ({page}) => {
    await open(page, side(6));
    await page.locator('.ed-input .ed-photo').nth(0).tap();
    const f = await finger(page), before = await widths(page);
    await f.drag(await center(handleOf(page, 0)), -60, {end: false});
    expect((await widths(page))[0]).toBeLessThan(before[0] - 30); // 끄는 동안 보이는 중
    await f.cancel(); await page.waitForTimeout(150);
    expect(await widths(page)).toEqual(before);
    expect(await saved(page)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  test('줄 밖 사진 한 장의 손잡이도 손가락으로 끌린다(같은 종류 확인)', async ({page}) => {
    await open(page, doc([para('윗글'), {type: 'image', attrs: {src: 'share:p1', alt: '', width: 300}}, para('아랫글')]));
    await page.locator('.ed-input .ed-photo').nth(0).tap();
    const f = await finger(page), before = (await page.locator('.ed-input .ed-photo').nth(0).boundingBox()).width;
    await f.drag(await center(handleOf(page, 0)), -40);
    const after = (await page.locator('.ed-input .ed-photo').nth(0).boundingBox()).width;
    expect(after).toBeLessThan(before - 30);
  });

  test('2장 줄도 같은 길로 되고, 읽기 화면에서도 같은 크기다', async ({page}) => {
    await open(page, side(2));
    await page.locator('.ed-input .ed-photo').nth(0).tap();
    const f = await finger(page);
    await f.drag(await center(handleOf(page, 0)), -50);
    const after = await widths(page);
    expect(after[0]).toBe(after[1]);
    await page.evaluate(() => { window.renderOut(); });
    const out = await page.locator('#out .ed-photo-row .ed-photo').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().width)));
    expect(out).toEqual(after);
  });

  test('위아래 묶음(4칸 폭이 좁은 줄)도 손가락으로 모서리를 끌면 크기가 바뀌고 접힌 사진도 같다', async ({page}) => {
    await open(page, stack(4, 5, {tile: 100}));
    await page.locator('.ed-input .ed-photo').nth(0).tap();
    const f = await finger(page), grab = page.locator('.ed-input .ed-stack-grab-corner');
    await expect(grab).toBeVisible();
    const before = (await widths(page))[0];
    await f.drag(await center(grab), -30);
    expect((await widths(page))[0]).toBeLessThan(before - 5);
    const t = await tileOf(page);
    expect(t).not.toBeNull();
    // 접힌(숨은) 사진도 같은 칸 크기: 펼쳐서 모두 같은지
    await page.locator('.ed-input .ed-stack-more').click();
    const all = await widths(page);
    expect(new Set(all).size).toBe(1);
  });
});

test.describe('PC 1280 마우스', () => {
  test.use({viewport: {width: 1280, height: 800}});
  test('줄 안 사진 한 장을 끌면 줄 전체가 같은 크기가 되고, Esc면 모두 제자리다', async ({page}) => {
    await open(page, side(6));
    await page.locator('.ed-input .ed-photo').nth(2).click();
    const h = page.locator('.ed-input .ed-photo').nth(2).locator('.ed-photo-handle');
    const c = await center(h), before = await widths(page);
    await page.mouse.move(c.x, c.y); await page.mouse.down();
    await page.mouse.move(c.x - 40, c.y, {steps: 6});
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await widths(page)).toEqual(before);
    expect(await saved(page)).toEqual([0, 0, 0, 0, 0, 0]);
    await page.locator('.ed-input .ed-photo').nth(2).click();
    const c2 = await center(h);
    await page.mouse.move(c2.x, c2.y); await page.mouse.down();
    await page.mouse.move(c2.x - 50, c2.y, {steps: 6});
    await page.mouse.up();
    const after = await widths(page);
    expect(after[0]).toBeLessThan(before[0] - 20);
    expect(new Set(after).size).toBe(1);
    expect(await saved(page)).toEqual(after);
    await page.keyboard.press('Control+z');
    expect(await saved(page)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
