// NOTE-그림블록(노션 방식 ①): 그림(블록)을 누르면 블록으로 골라지고 줄 손잡이(⠿)가 블록 모드와 상관없이 항상 뜬다.
// 손잡이 메뉴(복제·삭제·바꾸기·옆 사진과 나란히, 순서는 끌기·Alt+↑↓ = 표준 D6), 끌어서 위아래 이동, Delete 삭제와 되돌리기, 옛 문서 그대로.
// 편집기만 띄우는 시험 화면(ed-editor-fixture.html)에서 본다. ②(사진 붙이기 끌기)는 뒤 PR.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const img = i => ({type: 'image', attrs: {src: `share:p${i}`, alt: ''}});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const DOC = {v: 'ed1', doc: {type: 'doc', content: [para('윗글'), img(1), img(2), para('아랫글')]}};
const content = page => page.evaluate(() => window.ed.getValue().doc.content);
const kinds = async page => (await content(page)).map(n => (n.type === 'image' ? `img:${n.attrs.src.slice(-2)}` : n.type === 'photo_row' ? 'row' : n.content?.[0]?.text || n.type));

async function open(page, doc = DOC, query = 'photos=1&blocks=off') {
  await page.goto(`${fixture}?${query}&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
}
const photo = (page, n) => page.locator('.ed-input .ed-photo').nth(n);

for (const [name, viewport, extra] of [['PC 1280', {width: 1280, height: 800}, {}], ['폰 412', {width: 412, height: 800}, {hasTouch: true, isMobile: true}]]) {
  test.describe(name, () => {
    test.use({viewport, ...extra});

    test('그림을 누르면 블록으로 골라지고 손잡이가 뜬다(블록 모드 꺼짐에도)', async ({page}) => {
      await open(page);
      await expect(page.locator('.ed-grip')).toBeHidden();
      await photo(page, 0).click();
      const grip = page.locator('.ed-grip');
      await expect(grip).toBeVisible();
      const g = await grip.boundingBox(), p = await photo(page, 0).boundingBox();
      expect(g.y).toBeGreaterThanOrEqual(p.y - 30);
      expect(g.y).toBeLessThanOrEqual(p.y + p.height);
      // 폰: 손잡이는 블록 안쪽(화면 왼쪽 끝 24px 밖) — 삼성 인터넷 뒤로가기 제스처와 겹치지 않는다.
      if (viewport.width <= 760) expect(g.x).toBeGreaterThanOrEqual(24);
      // 글 쪽을 누르면 손잡이는 (블록 모드 꺼짐이므로) 사라진다
      if (viewport.width > 760) { // 글 줄 왼쪽 끝을 누른다: 그림을 누른 자리에서 100px 안쪽을 0.5초 안에 또 누르면 ProseMirror가 겹눌림(더블클릭)으로 봐서 그림 선택이 풀리지 않는다(시험이 빨리 눌러서 생기는 일).
        await page.locator('.ed-input p').first().click({position: {x: 5, y: 8}}); await expect(grip).toBeHidden(); }
    });

    // 표준 D6: 순서용 [위로]·[아래로] 단추는 두지 않는다 — 순서는 끌기와 손잡이 Alt+↑↓.
    test('손잡이 메뉴(위로·아래로 없음)·Alt+↑↓로 순서·삭제', async ({page}) => {
      await open(page);
      await photo(page, 0).click();
      await page.locator('.ed-grip').click();
      const menu = page.getByRole('menu', {name: '블록 메뉴'});
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('menuitem', {name: /^(위로|아래로)$/})).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.locator('.ed-grip').focus();
      await page.keyboard.press('Alt+ArrowDown');
      await expect.poll(() => kinds(page)).toEqual(['윗글', 'img:p2', 'img:p1', '아랫글']);
      await page.locator('.ed-grip').focus();
      await page.keyboard.press('Alt+ArrowUp');
      await expect.poll(() => kinds(page)).toEqual(['윗글', 'img:p1', 'img:p2', '아랫글']);
      await page.locator('.ed-grip').click();
      await menu.getByRole('menuitem', {name: '삭제'}).click();
      await expect.poll(() => kinds(page)).toEqual(['윗글', 'img:p2', '아랫글']);
    });

    test('Delete 키로 삭제하고 되돌리기로 돌아온다', async ({page}) => {
      await open(page);
      await photo(page, 1).click();
      await page.keyboard.press('Delete');
      await expect.poll(() => kinds(page)).toEqual(['윗글', 'img:p1', '아랫글']);
      await page.keyboard.press('Control+z');
      await expect.poll(() => kinds(page)).toEqual(['윗글', 'img:p1', 'img:p2', '아랫글']);
    });

    test('옛 문서(손잡이·묶음 없는 그림): 그대로 열리고 저장 값이 같다', async ({page}) => {
      await open(page);
      expect(await content(page)).toEqual(DOC.doc.content.map(n => n.type === 'paragraph' ? expect.objectContaining({type: 'paragraph'}) : n));
      await page.evaluate(() => window.renderOut());
      await expect(page.locator('#out img, #out .ed-photo')).toHaveCount(2);
    });
  });
}

test.describe('PC 1280 끌기·나란히', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('손잡이를 끌어 그림을 맨 아래로 옮긴다(Esc는 취소)', async ({page}) => {
    await open(page);
    await photo(page, 0).click();
    const grip = page.locator('.ed-grip');
    const g = await grip.boundingBox(), last = await page.locator('.ed-input p').last().boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(g.x + 10, g.y + 60, {steps: 4});
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'img:p1', 'img:p2', '아랫글']);
    const g2 = await grip.boundingBox();
    await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2);
    await page.mouse.down();
    await page.mouse.move(g2.x + 10, last.y + last.height + 2, {steps: 8});
    await page.mouse.up();
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'img:p2', '아랫글', 'img:p1', 'paragraph']); // 맨 끝에는 늘 빈 줄이 남는다
  });

  test('묶음(옆 사진)도 하나의 블록: 손잡이 메뉴에 [따로 놓기], 사진 하나는 [옆 사진과 나란히]', async ({page}) => {
    await open(page);
    await photo(page, 0).click();
    await page.locator('.ed-grip').click();
    await page.getByRole('menu', {name: '블록 메뉴'}).getByRole('menuitem', {name: '옆 사진과 나란히'}).click();
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'row', '아랫글']);
    await photo(page, 0).click();
    await page.locator('.ed-grip').click();
    await page.getByRole('menu', {name: '블록 메뉴'}).getByRole('menuitem', {name: '따로 놓기'}).click();
    await expect.poll(() => kinds(page)).toEqual(['윗글', 'img:p2', 'img:p1', '아랫글']);
  });
});
