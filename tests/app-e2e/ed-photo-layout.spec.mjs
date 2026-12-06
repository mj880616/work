// S86-11 사진 묶음 1단계: 사진 밑 설명(비면 안 보임·누르면 + 설명 추가·한 줄 입력·읽는 쪽에도), 여러 장 한 줄은 좌우로 밀어 보기, 사진 옆에 글(wrap).
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const para = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const img = (id, attrs = {}) => ({type: 'image', attrs: {src: `share:${id}`, alt: '', ...attrs}});
const docOf = (...nodes) => ({v: 'ed1', doc: {type: 'doc', content: nodes}});
const content = page => page.evaluate(() => window.ed.getValue().doc.content);

async function open(page, doc) {
  await page.goto(`${fixture}?photos=1&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}

for (const [name, viewport] of [['PC 1280', {width: 1280, height: 800}], ['폰 412', {width: 412, height: 800}]]) {
  test.describe(name, () => {
    test.use({viewport});

    test('설명: 비면 아무것도 안 보이고, 사진을 누르면 + 설명 추가 → 한 줄 입력 → 저장되어 읽는 쪽에도 보인다', async ({page}) => {
      await open(page, docOf(para('윗글'), img('p1')));
      const photo = page.locator('.ed-input .ed-photo');
      await expect(photo.locator('.ed-photo-cap')).toHaveCount(0);
      await expect(photo.locator('.ed-photo-cap-add')).toBeHidden();
      await photo.click();
      await photo.locator('.ed-photo-cap-add').click();
      await page.locator('.ed-photo-cap-input').fill('회의 사진');
      await page.keyboard.press('Enter');
      await expect(photo.locator('.ed-photo-cap')).toHaveText('회의 사진');
      expect((await content(page))[1].attrs.alt).toBe('회의 사진');
      expect(await page.evaluate(() => window.renderOut())).toMatch(/ed-photo-cap[^>]*>회의 사진</);
      // Esc는 그대로 둔다
      await photo.click();
      await page.keyboard.press('Escape');
    });

    test('한 줄에 사진 여러 장: 줄바꿈 없이 한 줄, 폭을 넘으면 좌우로 민다', async ({page}) => {
      await open(page, docOf({type: 'photo_row', content: Array.from({length: 14}, (_, i) => img('p' + i))}));
      const row = page.locator('.ed-input .ed-photo-row');
      expect((await content(page))[0].content).toHaveLength(14);
      const m = await row.evaluate(el => ({sw: el.scrollWidth, cw: el.clientWidth, tops: [...el.children].map(c => Math.round(c.getBoundingClientRect().top)), ox: getComputedStyle(el).overflowX}));
      expect(m.ox).toBe('auto');
      expect(new Set(m.tops).size).toBe(1);
      expect(m.sw).toBeGreaterThan(m.cw);
    });

    test('사진 옆에 글: wrap=left는 사진이 왼쪽에 뜨고 글이 옆으로 흐르며, 읽는 쪽도 같은 모양', async ({page}) => {
      await open(page, docOf(img('p1', {wrap: 'left'}), para('긴 글 '.repeat(80))));
      const m = await page.evaluate(() => { const f = document.querySelector('.ed-input .ed-photo'), p = document.querySelector('.ed-input p'); return {float: getComputedStyle(f).float, fw: f.getBoundingClientRect().width, pw: p.getBoundingClientRect().width, box: document.querySelector('.ed-input').getBoundingClientRect().width}; });
      expect(m.float).toBe('left');
      expect(m.fw / m.box).toBeGreaterThan(0.3);
      expect(m.fw / m.box).toBeLessThan(0.45);
      expect(await page.evaluate(() => window.renderOut())).toMatch(/class="ed-photo[^"]*\bed-wrap-left\b/);
    });
  });
}
