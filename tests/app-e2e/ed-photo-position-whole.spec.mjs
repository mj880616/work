// NOTE-사진위치(2026-12-07, 요청 #3703): 세로로 긴 사진이 4:3 칸에 잘릴 때 ① 사진을 끌어 보이는 부분을 옮기고 ② '전체 보이기'로 높이를 다 보이게(폭은 줄어듦).
// 값은 사진 마디 속성(posx·posy·whole)으로 노트 내용에 저장되고, 읽기 화면(ed-render)도 같은 모양으로 그린다. 공용 편집기 시험 문서·합성 사진만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const img = (i, extra = {}) => ({type: 'image', attrs: {src: `share:p${i}`, alt: '', ...extra}});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const doc = content => ({v: 'ed1', doc: {type: 'doc', content}});
const ROW = doc([para('윗글'), {type: 'photo_row', content: [img(1, {width: 200}), img(2, {width: 200})]}, para('아랫글')]);
const STACK = doc([para('윗글'), {type: 'photo_row', attrs: {tile: 200}, content: [img(1, {row: 0}), img(2, {row: 1})]}, para('아랫글')]);
const WRAP = doc([para('윗글'), img(1, {wrap: 'left'}), para('옆 글'), para('아랫글')]);
const SINGLE = doc([para('윗글'), img(1), img(2), para('아랫글')]);
const saved = page => page.evaluate(() => window.ed.getValue().doc);
const imgs = page => saved(page).then(d => { const out = []; const walk = n => { if (n.type === 'image') out.push(n.attrs); (n.content || []).forEach(walk); }; walk(d); return out; });
async function open(page, d) {
  await page.goto(`${fixture}?photos=1&tall=1&blocks=off&doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.ed-input .ed-photo-img')].every(i => i.naturalWidth > 0 && i.complete))).toBe(true);
}
const photo = (page, n) => page.locator('.ed-input .ed-photo').nth(n);
const cmd = (page, key) => page.locator(`.ed-block-menu [data-ed-block-cmd="${key}"]`);
const box = async loc => (await loc.boundingBox());
const pickMenu = async (page, n, key) => { await photo(page, n).click({button: 'right'}); await cmd(page, key).click(); };

const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
async function doneChecks(page, n) {
  const fig = photo(page, n), done = fig.locator('.ed-pos-done'), add = fig.locator('.ed-photo-cap-add');
  await expect(done).toBeVisible();
  expect(await done.evaluate(e => getComputedStyle(e).borderTopWidth)).toBe('0px'); // 테두리 없는 단추(A안)
  const d = await box(done);
  expect(await add.evaluate(e => getComputedStyle(e).opacity)).toBe('0'); // 옮기는 중에는 설명 단추가 안 보이고 눌리지도 않는다
  expect(overlap(d, await box(add))).toBe(false); // 자리도 겹치지 않는다
  const handle = fig.locator('.ed-photo-handle');
  if (await handle.isVisible()) expect(overlap(d, await box(handle))).toBe(false);
  const f = await box(fig); // 사진 안쪽 위 모서리
  expect(d.y).toBeLessThan(f.y + f.height / 2);
}

test.describe('PC 1280', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('줄 안 사진의 우클릭 메뉴에 [보이는 부분 옮기기]와 [전체 보이기]가 있고, 혼자 놓인 사진에는 없다', async ({page}) => {
    await open(page, ROW);
    await photo(page, 0).click({button: 'right'});
    await expect(cmd(page, 'x:pos')).toBeVisible();
    await expect(cmd(page, 'x:whole')).toBeVisible();
    await expect(cmd(page, 'x:whole')).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await open(page, SINGLE);
    await photo(page, 0).click({button: 'right'});
    await expect(cmd(page, 'x:crop')).toHaveCount(0); // 합성 시험 문서는 자르기 길이 없다
    await expect(cmd(page, 'x:pos')).toHaveCount(0);
    await expect(cmd(page, 'x:whole')).toHaveCount(0);
  });

  test('[보이는 부분 옮기기] 뒤 사진을 아래로 끌면 위쪽이 보이고(posy가 작아짐) 노트 내용에 저장된다', async ({page}) => {
    await open(page, ROW);
    await pickMenu(page, 0, 'x:pos');
    const fig = photo(page, 0), b = await box(fig.locator('img'));
    await expect(fig).toHaveClass(/ed-pos-mode/);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 40, {steps: 4});
    await page.mouse.up();
    const [a0, a1] = await imgs(page);
    expect(a0.posy).toBeLessThan(50);
    expect(a0.posx).toBeUndefined();
    expect(a1.posy).toBeUndefined(); // 다른 사진은 그대로
    expect(await fig.locator('img').evaluate(i => getComputedStyle(i).objectPosition)).toMatch(/50% \d+(\.\d+)?%/);
  });

  test('위로 끌면 아래쪽이 보이고(posy가 커짐), 끌어도 사진 순서·폭은 그대로다', async ({page}) => {
    await open(page, ROW);
    await pickMenu(page, 1, 'x:pos');
    const b = await box(photo(page, 1).locator('img'));
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 30, {steps: 3});
    await page.mouse.up();
    const [a0, a1] = await imgs(page);
    expect(a1.posy).toBeGreaterThan(50);
    expect([a0.src, a1.src]).toEqual(['share:p1', 'share:p2']);
    expect([a0.width, a1.width]).toEqual([200, 200]);
  });

  test('끌기는 칸 밖으로 넘치는 길이만큼만 움직인다(많이 끌면 맨 위 0)', async ({page}) => {
    await open(page, ROW);
    await pickMenu(page, 0, 'x:pos');
    const b = await box(photo(page, 0).locator('img'));
    await page.mouse.move(b.x + 20, b.y + 20);
    await page.mouse.down();
    await page.mouse.move(b.x + 20, b.y + 600, {steps: 5});
    await page.mouse.up();
    expect((await imgs(page))[0].posy).toBe(0);
  });

  test('화살표 키로도 옮기고 Esc로 끝낸다(끝나면 끌어도 값이 안 바뀐다)', async ({page}) => {
    await open(page, ROW);
    await pickMenu(page, 0, 'x:pos');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect((await imgs(page))[0].posy).toBe(60);
    await page.keyboard.press('Escape');
    await expect(photo(page, 0)).not.toHaveClass(/ed-pos-mode/);
    await expect(page.locator('.ed-pos-done')).toHaveCount(0);
  });

  test('[완료] 단추는 테두리가 없고 [+ 설명 추가]와 겹치지 않는다(묶음·위아래 묶음·사진 옆 글)', async ({page}) => {
    for (const [d, key] of [[ROW, 'row'], [STACK, 'stack'], [WRAP, 'wrap']]) {
      await open(page, d);
      await pickMenu(page, 0, 'x:pos');
      await expect(photo(page, 0)).toHaveClass(/ed-pos-mode/);
      await doneChecks(page, 0);
      await page.locator('.ed-pos-done').click();
      await expect(page.locator('.ed-pos-done'), key).toHaveCount(0);
    }
  });

  test('[완료]를 누르면 끝난다', async ({page}) => {
    await open(page, ROW);
    await pickMenu(page, 0, 'x:pos');
    await page.locator('.ed-pos-done').click();
    await expect(photo(page, 0)).not.toHaveClass(/ed-pos-mode/);
  });

  test('50(가운데)으로 돌아오면 값을 저장하지 않는다', async ({page}) => {
    await open(page, ROW);
    await pickMenu(page, 0, 'x:pos');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    expect((await imgs(page))[0].posy).toBeUndefined();
  });

  test('전체 보이기: 켜면 높이는 그대로 폭이 줄고 사진이 다 보이며, 다시 누르면 처음으로 돌아온다', async ({page}) => {
    await open(page, ROW);
    const before = await box(photo(page, 0).locator('img'));
    await pickMenu(page, 0, 'x:whole');
    const a0 = (await imgs(page))[0];
    expect(a0.whole).toBe(667); // 300 ÷ 450
    const after = await box(photo(page, 0).locator('img'));
    expect(Math.abs(after.height - before.height)).toBeLessThan(1.5); // 높이는 그대로
    expect(after.width).toBeLessThan(before.width - 20);               // 폭만 줄어듦
    expect(Math.abs(after.width / after.height - 2 / 3)).toBeLessThan(0.02); // 사진 원래 비율 = 잘리지 않음
    expect(await photo(page, 0).locator('img').evaluate(i => getComputedStyle(i).objectFit)).toBe('contain');
    const second = await box(photo(page, 1).locator('img'));
    expect(Math.abs(second.height - before.height)).toBeLessThan(1.5); // 옆 사진과 높이가 같다
    await photo(page, 0).click({button: 'right'});
    await expect(cmd(page, 'x:whole')).toHaveAttribute('aria-checked', 'true');
    await expect(cmd(page, 'x:pos')).toBeDisabled();
    await cmd(page, 'x:whole').click();
    expect((await imgs(page))[0].whole).toBeUndefined();
    const back = await box(photo(page, 0).locator('img'));
    expect(Math.abs(back.width - before.width)).toBeLessThan(1.5);
  });

  test('폭이 없던 줄도 전체 보이기를 켜면 줄 사진 폭이 저장돼 옆 사진과 높이가 같다', async ({page}) => {
    await open(page, doc([{type: 'photo_row', content: [img(1), img(2)]}]));
    const before = await box(photo(page, 0).locator('img'));
    await pickMenu(page, 0, 'x:whole');
    const [a0, a1] = await imgs(page);
    expect(a0.width).toBeGreaterThan(48);
    expect(a1.width).toBeGreaterThan(48);
    const h0 = (await box(photo(page, 0).locator('img'))).height, h1 = (await box(photo(page, 1).locator('img'))).height;
    expect(Math.abs(h0 - h1)).toBeLessThan(1.5);
    expect(Math.abs(h0 - before.height)).toBeLessThan(1.5);
  });

  test('위아래 묶음: 전체 보이기는 칸 높이 그대로 폭이 줄고, 사진 옆 글: 칸 폭 그대로 사진 비율대로 길어진다', async ({page}) => {
    await open(page, STACK);
    const before = await box(photo(page, 0).locator('img'));
    await pickMenu(page, 0, 'x:whole');
    const after = await box(photo(page, 0).locator('img'));
    expect(Math.abs(after.height - before.height)).toBeLessThan(1.5);
    expect(after.width).toBeLessThan(before.width - 20);
    await open(page, WRAP);
    const w0 = await box(photo(page, 0).locator('img'));
    await pickMenu(page, 0, 'x:whole');
    const w1 = await box(photo(page, 0).locator('img'));
    expect(Math.abs(w1.width - w0.width)).toBeLessThan(1.5);
    expect(w1.height).toBeGreaterThan(w0.height + 20);
  });

  test('⠿ 블록 메뉴의 사진 줄에서도 켜고 끌 수 있다(같은 항목)', async ({page}) => {
    await open(page, ROW);
    await photo(page, 1).click();
    await page.locator('.ed-grip').click();
    await expect(cmd(page, 'x:pos')).toBeVisible();
    await cmd(page, 'x:whole').click();
    const [a0, a1] = await imgs(page);
    expect(a0.whole).toBeUndefined();
    expect(a1.whole).toBe(667); // 고른(둘째) 사진에만
  });

  test('저장한 내용을 다시 열어도 같은 모양이고, 읽기 화면(ed-render)도 같은 값으로 그린다', async ({page}) => {
    const withLook = doc([{type: 'photo_row', content: [img(1, {width: 200, posy: 20}), img(2, {width: 200, whole: 667})]}]);
    await open(page, withLook);
    const kept = await imgs(page);
    expect(kept[0].posy).toBe(20);
    expect(kept[1].whole).toBe(667);
    expect(await photo(page, 0).evaluate(f => f.style.getPropertyValue('--ed-pos-y'))).toBe('20%');
    await expect(photo(page, 1)).toHaveClass(/ed-whole/);
    // 읽는 쪽: 같은 문서를 ed-render로 그린다(공유 페이지·블로그·노트 읽기가 쓰는 부품).
    await page.setContent('<link rel="stylesheet" href="' + appOrigin + '/app/ed-doc.css"><div id="r"></div>');
    const html = await page.evaluate(async ([origin, d]) => {
      const m = await import(origin + '/app/ed-render.mjs');
      const host = document.getElementById('r');
      host.appendChild(m.renderDoc(d, {}));
      return host.innerHTML;
    }, [appOrigin, withLook]);
    expect(html).toContain('--ed-pos-y: 20%');
    expect(html).toContain('ed-whole');
    expect(html).toContain('--ed-ar: 0.667');
    expect(html).toContain('--ed-h:');
  });

  test('옛 노트(값 없음)는 지금 모양 그대로다: 칸에 맞춰 자르고 가운데를 보인다', async ({page}) => {
    await open(page, ROW);
    const i = photo(page, 0).locator('img');
    expect(await i.evaluate(e => [getComputedStyle(e).objectFit, getComputedStyle(e).objectPosition])).toEqual(['cover', '50% 50%']);
    expect(await imgs(page)).toEqual([{src: 'share:p1', alt: '', width: 200}, {src: 'share:p2', alt: '', width: 200}]);
  });
});

test.describe('폰 412 (터치)', () => {
  test.use({viewport: {width: 412, height: 800}, hasTouch: true, isMobile: true});

  test('손가락으로 사진을 눌러 고르고 ⠿ 메뉴 → [보이는 부분 옮기기] → 손가락으로 끌어 옮긴다', async ({page}) => {
    await page.goto(`${fixture}?photos=1&tall=1&blocks=on&doc=${encodeURIComponent(JSON.stringify(ROW))}`);
    await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.ed-input .ed-photo-img')].every(i => i.naturalWidth > 0))).toBe(true);
    await photo(page, 0).locator('img').tap();
    await page.locator('.ed-grip').tap();
    await cmd(page, 'x:pos').tap();
    await expect(photo(page, 0)).toHaveClass(/ed-pos-mode/);
    // 손가락 끌기(pointerType touch): 아래로 → 위쪽이 보인다.
    await page.evaluate(async () => {
      const i = document.querySelector('.ed-input .ed-photo-img'), r = i.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const pe = (type, cy) => i.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: x, clientY: cy, button: 0, buttons: type === 'pointerup' ? 0 : 1}));
      pe('pointerdown', y); for (let k = 1; k <= 5; k++) { pe('pointermove', y + k * 8); await new Promise(res => setTimeout(res, 16)); } pe('pointerup', y + 40);
    });
    expect((await imgs(page))[0].posy).toBeLessThan(50);
    expect(await photo(page, 0).locator('img').evaluate(i => getComputedStyle(i).touchAction)).toBe('none');
    await page.locator('.ed-pos-done').tap();
    await expect(photo(page, 0)).not.toHaveClass(/ed-pos-mode/);
  });

  test('폰에서도 [완료] 단추는 테두리가 없고 [+ 설명 추가]와 겹치지 않는다', async ({page}) => {
    await page.goto(`${fixture}?photos=1&tall=1&blocks=on&doc=${encodeURIComponent(JSON.stringify(ROW))}`);
    await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.ed-input .ed-photo-img')].every(i => i.naturalWidth > 0))).toBe(true);
    await photo(page, 0).locator('img').tap();
    await page.locator('.ed-grip').tap();
    await cmd(page, 'x:pos').tap();
    await expect(photo(page, 0)).toHaveClass(/ed-pos-mode/);
    await doneChecks(page, 0);
  });

  test('폰에서도 [전체 보이기]가 되고 폭만 줄어든다', async ({page}) => {
    await page.goto(`${fixture}?photos=1&tall=1&blocks=on&doc=${encodeURIComponent(JSON.stringify(ROW))}`);
    await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.ed-input .ed-photo-img')].every(i => i.naturalWidth > 0))).toBe(true);
    const before = await box(photo(page, 0).locator('img'));
    await photo(page, 0).locator('img').tap();
    await page.locator('.ed-grip').tap();
    await cmd(page, 'x:whole').tap();
    const after = await box(photo(page, 0).locator('img'));
    expect(Math.abs(after.height - before.height)).toBeLessThan(1.5);
    expect(after.width).toBeLessThan(before.width - 10);
  });
});
