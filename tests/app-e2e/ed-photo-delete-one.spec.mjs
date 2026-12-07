// S87-05: 사진 삭제는 어떤 경우에도 그 한 장만 지운다 — ⠿ 메뉴 삭제·키보드 삭제·묶음(나란히·위아래) 안 삭제. 공용 편집기 시험 문서, 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const img = (i, row) => ({type: 'image', attrs: {src: `share:p${i}`, alt: '', ...(row == null ? {} : {row})}});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const doc = content => ({v: 'ed1', doc: {type: 'doc', content}});
const SIDE = doc([para('윗글'), {type: 'photo_row', content: [img(1), img(2), img(3)]}, para('아랫글')]);
const STACK = doc([para('윗글'), {type: 'photo_row', content: [img(1, 0), img(2, 1), img(3, 2)]}, para('아랫글')]);
const SINGLE = doc([para('윗글'), img(1), img(2), para('아랫글')]);
const srcs = page => page.evaluate(() => { const out = []; const walk = n => { if (n.type === 'image') out.push(n.attrs.src.slice(-2)); (n.content || []).forEach(walk); }; walk(window.ed.getValue().doc); return out; });
async function open(page, d) {
  await page.goto(`${fixture}?photos=1&blocks=off&doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}
const photo = (page, n) => page.locator('.ed-input .ed-photo').nth(n);

test.describe('PC 1280', () => {
  test.use({viewport: {width: 1280, height: 800}});

  for (const [name, d] of [['나란히 묶음', SIDE], ['위아래 묶음', STACK]]) {
    test(`${name}: 사진 한 장을 골라 ⠿ 메뉴로 삭제하면 그 한 장만 지워지고 나머지 묶음은 그대로다`, async ({page}) => {
      await open(page, d);
      await photo(page, 1).click();
      await page.locator('.ed-grip').click();
      await page.locator('.ed-block-menu [data-ed-block-cmd="del"]').click();
      expect(await srcs(page)).toEqual(['p1', 'p3']);
      await expect(page.locator('.ed-input .ed-photo')).toHaveCount(2);
    });
    test(`${name}: 사진 한 장을 골라 Delete 키로 지우면 그 한 장만 지워진다`, async ({page}) => {
      await open(page, d);
      await photo(page, 0).click();
      await page.keyboard.press('Delete');
      expect(await srcs(page)).toEqual(['p2', 'p3']);
    });
  }
  test('한 줄 사진 한 장 삭제(⠿ 메뉴)는 다른 사진을 건드리지 않는다', async ({page}) => {
    await open(page, SINGLE);
    await photo(page, 0).click();
    await page.locator('.ed-grip').click();
    await page.locator('.ed-block-menu [data-ed-block-cmd="del"]').click();
    expect(await srcs(page)).toEqual(['p2']);
  });
  test('묶음 한 장만 남은 걸 지우면 묶음도 같이 사라지고 글은 그대로다', async ({page}) => {
    await open(page, doc([para('윗글'), {type: 'photo_row', content: [img(1), img(2)]}, para('아랫글')]));
    await photo(page, 0).click(); await page.keyboard.press('Delete');
    await photo(page, 0).click(); await page.keyboard.press('Delete');
    expect(await srcs(page)).toEqual([]);
    await expect(page.locator('.ed-input')).toContainText('윗글');
    await expect(page.locator('.ed-input')).toContainText('아랫글');
  });
  test("사진을 고른 묶음의 메뉴 삭제는 그 한 장 삭제다(묶음 전체 삭제는 사진을 고르지 않은 묶음 메뉴에만 있다)", async ({page}) => {
    await open(page, SIDE);
    await page.locator('.ed-input .ed-photo-row').hover();
    await page.locator('.ed-input .ed-photo-row').click({position: {x: 2, y: 2}}).catch(() => {});
    await photo(page, 1).click();
    await page.locator('.ed-grip').click();
    await expect(page.locator('.ed-block-menu [data-ed-block-cmd="del"]')).toHaveText('삭제'); // 사진을 골랐으면 '삭제' = 그 한 장
  });
});
