// NOTE-그림블록(노션 방식 ②): 사진 붙이기. 사진 손잡이(⠿)를 다른 사진 위로 끌어 놓을 때 — 옆(왼·오른 가장자리, 세로선)이면 그 사진과 나란히(묶음),
// 위·아래(가운데, 가로선)이면 그 사진 위·아래 줄로 이동. 묶음 안 사진은 끌어 꺼내 따로 놓기·묶음 안 순서 바꾸기. Esc 취소, ↶ 한 번에 한 동작,
// 묶음 폭이 한 줄을 넘으면 칸 폭 이하로 줄여 저장. 파일·구분선·표·글 블록은 사진 옆으로 붙지 않는다. 폰은 꾹 눌러 끌기. 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const img = (i, width) => ({type: 'image', attrs: {src: `share:p${i}`, alt: '', ...(width ? {width} : {})}});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const doc = (...nodes) => ({v: 'ed1', doc: {type: 'doc', content: nodes}});
const content = page => page.evaluate(() => window.ed.getValue().doc.content);
const kinds = async page => (await content(page)).map(n => (n.type === 'image' ? `p${n.attrs.src.slice(-1)}` : n.type === 'photo_row' ? `[${n.content.map(c => 'p' + c.attrs.src.slice(-1)).join(',')}]` : n.content?.[0]?.text || n.type));
const GROUP = doc(para('윗글'), img(1, 200), img(2, 200), img(3, 200), para('아랫글'));

