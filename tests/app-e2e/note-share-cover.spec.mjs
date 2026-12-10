// 공유 미리보기 사진(요청 #3666): 노트 사진 메뉴(⠿·우클릭)의 [공유 미리보기 사진으로]로 한 장을 고르면 그 사진에만 표시(cover)가 붙어
// 노트 내용으로 저장되고, 다른 사진을 고르면 옮겨 가며, 다시 누르면 해제(기본 = 글 첫 사진). 노트가 아닌 편집기에는 이 항목이 없다. 합성 문서만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const img = i => ({type: 'image', attrs: {src: `share:p${i}`, alt: ''}});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const DOC = {v: 'ed1', doc: {type: 'doc', content: [para('윗글'), img(1), {type: 'photo_row', content: [img(2), img(3)]}, para('아랫글')]}};
const covers = page => page.evaluate(() => { const out = []; const walk = n => { if (n.type === 'image') out.push(n.attrs.cover === true); (n.content || []).forEach(walk); }; walk(window.ed.getValue().doc); return out; });
const photo = (page, n) => page.locator('.ed-input .ed-photo').nth(n);
const item = page => page.locator('.ed-block-menu [data-ed-block-cmd="x:cover"]');
async function open(page, extra) {
  await page.goto(`${fixture}?photos=1&blocks=off${extra}&doc=${encodeURIComponent(JSON.stringify(DOC))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.ed-input .ed-photo-img')].every(i => i.naturalWidth > 0 && i.complete))).toBe(true);
}
// PC는 우클릭, 폰은 사진을 눌러 고른 뒤 ⠿(블록 메뉴) — 두 길이 같은 사진 메뉴 목록을 쓴다.
async function menu(page, n) {
  if ((page.viewportSize()?.width || 0) >= 600) { await photo(page, n).click({button: 'right'}); return; }
  await page.locator('.ed-input p').first().tap(); // 고른 사진을 한 번 더 누르면 [자르기] 창이 열리므로 먼저 글을 눌러 풀어 둔다
  await photo(page, n).locator('img').tap();
  await page.getByRole('button', {name: '블록 메뉴', exact: true}).first().tap();
}
async function choose(page, n) {
  await menu(page, n);
  await item(page).click();
}

for (const [name, viewport] of [['PC 1280', {width: 1280, height: 800}], ['폰 412', {width: 412, height: 915}]]) {
  test.describe(name, () => {
    test.use({viewport, ...(viewport.width < 600 ? {hasTouch: true} : {})});

    test('한 장 고르기 → 다른 장으로 옮기기 → 다시 눌러 해제, 노트 내용에 저장된다', async ({page}) => {
      await open(page, '&cover=1');
      expect(await covers(page)).toEqual([false, false, false]);
      await menu(page, 0);
      await expect(item(page)).toBeVisible();
      await expect(item(page)).toHaveText(/공유 미리보기 사진으로/);
      await expect(item(page)).toHaveAttribute('aria-checked', 'false');
      await item(page).click();
      await expect.poll(() => covers(page)).toEqual([true, false, false]);
      await choose(page, 2); // 묶음 안 사진
      await expect.poll(() => covers(page)).toEqual([false, false, true]);
      await menu(page, 2);
      await expect(item(page)).toHaveAttribute('aria-checked', 'true');
      await item(page).click();
      await expect.poll(() => covers(page)).toEqual([false, false, false]);
    });

    test('노트가 아닌 편집기(사진 옵션에 cover 없음)에는 항목이 없다', async ({page}) => {
      await open(page, '');
      await menu(page, 0);
      await expect(page.locator('.ed-block-menu')).toBeVisible();
      await expect(item(page)).toHaveCount(0);
    });
  });
}
