// 사진 정렬: 왼쪽·가운데·오른쪽이 편집 화면 위치·저장 값·읽는 쪽 모양에 같게 나타나고, 정렬 값 없는 옛 사진은 그대로 가운데.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';
import {edPress} from './helpers/ed-tools.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const para = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const img = (attrs = {}) => ({type: 'image', attrs: {src: 'share:p1', alt: '', width: 160, ...attrs}});
const docOf = (...nodes) => ({v: 'ed1', doc: {type: 'doc', content: nodes}});
const content = page => page.evaluate(() => window.ed.getValue().doc.content);

async function open(page, doc) {
  await page.goto(`${fixture}?photos=1&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img')).toBeVisible();
}
// 사진이 글 칸 왼쪽·오른쪽 끝에서 떨어진 거리(px)
const place = async page => page.evaluate(() => {
  const box = document.querySelector('.ed-input').getBoundingClientRect(), p = document.querySelector('.ed-input .ed-photo').getBoundingClientRect();
  return {left: p.left - box.left, right: box.right - p.right, box: box.width};
});
const pick = async (page, name) => {
  await page.locator('.ed-input .ed-photo').click();
  await edPress(page, '정렬 선택');
  await page.getByRole('group', {name: '정렬', exact: true}).getByRole('button', {name: `${name} 정렬`}).click();
};
// 정렬 단추는 [문단▾] 묶음 안에 있어 닫혀 있으면 안 보인다: 글자만 읽으므로 숨은 단추도 찾는다.
const tool = page => page.locator('.ed-bar').first().getByRole('button', {name: '정렬 선택', exact: true, includeHidden: true}).first();

for (const [name, viewport] of [['PC 1280', {width: 1280, height: 800}], ['폴드 884', {width: 884, height: 800}], ['폰 412', {width: 412, height: 800}]]) {
  test.describe(name, () => {
    test.use({viewport});

    test('사진: 왼쪽·오른쪽·가운데를 누르면 그 자리에 놓이고 저장·다시 열기·읽는 쪽도 같다', async ({page}) => {
      await open(page, docOf(para('윗글'), img(), para('아랫글')));
      // 옛 사진(값 없음)은 가운데
      let p = await place(page);
      expect(Math.abs(p.left - p.right)).toBeLessThan(3);
      for (const [label, align] of [['왼쪽', 'left'], ['오른쪽', 'right'], ['가운데', 'center']]) {
        await pick(page, label);
        await expect.poll(async () => (await content(page))[1].attrs.align).toBe(align);
        await expect(tool(page)).toHaveText(new RegExp(`${label} ▾$`));
        p = await place(page);
        if (align === 'left') { expect(p.left).toBeLessThan(40); expect(p.right).toBeGreaterThan(p.box / 3); }
        if (align === 'right') { expect(p.right).toBeLessThan(40); expect(p.left).toBeGreaterThan(p.box / 3); }
        if (align === 'center') expect(Math.abs(p.left - p.right)).toBeLessThan(3);
        expect(await page.evaluate(() => window.renderOut())).toMatch(new RegExp(`class="ed-photo[^"]*\\bed-${align}\\b`));
      }
      // 왼쪽으로 저장해 다시 열기
      await pick(page, '왼쪽');
      const saved = await page.evaluate(() => window.ed.getValue());
      await open(page, saved);
      p = await place(page);
      expect(p.left).toBeLessThan(40);
      await page.locator('.ed-input .ed-photo').click();
      await expect(tool(page)).toHaveText(/왼쪽 ▾$/);
    });

    test('정렬 값 없는 옛 사진은 읽는 쪽도 가운데로 그려진다', async ({page}) => {
      await open(page, docOf(img()));
      expect(await page.evaluate(() => window.renderOut())).toMatch(/class="ed-photo[^"]*\bed-center\b/);
      await page.locator('.ed-input .ed-photo').click();
      await expect(tool(page)).toHaveText(/가운데 ▾$/);
    });
  });
}