async function open(page, d = GROUP, query = 'photos=1&blocks=off') {
  await page.goto(`${fixture}?${query}&doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}
const photo = (page, n) => page.locator('.ed-input .ed-photo').nth(n);
const center = b => ({x: b.x + b.width / 2, y: b.y + b.height / 2});
// 사진 n을 눌러 고른 뒤 손잡이를 잡아, (x, y)로 끌고(놓지 않음 = release false) 선·상태를 본다.
async function grab(page, n) {
  await photo(page, n).click();
  // 손잡이가 방금 고른 사진 옆으로 옮겨 온 뒤에 잡는다(앞 끌기가 남긴 자리에서 잡지 않게).
  await expect.poll(async () => { const g = await page.locator('.ed-grip').boundingBox(), p = await photo(page, n).boundingBox(); return !!g && g.y >= p.y - 30 && g.y <= p.y + p.height; }).toBe(true);
  const g = await page.locator('.ed-grip').boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
}
async function dragTo(page, n, at, {release = true} = {}) {
  await grab(page, n);
  await page.mouse.move(at.x, at.y, {steps: 10});
  if (release) await page.mouse.up();
}
// 사진 m의 왼쪽·오른쪽 가장자리 안쪽 / 가운데 위·아래 반쪽 자리
const edge = async (page, m, side) => { const b = await photo(page, m).boundingBox(); return {x: side < 0 ? b.x + 8 : b.x + b.width - 8, y: b.y + b.height / 2}; };
const mid = async (page, m, half) => { const b = await photo(page, m).boundingBox(); return {x: b.x + b.width / 2, y: half < 0 ? b.y + 6 : b.y + b.height - 6}; };

test.describe('PC 1280 사진 붙이기', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('사진 옆 가장자리에 놓으면 나란히(오른쪽·왼쪽), 선은 세로선, ↶ 한 번에 원래대로', async ({page}) => {
    await open(page);
    await grab(page, 0);
    await page.mouse.move((await edge(page, 1, 1)).x, (await edge(page, 1, 1)).y, {steps: 10});
    const line = page.locator('.ed-drop-line');
    await expect(line).toBeVisible();
    await expect(line).toHaveClass(/ed-drop-line-v/);
    const l = await line.boundingBox(), t = await photo(page, 1).boundingBox();
    expect(l.height).toBeGreaterThan(t.height - 4);
    expect(l.x).toBeGreaterThan(t.x + t.width - 6);
    await page.mouse.up();
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p2,p1]', 'p3', '아랫글']);
    await page.keyboard.press('Control+z');
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'p1', 'p2', 'p3', '아랫글']);
    // 왼쪽: 셋째 사진을 첫째 사진 왼쪽으로
    await dragTo(page, 2, await edge(page, 0, -1));
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p3,p1]', 'p2', '아랫글']);
  });

  test('사진 가운데 위·아래 반쪽에 놓으면 그 사진 위·아래 줄로 이동(가로선)', async ({page}) => {
    await open(page);
    await grab(page, 0);
    const down = await mid(page, 1, 1);
    await page.mouse.move(down.x, down.y, {steps: 10});
    await expect(page.locator('.ed-drop-line')).not.toHaveClass(/ed-drop-line-v/);
    await page.mouse.up();
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'p2', 'p1', 'p3', '아랫글']);
    await dragTo(page, 2, await mid(page, 0, -1)); // 셋째 → 맨 위 사진(p2) 윗줄
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'p3', 'p2', 'p1', '아랫글']);
  });

  test('묶음 옆에 더 붙이기, 묶음 안 순서 바꾸기, 묶음에서 끌어 꺼내 따로 놓기', async ({page}) => {
    await open(page, doc(para('윗글'), {type: 'photo_row', content: [img(1, 150), img(2, 150)]}, img(3, 200), para('아랫글')));
    await dragTo(page, 2, await edge(page, 1, 1)); // 셋째를 묶음 오른쪽에
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p1,p2,p3]', '아랫글']);
    await dragTo(page, 0, await edge(page, 2, 1)); // 묶음 안 순서: 첫째를 맨 오른쪽으로
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p2,p3,p1]', '아랫글']);
    const end = await page.locator('.ed-input p').last().boundingBox();
    await dragTo(page, 1, {x: end.x + 40, y: end.y + end.height + 2}); // 가운데(p3)를 맨 아래 줄로 꺼냄
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p2,p1]', '아랫글', 'p3', 'paragraph']);
    await page.keyboard.press('Control+z');
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p2,p3,p1]', '아랫글']);
  });

  test('묶음 가운데 사진을 골라도 마우스를 움직이면 선택이 풀리지 않는다(손잡이로 잡을 수 있다)', async ({page}) => {
    await open(page, doc(para('윗글'), {type: 'photo_row', content: [img(1, 150), img(2, 150), img(3, 150), img(4, 150)]}, para('아랫글')));
    for (const n of [1, 2, 1, 0, 3]) {
      await photo(page, n).click();
      const b = await photo(page, n).boundingBox();
      await page.mouse.move(b.x + b.width / 2 + 5, b.y + b.height / 2 + 5);
      await page.mouse.move(13, b.y + 12);
      await expect(page.locator('.ed-input .ProseMirror-selectednode')).toHaveCount(1);
      await expect(page.locator('.ed-grip')).toBeVisible();
    }
  });

  test('묶음에서 하나 꺼내 남은 하나는 다시 한 장 사진이 된다', async ({page}) => {
    await open(page, doc(para('윗글'), {type: 'photo_row', content: [img(1, 150), img(2, 150)]}, para('아랫글')));
    const top = await page.locator('.ed-input p').first().boundingBox();
    await dragTo(page, 0, {x: top.x + 40, y: top.y + 2}); // 윗글 위 줄로
    await expect.poll(() => kinds(page)).toEqual(['p1', '윗글', 'p2', '아랫글']);
  });

  test('Esc는 끌기 취소: 아무것도 바뀌지 않고 ↶ 기록도 늘지 않는다', async ({page}) => {
    await open(page);
    await grab(page, 0);
    const at = await edge(page, 1, 1);
    await page.mouse.move(at.x, at.y, {steps: 8});
    await expect(page.locator('.ed-drop-line')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.locator('.ed-drop-line')).toBeHidden();
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'p1', 'p2', 'p3', '아랫글']);
    await page.keyboard.press('Control+z'); // 되돌릴 것이 없다(문서 첫 상태)
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'p1', 'p2', 'p3', '아랫글']);
  });

  test('한 줄은 사진 4장까지: 가득 찬 묶음 옆에는 선이 없고 놓아도 그대로(안내만)', async ({page}) => {
    await open(page, doc(para('윗글'), {type: 'photo_row', content: [img(1, 100), img(2, 100), img(3, 100), img(4, 100)]}, img(5, 200), para('아랫글')));
    await grab(page, 4);
    const at = await edge(page, 3, 1);
    await page.mouse.move(at.x, at.y, {steps: 8});
    await expect(page.locator('.ed-drop-line')).toBeHidden();
    await page.mouse.up();
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p1,p2,p3,p4]', 'p5', '아랫글']);
    await expect(page.locator('.ed-status, .ed-note, [role=status]').filter({hasText: '4장까지'}).first()).toBeAttached();
  });

  test('붙인 묶음의 사진 폭 합이 한 줄 폭을 넘으면 칸 폭 이하로 줄여 저장한다', async ({page}) => {
    await open(page, doc(para('윗글'), img(1, 900), img(2, 900), para('아랫글')));
    await dragTo(page, 0, await edge(page, 1, 1));
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p2,p1]', '아랫글']);
    const widths = (await content(page))[1].content.map(c => c.attrs.width);
    const room = await page.locator('.ed-input').evaluate(el => { const cs = getComputedStyle(el); return el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); });
    expect(widths[0] + widths[1] + 4).toBeLessThanOrEqual(room);
    expect(widths[0]).toBeGreaterThan(200);
    const shown = await page.locator('.ed-input .ed-photo-row').boundingBox();
    const a = await photo(page, 0).boundingBox(), b = await photo(page, 1).boundingBox();
    expect(a.x + a.width).toBeLessThanOrEqual(shown.x + shown.width + 1);
    expect(Math.abs(a.width - widths[0])).toBeLessThan(3);
    expect(b.x + b.width).toBeLessThanOrEqual(shown.x + shown.width + 1);
    // 읽기 화면(공유 페이지와 같은 그리기)도 같은 폭
    await page.evaluate(() => window.renderOut());
    const read = await page.locator('#out .ed-photo-row .ed-photo').evaluateAll(els => els.map(e => e.style.width));
    expect(read).toEqual(widths.map(w => `${w}px`));
  });

  test('구분선·글 블록은 사진 옆에 붙지 않는다(줄 사이로만 옮겨진다)', async ({page}) => {
    await open(page, doc(para('윗글'), img(1, 200), {type: 'horizontal_rule'}, para('아랫글')), 'photos=1&blocks=on');
    const rule = page.locator('.ed-input hr').first();
    await rule.hover();
    const g = await page.locator('.ed-grip').boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    const at = await edge(page, 0, 1);
    await page.mouse.move(at.x, at.y, {steps: 10});
    await expect(page.locator('.ed-drop-line')).not.toHaveClass(/ed-drop-line-v/);
    await page.mouse.up();
    expect((await kinds(page)).some(k => k.startsWith('['))).toBe(false);
  });
});

test.describe('폰 412 꾹 눌러 끌기', () => {
  test.use({viewport: {width: 412, height: 800}, hasTouch: true, isMobile: true});

  test('사진을 꾹 눌러 다른 사진 옆으로 끌면 나란히', async ({page}) => {
    await open(page);
    const a = center(await photo(page, 0).boundingBox()), e = await edge(page, 1, 1);
    await page.evaluate(async ([a, e]) => {
      const target = document.elementFromPoint(a.x, a.y);
      const ev = (type, x, y, el) => el.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, composed: true, pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1}));
      ev('pointerdown', a.x, a.y, target);
      await new Promise(r => setTimeout(r, 650));
      for (let i = 1; i <= 8; i++) { const x = a.x + (e.x - a.x) * i / 8, y = a.y + (e.y - a.y) * i / 8; ev('pointermove', x, y, document.elementFromPoint(x, y) || target); await new Promise(r => setTimeout(r, 16)); }
      ev('pointerup', e.x, e.y, document.elementFromPoint(e.x, e.y) || target);
    }, [a, e]);
    await expect.poll(() => kinds(page)).toEqual(['윗글', '[p2,p1]', 'p3', '아랫글']);
  });
});
