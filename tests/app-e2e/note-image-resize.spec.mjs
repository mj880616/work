// 노트 그림 크기 조절: 그림을 누르면 오른쪽 아래 손잡이, 끌면 가로(px)만 바뀌고 문서(image.width)에 저장된다. 서버는 가짜(편집기 시험 화면·공유 읽기 가짜).
import {test, expect} from '@playwright/test';
import {appOrigin, testOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const pic = (id, attrs = {}) => ({type: 'image', attrs: {src: `share:${id}`, alt: '', ...attrs}});
const docOf = (...content) => encodeURIComponent(JSON.stringify({v: 'ed1', doc: {type: 'doc', content}}));
async function open(page, ...content) {
  await page.goto(`${fixture}?photos=1&blocks=off&doc=${docOf(...content)}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await page.getByRole('textbox', {name: '본문'}).click();
}
const nodes = page => page.evaluate(() => window.ed.getValue().doc.content);
const figs = page => page.locator('.ed-input figure.ed-photo');
const widthOf = async loc => Math.round((await loc.boundingBox()).width);
async function select(page, index = 0) {
  const fig = figs(page).nth(index);
  await expect(fig.locator('img.ed-photo-img')).toBeVisible();
  await fig.locator('img.ed-photo-img').click();
  const handle = fig.locator('.ed-photo-handle');
  await expect(handle).toBeVisible();
  return {fig, handle};
}
async function dragBy(page, handle, dx, {up = true} = {}) {
  const b = await handle.boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, {steps: 4});
  await page.mouse.move(x + dx, y, {steps: 4});
  if (up) await page.mouse.up();
}

for (const [name, viewport] of [['PC 1280', {width: 1280, height: 800}], ['폰 412', {width: 412, height: 800}]]) {
  test.describe(name, () => {
    test.use({viewport});

    test('안 눌렀을 때는 손잡이가 안 보이고, 누르면 보인다', async ({page}) => {
      await open(page, pic('a'), {type: 'paragraph', attrs: {style: 'body2'}});
      await expect(page.locator('.ed-photo-handle')).toBeHidden();
      await select(page);
    });

    test('손잡이를 끌면 가로가 바뀌고 문서에 width로 저장된다(글 폭을 넘지 않고, 하한이 있다)', async ({page}) => {
      await open(page, pic('a'), {type: 'paragraph', attrs: {style: 'body2'}});
      const {fig, handle} = await select(page);
      const box = await widthOf(page.locator('.ProseMirror.ed-input'));
      await dragBy(page, handle, 160);
      const w = await widthOf(fig);
      expect(w).toBeGreaterThan(100);
      expect((await nodes(page))[0].attrs.width).toBe(w);
      // 한참 더 끌어도 글 폭보다 커지지 않는다.
      const again = await select(page);
      await dragBy(page, again.handle, 3000);
      expect(await widthOf(fig)).toBeLessThanOrEqual(box);
      // 한참 줄여도 하한(48) 밑으로 가지 않는다.
      const small = await select(page);
      const b = await small.handle.boundingBox();
      await page.mouse.move(b.x + 10, b.y + 10); await page.mouse.down(); await page.mouse.move(-500, b.y + 10, {steps: 5}).catch(() => {}); await page.mouse.up();
      expect((await nodes(page))[0].attrs.width).toBeGreaterThanOrEqual(48);
    });

    test('끄는 중 Esc는 저장 없이 제자리, 놓은 뒤 되돌리기는 원래 크기', async ({page}) => {
      await open(page, pic('a'), {type: 'paragraph', attrs: {style: 'body2'}});
      const {fig, handle} = await select(page);
      const before = await widthOf(fig);
      const changes = await page.evaluate(() => window.changes);
      await dragBy(page, handle, 120, {up: false});
      expect(await widthOf(fig)).not.toBe(before);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      expect(await widthOf(fig)).toBe(before);
      expect('width' in (await nodes(page))[0].attrs).toBe(false);
      expect(await page.evaluate(() => window.changes)).toBe(changes);
      // 다시 끌어 저장 → 되돌리기(Ctrl+Z)
      const again = await select(page);
      await dragBy(page, again.handle, 120);
      expect((await nodes(page))[0].attrs.width).toBeGreaterThan(0);
      await page.getByRole('textbox', {name: '본문'}).focus();
      await page.keyboard.press('Control+z');
      await expect.poll(async () => 'width' in (await nodes(page))[0].attrs).toBe(false);
      expect(await widthOf(fig)).toBe(before);
    });

    test('저장된 width로 다시 열면 같은 크기, width 없는 옛 그림은 지금 모양 그대로', async ({page}) => {
      await open(page, pic('a', {width: 200}), pic('b'));
      await expect(figs(page).first().locator('img.ed-photo-img')).toBeVisible();
      expect(await widthOf(figs(page).first())).toBe(200);
      await expect(figs(page).nth(1)).not.toHaveAttribute('style', /width/);
      expect('width' in (await nodes(page))[1].attrs).toBe(false);
      // 읽기 화면(renderDoc)도 같은 폭
      const html = await page.evaluate(() => window.renderOut());
      expect(html).toContain('width: 200px');
      expect((html.match(/width: \d+px/g) || []).length).toBe(1);
    });

    test('사진 나란히 안의 그림도 같은 조절이 된다', async ({page}) => {
      await open(page, {type: 'photo_row', content: [pic('a'), pic('b')]}, {type: 'paragraph', attrs: {style: 'body2'}});
      const {fig, handle} = await select(page, 1);
      const before = await widthOf(fig);
      await dragBy(page, handle, 60);
      const row = (await nodes(page))[0];
      expect(row.type).toBe('photo_row');
      expect(row.content[1].attrs.width).toBeGreaterThan(0);
      // S87-08: 줄 안 사진 한 장의 크기를 바꾸면 그 줄 전체가 같은 크기다
      expect(row.content[0].attrs.width).toBe(row.content[1].attrs.width);
      expect(await widthOf(fig)).not.toBe(before);
    });
    test('이미 폭이 저장된 그림도 눌러 선택되고, 두 번째 조절·삭제까지 된다', async ({page}) => {
      await open(page, pic('a', {width: 200}), {type: 'paragraph', attrs: {style: 'body2'}});
      const {fig, handle} = await select(page);
      expect(await widthOf(fig)).toBe(200);
      await dragBy(page, handle, 100);
      const w = await widthOf(fig);
      expect(w).toBeGreaterThan(200);
      expect((await nodes(page))[0].attrs.width).toBe(w);
      // 선택된 채 ⠿ 손잡이도 뜬다(블록 이동·삭제)
      await expect(page.locator('.ed-grip')).toBeVisible();
      await page.keyboard.press('Delete');
      expect((await nodes(page)).some(n => n.type === 'image')).toBe(false);
    });

    test('폭 없는 그림을 칸보다 크게 끌어도 저장 폭 = 화면 폭 ≤ 칸 폭', async ({page}) => {
      await open(page, pic('a'), {type: 'paragraph', attrs: {style: 'body2'}});
      const {fig, handle} = await select(page);
      await dragBy(page, handle, 3000);
      const w = await widthOf(fig), saved = (await nodes(page))[0].attrs.width;
      const inner = await page.locator('.ProseMirror.ed-input').evaluate(el => { const c = getComputedStyle(el); return Math.floor(el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)); });
      expect(saved).toBe(w);
      expect(saved).toBeLessThanOrEqual(inner);
    });

    test('나란히 안의 그림 폭은 편집 화면·읽기 화면에 같게 나온다', async ({page}) => {
      await open(page, {type: 'photo_row', content: [pic('a'), pic('b', {width: 150})]}, {type: 'paragraph', attrs: {style: 'body2'}});
      await expect(figs(page).nth(1).locator('img.ed-photo-img')).toBeVisible();
      expect(await widthOf(figs(page).nth(1))).toBe(150);
      expect(await page.evaluate(() => window.renderOut())).toContain('width: 150px');
    });
  });
}

test('공유 페이지(share/)도 저장된 width로 그린다', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 800});
  const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
  const PID = '30000000-0000-4000-8000-000000000001', PHOTO = '40000000-0000-4000-8000-000000000001';
  const SIGNED = `${SB}/storage/v1/object/sign/share-page-media/${PID}/${PHOTO}.jpg?token=t`;
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEElEQVR4nGM4YaMBRww4OQAZ7g4RX8PtlgAAAABJRU5ErkJggg==', 'base64');
  const blocks = [{type: 'doc', doc: {v: 'ed1', doc: {type: 'doc', content: [{type: 'image', attrs: {src: 'share:' + PHOTO, alt: '현장', width: 200}}]}}}];
  await page.route(SB + '/**', route => {
    const url = route.request().url();
    if (url === SB + '/functions/v1/share-page-read') return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({ok: true, page: {title: '크기', blocks}, media: {[PHOTO]: SIGNED}})});
    if (url.startsWith(SB + '/storage/v1/object/sign/')) return route.fulfill({status: 200, contentType: 'image/png', body: PNG});
    return route.abort();
  });
  await page.goto(testOrigin + '/share/#t=' + 'e'.repeat(64));
  const figure = page.locator('.sr-doc .ed-doc figure.ed-photo');
  await expect(figure.locator('img.ed-photo-img')).toHaveCount(1);
  expect(Math.round((await figure.boundingBox()).width)).toBe(200);
});
