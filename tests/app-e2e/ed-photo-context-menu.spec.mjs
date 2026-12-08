// NOTE-사진우클릭(2026-12-07, 요청 #3702): PC 마우스로 노트 편집 창의 사진을 오른쪽 클릭하면 브라우저 기본 메뉴 대신 '그 사진'의 기능 메뉴가 뜬다.
// 묶음 안 어느 사진이든 그 사진에만 적용되고, ⠿ 메뉴도 다른 블록에 골라 둔 사진(첫 사진)이 아니라 연 블록의 사진을 따른다. 공용 편집기 시험 문서, 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const img = (i, extra = {}) => ({type: 'image', attrs: {src: `share:p${i}`, alt: '', ...extra}});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const doc = content => ({v: 'ed1', doc: {type: 'doc', content}});
const ROW = doc([para('윗글'), {type: 'photo_row', content: [img(1), img(2, {width: 120}), img(3)]}, para('아랫글')]);
const TWO_ROWS = doc([para('윗글'), {type: 'photo_row', content: [img(1), img(2)]}, para('중간'), {type: 'photo_row', content: [img(3), img(4)]}, para('아랫글')]);
const SINGLE = doc([para('윗글'), img(1), img(2), para('아랫글')]);
const srcs = page => page.evaluate(() => { const out = []; const walk = n => { if (n.type === 'image') out.push(n.attrs.src.slice(-2)); (n.content || []).forEach(walk); }; walk(window.ed.getValue().doc); return out; });
const rows = page => page.evaluate(() => (window.ed.getValue().doc.content || []).filter(n => n.type === 'photo_row').map(r => r.content.map(c => c.attrs.src.slice(-2))));
async function open(page, d) {
  await page.goto(`${fixture}?photos=1&blocks=off&doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
  // 우클릭이 브라우저 기본 메뉴를 막았는지(preventDefault) 본다.
  await page.evaluate(() => { window.ctxPrevented = []; document.addEventListener('contextmenu', e => window.ctxPrevented.push(e.defaultPrevented)); });
}
const photo = (page, n) => page.locator('.ed-input .ed-photo').nth(n);
const menu = page => page.locator('.ed-block-menu');
const cmd = (page, key) => page.locator(`.ed-block-menu [data-ed-block-cmd="${key}"]`);

test.describe('PC 1280', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('묶음의 두 번째 사진을 우클릭하면 기본 메뉴 대신 사진 메뉴가 뜨고 그 사진이 골라진다', async ({page}) => {
    await open(page, ROW);
    await photo(page, 1).click({button: 'right'});
    await expect(menu(page)).toBeVisible();
    await expect(menu(page)).toHaveAttribute('data-ed-kind', 'photo');
    expect(await page.evaluate(() => window.ctxPrevented.at(-1))).toBe(true);
    await expect(cmd(page, 'x:size-reset')).toBeVisible(); // 둘째 사진만 폭이 있다 = 둘째 사진의 메뉴
    await expect(cmd(page, 'x:apart')).toBeVisible();
  });

  test('두 번째 사진 우클릭 → 삭제는 그 사진만 지운다', async ({page}) => {
    await open(page, ROW);
    await photo(page, 1).click({button: 'right'});
    await cmd(page, 'del').click();
    expect(await srcs(page)).toEqual(['p1', 'p3']);
  });

  test('세 번째 사진 우클릭 → 복제는 그 사진만 바로 뒤에 한 장 더 놓는다', async ({page}) => {
    await open(page, ROW);
    await photo(page, 2).click({button: 'right'});
    await cmd(page, 'copy').click();
    expect(await srcs(page)).toEqual(['p1', 'p2', 'p3', 'p3']);
  });

  test('두 번째 사진 우클릭 → 따로 놓기는 그 사진만 묶음에서 뺀다', async ({page}) => {
    await open(page, ROW);
    await photo(page, 1).click({button: 'right'});
    await cmd(page, 'x:apart').click();
    expect(await rows(page)).toEqual([['p1', 'p3']]);
    expect(await srcs(page)).toEqual(['p1', 'p3', 'p2']);
  });

  test('두 번째 사진 우클릭 → 원래 크기는 그 사진 폭만 되돌린다', async ({page}) => {
    await open(page, doc([para('윗글'), {type: 'photo_row', content: [img(1, {width: 90}), img(2, {width: 120})]}, para('아랫글')]));
    await photo(page, 1).click({button: 'right'});
    await cmd(page, 'x:size-reset').click();
    const widths = await page.evaluate(() => window.ed.getValue().doc.content[1].content.map(c => c.attrs.width ?? null));
    expect(widths).toEqual([90, null]);
  });

  test('한 줄 사진 두 번째 장을 우클릭해도 그 사진 메뉴다(삭제는 그 장만)', async ({page}) => {
    await open(page, SINGLE);
    await photo(page, 1).click({button: 'right'});
    await expect(menu(page)).toHaveAttribute('data-ed-kind', 'photo');
    await cmd(page, 'del').click();
    expect(await srcs(page)).toEqual(['p1']);
  });

  test('메뉴는 Esc로 닫히고, 바깥을 누르면 닫히고, ↓ 키로 항목을 오간다', async ({page}) => {
    await open(page, ROW);
    await photo(page, 0).click({button: 'right'});
    await expect(menu(page)).toBeVisible();
    const first = await page.evaluate(() => document.activeElement?.textContent);
    await page.keyboard.press('ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.textContent)).not.toBe(first);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();
    await photo(page, 0).click({button: 'right'});
    await expect(menu(page)).toBeVisible();
    await page.locator('.ed-input p').first().click();
    await expect(menu(page)).toBeHidden();
  });

  test('화면 오른쪽 끝·아래 끝 사진을 우클릭해도 메뉴가 화면 안에 뜬다', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 420});
    await open(page, ROW);
    const box = await photo(page, 2).boundingBox();
    await page.mouse.click(box.x + box.width - 3, Math.min(box.y + box.height - 3, 410), {button: 'right'});
    await expect(menu(page)).toBeVisible();
    const m = await menu(page).boundingBox();
    expect(m.x).toBeGreaterThanOrEqual(0); expect(m.y).toBeGreaterThanOrEqual(0);
    expect(m.x + m.width).toBeLessThanOrEqual(1280); expect(m.y + m.height).toBeLessThanOrEqual(420);
  });

  test('글자 위 우클릭은 사진 메뉴를 열지 않는다(지금 동작 그대로)', async ({page}) => {
    await open(page, ROW);
    await page.locator('.ed-input p').first().click({button: 'right'});
    await expect(menu(page)).toBeHidden();
  });

  test('다른 묶음의 사진이 골라져 있어도 우클릭한 사진이 대상이다(첫 사진이 아니라)', async ({page}) => {
    await open(page, TWO_ROWS);
    await photo(page, 0).click(); // 첫 묶음 첫 사진이 골라져 있다
    await photo(page, 3).click({button: 'right'});
    await cmd(page, 'del').click();
    expect(await srcs(page)).toEqual(['p1', 'p2', 'p3']); // 둘째 묶음의 둘째 사진(p4)만 지워진다
  });

  test('같은 묶음의 첫 사진이 골라져 있어도 셋째 사진을 우클릭하면 셋째 사진이 대상이다', async ({page}) => {
    await open(page, ROW);
    await photo(page, 0).click();
    await photo(page, 2).click({button: 'right'});
    await cmd(page, 'x:apart').click();
    expect(await srcs(page)).toEqual(['p1', 'p2', 'p3']);
    expect(await rows(page)).toEqual([['p1', 'p2']]);
  });

  test('⠿ 메뉴로 묶음의 둘째 사진을 골라 따로 놓기 하면 둘째 사진이 빠진다', async ({page}) => {
    await open(page, ROW);
    await photo(page, 1).click();
    await page.locator('.ed-grip').click();
    await cmd(page, 'x:apart').click();
    expect(await srcs(page)).toEqual(['p1', 'p3', 'p2']);
  });
});
