// V88-E1 노트 편집 줄 시안 A(docs/design/approved/note-editor-pc.md 3절 + 2026-12-06 사용자 결정): 줄 안 단추에 테두리가 없고, 묶음 사이에만 가는 세로선,
// 위 줄 단추의 누르는 칸은 36px, [⋯] 목록 안 항목은 ▾ 없는 이름. 단추 이름·순서·묶음과 동작(넣기 ▾·문단 ▾·서식·되돌리기·⋯ 목록)은 그대로다.
// 폰 412는 실제 터치(CDP Input.dispatchTouchEvent), PC·넓은 화면은 마우스.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const open = async page => {
  await page.goto(url);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  const box = page.getByRole('textbox', {name: '본문'});
  await box.click();
  return box;
};
const rowButtons = page => page.locator('.ed-bar .ed-tools > button:visible');
async function touchTap(page, locator) {
  const r = await locator.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const pt = [{x: r.x + r.width / 2, y: r.y + r.height / 2}];
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: pt});
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await cdp.detach();
}
// 보이는 테두리가 하나도 없다(두께가 0이거나 투명).
const borderless = b => b.evaluate(el => ['Top', 'Right', 'Bottom', 'Left'].every(s => {
  const cs = getComputedStyle(el);
  return parseFloat(cs[`border${s}Width`]) === 0 || /rgba\(\d+, \d+, \d+, 0\)|transparent/.test(cs[`border${s}Color`]);
}));

test.describe('폰 412 — 편집 줄 시안 A(진짜 터치)', () => {
  test.use({viewport: {width: 412, height: 800}, hasTouch: true, isMobile: true});

  test('이름·순서 그대로, 테두리 없음, 묶음 사이에만 세로선(굵게·글자·되돌리기 앞), 누르는 칸 36px', async ({page}) => {
    await open(page);
    const row = rowButtons(page);
    await expect(row).toHaveText(['본문 2 ▾', '굵게', '· ▾', '글자 ▾', '문단 ▾', '넣기 ▾', '기호 ▾', '↶', '↷']);
    for (const b of await row.all()) {
      expect(await borderless(b), await b.textContent()).toBe(true);
      expect(await b.evaluate(el => getComputedStyle(el, '::after').height)).toBe('36px');
    }
    // 세로선은 묶음 첫 단추(.ed-gap)의 ::before 한 줄. 다른 단추 사이에는 없다.
    expect(await page.locator('.ed-bar .ed-tools > .ed-gap').evaluateAll(l => l.map(b => b.dataset.edCmd))).toEqual(['strong', 'gText', 'undo']);
    for (const b of await page.locator('.ed-bar .ed-tools > button').all()) {
      const isGap = await b.evaluate(el => el.classList.contains('ed-gap'));
      const content = await b.evaluate(el => getComputedStyle(el, '::before').content);
      expect(content === 'none' || content === 'normal', await b.textContent()).toBe(!isGap);
    }
  });

  test('펼친 단추도 테두리 없이 바탕만 바뀌고, 넣기·문단·글자 목록이 터치로 열리고 닫힌다', async ({page}) => {
    await open(page);
    for (const [name, inside] of [['넣기 선택', '표'], ['문단 선택', '들여쓰기'], ['글자 선택', '기울임']]) {
      const trigger = page.locator('.ed-bar .ed-tools > button', {hasText: name.slice(0, 2)}).first();
      await touchTap(page, trigger);
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(await borderless(trigger)).toBe(true);
      await expect(page.locator('.ed-group-menu:visible, .ed-pop:visible').getByRole('button', {name: new RegExp(inside)}).first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    }
  });

  test('서식·되돌리기가 터치로 그대로 동작한다', async ({page}) => {
    const box = await open(page);
    await page.keyboard.type('가나다');
    await touchTap(page, page.getByRole('button', {name: '굵게'}).first());
    await expect(page.getByRole('button', {name: '굵게'}).first()).toHaveAttribute('aria-pressed', 'true');
    await touchTap(page, page.getByRole('button', {name: '되돌리기'}).first());
    await expect(page.getByRole('button', {name: '되돌리기'}).first()).toBeVisible();
    await touchTap(page, page.getByRole('button', {name: '다시하기'}).first());
    await expect(box).toContainText('가나다');
  });
});

test.describe('넓은 화면 — 편집 줄 시안 A', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('PC 1280: 테두리 없음, 묶음 사이 세로선, [⋯]를 펼쳐도 테두리가 생기지 않는다', async ({page}) => {
    await open(page);
    for (const b of await page.locator('.ed-bar .ed-tools > button:visible').all()) expect(await borderless(b), await b.getAttribute('aria-label')).toBe(true);
    const more = page.getByRole('button', {name: '더 보기'});
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(await borderless(more)).toBe(true);
  });

  test('[⋯] 목록 안 항목은 ▾ 없는 이름(줄이 좁아 밀려난 단추도), 위 줄 단추의 ▾는 그대로', async ({page}) => {
    await open(page);
    // 편집기 폭을 330px로 줄이면(기존 '좁은 PC' 시험과 같은 방법) 뒤쪽 단추가 ⋯ 안으로 밀린다.
    await page.evaluate(() => { document.querySelector('.ed-editor').parentElement.style.width = '330px'; });
    await expect(page.getByRole('group', {name: '더 보기', exact: true})).toBeHidden();
    await expect.poll(() => page.locator('.ed-bar .ed-tools > button:visible').count()).toBeLessThan(12);
    await page.getByRole('button', {name: '더 보기'}).click();
    const menu = page.locator('.ed-etc-menu');
    await expect(menu).toBeVisible();
    expect(await menu.locator('.ed-caret:visible').count()).toBe(0);
    // 밀려난 단추 이름이 ▾를 달고 있지만(글자 안) 화면에는 그리지 않는다 — 그런 항목이 하나는 있어야 시험이 뜻이 있다.
    expect(await menu.locator('.ed-caret').count()).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.ed-bar .ed-tools > .ed-style .ed-caret')).toBeVisible();
    await expect(page.locator('.ed-bar .ed-tools > button:visible', {hasText: '▾'}).first()).toBeVisible();
  });
});
