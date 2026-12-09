// NOTE-사진칸자르기(요청 #3663 "노트 사진을 눌러 확대·축소하고 그 칸 크기에 맞게 잘라 쓴다. 원본 보존"):
// 사진 묶음(한 줄·위아래 묶음)·사진 옆 글의 4:3 칸 사진 → [자르기](우클릭·⠿ 메뉴) 또는 고른 사진을 한 번 더 누름 → 칸 비율 창에서 끌어 옮기고
// 확대·축소(두 손가락·휠·[−][+]·밀대·키보드) → [적용] = 사진 마디 값(zoom·posx·posy)만 노트 내용에 저장(새 파일 없음, 원본 그대로).
// 다시 열면 저장한 자리에서 시작하고 [처음으로]로 꽉 참·가운데. 취소·✕·Esc는 그대로. 읽기 그리기(ed-render — 노트 읽기·공유 페이지·블로그)도 같은 모양.
// 시험 틀 tests/app-e2e/ed-crop-fixture.html(합성 그림 640×480 = 4:3: 왼위 빨강·오른위 초록·왼아래 파랑·오른아래 노랑). PC 1280·폰 412.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-crop-fixture.html`;
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const pic = (src, attrs = {}) => ({type: 'image', attrs: {src, alt: '', ...attrs}});
const doc = content => ({v: 'ed1', doc: {type: 'doc', content}});
const ROW = (a = {}, b = {}) => doc([para('윗글'), {type: 'photo_row', content: [pic('drive:orig', a), pic('drive:orig2', b)]}, para('아랫글')]);
const STACK = doc([para('윗글'), {type: 'photo_row', attrs: {tile: 200}, content: [pic('drive:orig', {row: 0}), pic('drive:orig2', {row: 1})]}, para('아랫글')]);
const WRAP = doc([para('윗글'), pic('drive:orig', {wrap: 'left'}), para('옆 글 '.repeat(20)), para('아랫글')]);
const RED = [0xee, 0x22, 0x22], GREEN = [0x22, 0xbb, 0x22], BLUE = [0x22, 0x22, 0xee], YELLOW = [0xee, 0xee, 0x22];
const near = (px, want) => px.every((v, i) => Math.abs(v - want[i]) < 50);

const modal = page => page.locator('#noteFrameCropModal');
const frame = page => modal(page).locator('[data-nfc-frame]');
const photo = (page, n = 0) => page.locator('.ed-input .ed-photo').nth(n);
const cmd = (page, key) => page.locator(`.ed-block-menu [data-ed-block-cmd="${key}"]`);
const zoomText = page => modal(page).locator('[data-nfc-zoom]');
const apply = page => modal(page).locator('[data-sfm-ok]').click();
const images = page => page.evaluate(() => { const out = []; const walk = n => { if (n.type === 'image') out.push(n.attrs); (n.content || []).forEach(walk); }; walk(window.ed.getValue().doc); return out; });
const look = a => ({zoom: a.zoom ?? null, posx: a.posx ?? null, posy: a.posy ?? null, whole: a.whole ?? null}); // 값 없음 = 저장 안 함(문서 거르기가 null 칸을 뺀다)

async function open(page, d, {width = 1280} = {}) {
  await page.setViewportSize({width, height: 900});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(`${fixture}?doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.ed-input .ed-photo-img')].every(i => i.complete && i.naturalWidth > 0))).toBe(true);
  return errors;
}
async function ready(page) {
  await expect(modal(page)).toBeVisible();
  await expect(modal(page).locator('[data-nfc-stage]')).toBeVisible();
  await expect(modal(page).locator('[data-sfm-ok]')).toBeEnabled();
}
// PC: 사진 우클릭 → [자르기]
async function openByMenu(page, n = 0) {
  await photo(page, n).click({button: 'right'});
  await cmd(page, 'x:crop').click();
  await ready(page);
}
// 화면 한 부분의 색(화면 사진을 브라우저 캔버스로 읽음): fx·fy는 그 부분 안의 비율 자리.
async function colorsAt(page, locator, points) {
  const b = typeof locator.boundingBox === 'function' ? await locator.boundingBox() : locator;
  const shot = (await page.screenshot({clip: b})).toString('base64');
  return page.evaluate(async ({shot, points}) => {
    const im = new Image(); im.src = 'data:image/png;base64,' + shot; await im.decode();
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    return points.map(([fx, fy]) => [...g.getImageData(Math.floor((c.width - 1) * fx), Math.floor((c.height - 1) * fy), 1, 1).data.slice(0, 3)]);
  }, {shot, points});
}
const corners = [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]];
// 편집기 칸(사진 자리) 화면 위치: 그림 요소의 변환(키움)을 잠시 빼고 잰다(boundingBox는 키운 크기까지 넣는다). 고른 사진 아래 [+ 설명 추가]는 빼고 그림 자리만.
const cellOf = (page, n) => photo(page, n).locator('img').evaluate(i => { const t = i.style.transform; i.style.transform = 'none'; const r = i.getBoundingClientRect(); i.style.transform = t; return {x: r.left, y: r.top, width: r.width, height: r.height}; });
async function mouseDrag(page, from, dx, dy) {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, {steps: 8}); await page.mouse.up();
}
const center = b => ({x: b.x + b.width / 2, y: b.y + b.height / 2});

test.describe('PC 1280', () => {
  test('묶음 칸 사진의 [자르기]는 칸 비율(4:3) 창 — 손잡이 없이 사진을 옮기고 확대하는 창, 바꾸지 않고 [적용]하면 그대로', async ({page}) => {
    const errors = await open(page, ROW());
    await openByMenu(page, 1);
    const f = await frame(page).boundingBox();
    expect(Math.abs(f.width / f.height - 4 / 3)).toBeLessThan(0.02);
    await expect(modal(page).locator('[data-ncrop-h]')).toHaveCount(0); // 잘라 새 사진 만드는 창(손잡이 틀)이 아니다
    await expect(zoomText(page)).toHaveText('100%');
    await expect(modal(page).locator('[data-nfc-step="-"]')).toBeDisabled(); // 꽉 참보다 작게는 못 줄인다(칸에 빈 곳이 생기지 않게)
    await expect(frame(page)).toBeFocused(); // 키보드로 바로 조절
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await apply(page);
    await expect(modal(page)).toHaveCount(0);
    expect((await images(page)).map(look)).toEqual([{}, {}].map(look));
    expect(await page.evaluate(() => window.cropAdds.length)).toBe(0);
    expect(errors).toEqual([]);
  });

  test('[+]로 키우고 끌어 왼쪽 위로 옮겨 [적용] → 값만 저장(새 파일 없음)·칸에 그 모양(빨강만)·읽기 그리기도 같은 모양', async ({page}) => {
    const errors = await open(page, ROW());
    await openByMenu(page, 0);
    for (let i = 0; i < 4; i++) await modal(page).locator('[data-nfc-step="+"]').click();
    await expect(zoomText(page)).toHaveText('200%');
    // 창 안 칸에 보이는 것: 200%·가운데 = 네 색이 칸 네 귀퉁이에
    let px = await colorsAt(page, frame(page), corners);
    expect([near(px[0], RED), near(px[1], GREEN), near(px[2], BLUE), near(px[3], YELLOW)]).toEqual([true, true, true, true]);
    // 사진을 오른쪽 아래로 많이 끌면 왼쪽 위 끝에서 멈춘다(칸 밖 빈 곳이 보이지 않는다)
    await mouseDrag(page, center(await frame(page).boundingBox()), 600, 600);
    px = await colorsAt(page, frame(page), corners);
    expect(px.every(p => near(p, RED))).toBe(true);
    await apply(page);
    await expect(modal(page)).toHaveCount(0);
    const [a, b] = await images(page);
    expect(look(a)).toEqual({zoom: 200, posx: 0, posy: 0, whole: null});
    expect(look(b)).toEqual(look({}));
    expect(a.src).toBe('drive:orig'); // 원본 사진 그대로
    expect(await page.evaluate(() => window.cropAdds.length)).toBe(0);
    // 편집기 칸: 칸 크기는 그대로, 빨강만 보이고, 칸 밖(설명 자리·옆 사진)에 번지지 않는다
    // 칸 = 사진 자리(figure). 그림 요소의 boundingBox는 키운 변환까지 넣은 크기라 칸 크기는 변환 전 크기(offset)로 잰다.
    const cell = photo(page, 0);
    await expect(cell).toHaveClass(/ed-zoom/);
    px = await colorsAt(page, await cellOf(page, 0), corners);
    expect(px.every(p => near(p, RED))).toBe(true);
    const second = await colorsAt(page, await cellOf(page, 1), [[0.03, 0.25], [0.03, 0.75]]);
    expect([near(second[0], RED), near(second[1], BLUE)]).toEqual([true, true]); // 옆 사진(꽉 참) 왼쪽 끝은 제 색 그대로 — 첫 사진이 칸 밖으로 넘쳐 덮지 않음
    const size = await cell.locator('img').evaluate(i => [i.offsetWidth, i.offsetHeight]);
    expect(Math.abs(size[0] / size[1] - 4 / 3)).toBeLessThan(0.03); // 그림 자리(칸)는 4:3 그대로(커진 것은 그림 안에서만)
    const below = await colorsAt(page, page.locator('.ed-input p').nth(1), [[0.02, 0.5]]); // 아랫글 줄에도 번지지 않는다
    expect(near(below[0], RED)).toBe(false);
    // 읽기 그리기(노트 읽기·공유 페이지·블로그가 쓰는 ed-render): 같은 클래스·값
    const html = await page.evaluate(() => window.renderOut());
    expect(html).toMatch(/class="ed-photo[^"]*ed-zoom/);
    expect(html).toContain('--ed-z: 2');
    expect(html).toContain('--ed-pos-x: 0%');
    expect(errors).toEqual([]);
  });

  test('다시 열면 저장한 자리에서 시작하고(원본 전체가 남아 있음), [처음으로] → [적용]하면 값이 지워진다', async ({page}) => {
    await open(page, ROW({zoom: 200, posx: 0, posy: 0}));
    await expect(photo(page, 0)).toHaveClass(/ed-zoom/);
    await openByMenu(page, 0);
    await expect(zoomText(page)).toHaveText('200%');
    await expect(modal(page).locator('[data-nfc-range]')).toHaveValue('200');
    const f = await frame(page).boundingBox(), im = await modal(page).locator('[data-nfc-img]').boundingBox();
    expect(Math.abs(im.x - f.x)).toBeLessThan(2); expect(Math.abs(im.y - f.y)).toBeLessThan(2); // 왼쪽 위 자리
    expect(Math.abs(im.width - f.width * 2)).toBeLessThan(3); // 칸 밖으로 넘친 원본 나머지도 창에 있다(어둡게)
    await modal(page).locator('[data-nfc-reset]').click();
    await expect(zoomText(page)).toHaveText('100%');
    const px = await colorsAt(page, frame(page), corners);
    expect([near(px[0], RED), near(px[1], GREEN), near(px[2], BLUE), near(px[3], YELLOW)]).toEqual([true, true, true, true]);
    await apply(page);
    await expect(modal(page)).toHaveCount(0);
    expect(look((await images(page))[0])).toEqual({zoom: null, posx: null, posy: null, whole: null});
    await expect(photo(page, 0)).not.toHaveClass(/ed-zoom/);
  });

  test('[취소]·✕·Esc는 아무것도 바꾸지 않고, ↶ 한 번에 자르기 전 모습', async ({page}) => {
    await open(page, ROW({posx: 20}));
    for (const close of ['cancel', 'x', 'esc']) {
      await openByMenu(page, 0);
      await modal(page).locator('[data-nfc-step="+"]').click();
      await expect(zoomText(page)).toHaveText('125%');
      if (close === 'cancel') await modal(page).locator('[data-sfm-cancel]').click();
      else if (close === 'x') await modal(page).locator('[data-sfm-close]').click();
      else await page.keyboard.press('Escape');
      await expect(modal(page)).toHaveCount(0);
      expect(look((await images(page))[0])).toEqual({zoom: null, posx: 20, posy: null, whole: null});
    }
    await openByMenu(page, 0);
    await modal(page).locator('[data-nfc-step="+"]').click();
    await apply(page);
    await expect.poll(async () => (await images(page))[0].zoom).toBe(125);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => look((await images(page))[0])).toEqual({zoom: null, posx: 20, posy: null, whole: null});
  });

  test('휠은 가리킨 자리를 중심으로 키운다(왼쪽 위를 가리키면 왼쪽 위가 남음)', async ({page}) => {
    await open(page, ROW());
    await openByMenu(page, 0);
    const f = await frame(page).boundingBox();
    await page.mouse.move(f.x + f.width * 0.1, f.y + f.height * 0.1);
    for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, -100); }
    await expect.poll(async () => Number((await zoomText(page).innerText()).replace('%', ''))).toBeGreaterThan(150);
    const px = await colorsAt(page, frame(page), [[0.02, 0.02], [0.3, 0.3]]);
    expect(px.every(p => near(p, RED))).toBe(true);
    await apply(page);
    const a = (await images(page))[0];
    expect(a.zoom).toBeGreaterThan(150);
    expect(a.posx).toBeLessThan(30); expect(a.posy).toBeLessThan(30);
  });

  test('키보드만으로: 창이 열리면 칸에 초점 → +로 키우고 화살표로 옮기고 0으로 처음, 밀대도 화살표로', async ({page}) => {
    await open(page, ROW());
    await photo(page, 0).click({button: 'right'});
    await page.keyboard.press('ArrowDown'); // 메뉴도 키보드로(↑↓·Enter)
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest?.('.ed-block-menu') ? 1 : 0)).toBe(1);
    await cmd(page, 'x:crop').focus(); await page.keyboard.press('Enter');
    await ready(page);
    await expect(frame(page)).toBeFocused();
    for (let i = 0; i < 4; i++) await page.keyboard.press('+');
    await expect(zoomText(page)).toHaveText('200%');
    await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowUp'); await page.keyboard.press('Shift+ArrowUp'); await page.keyboard.press('Shift+ArrowUp');
    const px = await colorsAt(page, frame(page), corners);
    expect(px.every(p => near(p, RED))).toBe(true); // 칸을 왼쪽 위로 = 왼쪽 위(빨강)
    await page.keyboard.press('0');
    await expect(zoomText(page)).toHaveText('100%');
    // Tab으로 [−]·밀대·[+]·[처음으로]에 차례로 닿고, 밀대는 화살표로 움직인다
    await modal(page).locator('[data-nfc-range]').focus();
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    await expect(zoomText(page)).toHaveText('110%');
    await expect(modal(page).locator('[data-nfc-step="+"]')).toHaveAttribute('aria-label', '확대');
    await expect(frame(page)).toHaveAttribute('aria-label', /자를 칸: 110%/);
    await modal(page).locator('[data-sfm-ok]').focus(); await page.keyboard.press('Enter');
    await expect(modal(page)).toHaveCount(0);
    expect((await images(page))[0].zoom).toBe(110);
  });

  test('마우스: 사진을 두 번 누르면(더블클릭) 자르기 창, 고른 사진을 한 번 더 누르는 것만으로는 열리지 않는다', async ({page}) => {
    await open(page, ROW());
    await photo(page, 1).locator('img').click();
    await expect(photo(page, 1)).toHaveClass(/ProseMirror-selectednode/);
    await page.waitForTimeout(600); // 더블클릭으로 묶이지 않게 사이를 둔다
    await photo(page, 1).locator('img').click(); // 고른 사진 다시 한 번(손잡이·⠿ 잡기 전 흔한 누름)
    await page.waitForTimeout(300);
    await expect(modal(page)).toHaveCount(0);
    await photo(page, 1).locator('img').dblclick();
    await ready(page);
    await modal(page).locator('[data-nfc-step="+"]').click();
    await apply(page);
    expect((await images(page)).map(a => a.zoom ?? null)).toEqual([null, 125]); // 누른 그 사진만
  });

  test('위아래 묶음·사진 옆 글의 칸도 같은 창이고, 전체 보이기를 켠 사진은 적용하면 칸에 맞춘 모양이 된다', async ({page}) => {
    await open(page, STACK);
    await openByMenu(page, 1);
    for (let i = 0; i < 4; i++) await modal(page).locator('[data-nfc-step="+"]').click();
    await mouseDrag(page, center(await frame(page).boundingBox()), -600, -600); // 오른쪽 아래 끝
    await apply(page);
    expect(look((await images(page))[1])).toEqual({zoom: 200, posx: 100, posy: 100, whole: null});
    let px = await colorsAt(page, await cellOf(page, 1), corners);
    expect(px.every(p => near(p, YELLOW))).toBe(true);

    await open(page, WRAP);
    await openByMenu(page, 0);
    await modal(page).locator('[data-nfc-step="+"]').click();
    await apply(page);
    expect((await images(page))[0].zoom).toBe(125);
    await expect(photo(page, 0)).toHaveClass(/ed-zoom/);

    await open(page, ROW({whole: 1333}));
    await openByMenu(page, 0);
    await modal(page).locator('[data-nfc-step="+"]').click();
    await apply(page);
    expect(look((await images(page))[0])).toEqual({zoom: 125, posx: null, posy: null, whole: null});
    await expect(photo(page, 0)).not.toHaveClass(/ed-whole/);
    px = await colorsAt(page, await cellOf(page, 0), [[0.05, 0.05], [0.85, 0.8]]); // 오른쪽 아래 모서리는 크기 손잡이 자리라 피한다
    expect([near(px[0], RED), near(px[1], YELLOW)]).toEqual([true, true]);
  });

  test('사진을 못 받으면 같은 자리 회색 칸에 ↻(조작·[적용] 잠김), ↻를 누르면 그 사진만 다시 받아 같은 크기 그대로 보인다', async ({page}) => {
    await open(page, ROW());
    await page.evaluate(() => { window.cropLoad = 'fail'; });
    await photo(page, 0).click({button: 'right'});
    await cmd(page, 'x:crop').click();
    const stage = modal(page).locator('[data-nfc-stage]');
    await expect(stage).toHaveAttribute('data-img-state', 'failed');
    await expect(modal(page).locator('[data-sfm-ok]')).toBeDisabled();
    await expect(modal(page).locator('[data-nfc-reset]')).toBeDisabled();
    const before = await stage.boundingBox(), frameBefore = await frame(page).boundingBox();
    await page.evaluate(() => { window.cropLoad = 'ok'; });
    await stage.locator('[data-img-retry]').click();
    await ready(page);
    await expect(stage).toHaveAttribute('data-img-state', 'shown');
    expect(await stage.boundingBox()).toEqual(before); // 열 때 그린 자리 그대로(받은 뒤 크기가 바뀌지 않음)
    expect(await frame(page).boundingBox()).toEqual(frameBefore);
    await expect(frame(page)).toBeFocused();
  });

  test('혼자 놓인 사진의 [자르기]는 지금처럼 잘라 새 사진으로(손잡이 틀 창)', async ({page}) => {
    await open(page, doc([para('윗글'), pic('drive:orig', {width: 320}), para('아랫글')]));
    await photo(page, 0).click({button: 'right'});
    await cmd(page, 'x:crop').click();
    await expect(page.locator('#noteCropModal')).toBeVisible();
    await expect(modal(page)).toHaveCount(0);
  });
});

test.describe('폰 412 (손가락)', () => {
  test.use({viewport: {width: 412, height: 860}, hasTouch: true, isMobile: true});
  // 손가락 두 개 손짓(pointerType touch): 칸 가운데를 사이에 두고 두 손가락 거리(반쪽)를 from → to로(크면 벌림 = 확대, 작으면 오므림 = 축소).
  async function pinch(page, from, to) {
    const f = await frame(page).boundingBox(), cx = f.x + f.width / 2, cy = f.y + f.height / 2;
    await page.evaluate(async ({cx, cy, from, to}) => {
      const t = document.querySelector('[data-nfc-frame]');
      const pe = (type, id, x, y) => t.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1}));
      pe('pointerdown', 1, cx - from, cy); pe('pointerdown', 2, cx + from, cy);
      for (let k = 1; k <= 6; k++) { const d = from + (to - from) * (k / 6); pe('pointermove', 1, cx - d, cy); pe('pointermove', 2, cx + d, cy); await new Promise(r => setTimeout(r, 16)); }
      pe('pointerup', 1, cx - to, cy); pe('pointerup', 2, cx + to, cy);
    }, {cx, cy, from, to});
  }
  async function swipe(page, dx, dy) {
    const f = await frame(page).boundingBox(), cx = f.x + f.width / 2, cy = f.y + f.height / 2;
    await page.evaluate(async ({cx, cy, dx, dy}) => {
      const t = document.querySelector('[data-nfc-frame]');
      const pe = (type, x, y) => t.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1}));
      pe('pointerdown', cx, cy); for (let k = 1; k <= 6; k++) { pe('pointermove', cx + dx * k / 6, cy + dy * k / 6); await new Promise(r => setTimeout(r, 16)); } pe('pointerup', cx + dx, cy + dy);
    }, {cx, cy, dx, dy});
  }

  test('사진을 눌러 고르고 ⠿ 메뉴 [자르기] → 전체 화면 창, 두 손가락으로 키우고 한 손가락으로 옮겨 [적용]', async ({page}) => {
    const errors = await open(page, ROW(), {width: 412});
    await photo(page, 0).locator('img').tap();
    await page.getByRole('button', {name: '블록 메뉴', exact: true}).first().tap();
    await cmd(page, 'x:crop').tap();
    await ready(page);
    const card = await modal(page).locator('.sfm-card').boundingBox();
    expect(card.width).toBeGreaterThanOrEqual(411);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const f = await frame(page).boundingBox();
    expect(f.x).toBeGreaterThanOrEqual(0); expect(f.x + f.width).toBeLessThanOrEqual(412);
    expect(Math.abs(f.width / f.height - 4 / 3)).toBeLessThan(0.02);
    const ok = await modal(page).locator('[data-sfm-ok]').boundingBox();
    expect(ok.y + ok.height).toBeLessThanOrEqual(860); // [적용]이 화면 안
    await pinch(page, 20, 100); // 다섯 배로 벌림 → 최대 400%까지
    const z = Number((await zoomText(page).innerText()).replace('%', ''));
    expect(z).toBeGreaterThan(150);
    await swipe(page, 1200, 1200); // 오른쪽 아래로 많이 = 왼쪽 위 끝에서 멈춤
    const px = await colorsAt(page, frame(page), corners);
    expect(px.every(p => near(p, RED))).toBe(true);
    await modal(page).locator('[data-sfm-ok]').tap();
    await expect(modal(page)).toHaveCount(0);
    const a = (await images(page))[0];
    expect(a.zoom).toBe(z);
    expect([a.posx, a.posy]).toEqual([0, 0]);
    expect(await page.evaluate(() => window.cropAdds.length)).toBe(0);
    expect(errors).toEqual([]);
  });

  test('고른 사진을 한 번 더 누르면 창이 열리고, 다시 열면 저장한 배율에서 시작 · 오므리면 꽉 참 아래로는 안 줄어든다', async ({page}) => {
    await open(page, ROW({zoom: 300, posx: 100, posy: 0}), {width: 412});
    await photo(page, 0).tap(); // 칸 가운데(키운 그림은 칸 밖이 잘려 있어 칸 자리만 눌린다)
    await expect(photo(page, 0)).toHaveClass(/ProseMirror-selectednode/);
    await photo(page, 0).tap();
    await ready(page);
    await expect(zoomText(page)).toHaveText('300%');
    let px = await colorsAt(page, frame(page), corners);
    expect(px.every(p => near(p, GREEN))).toBe(true); // 오른쪽 위
    await pinch(page, 150, 10);
    await expect(zoomText(page)).toHaveText('100%');
    px = await colorsAt(page, frame(page), corners);
    expect([near(px[0], RED), near(px[3], YELLOW)]).toEqual([true, true]);
    await modal(page).locator('[data-sfm-cancel]').tap();
    expect(look((await images(page))[0])).toEqual({zoom: 300, posx: 100, posy: 0, whole: null});
  });
});
