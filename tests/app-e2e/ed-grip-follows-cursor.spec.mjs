// V90-ED1(이슈 3639 ②): 노트 편집기 왼쪽 블록 손잡이(⋮⋮)는 글을 치거나 줄을 바꾸거나 커서를 키보드로 옮기면 커서가 있는 블록을 따라온다.
// 마우스를 다시 움직이면 그때 마우스가 가리키는 블록으로 간다. 실제 앱 CSS 전부를 불러온 노트 편집기(helpers/real-note-editor.mjs)에서 잰다.
// 잰 것: 손잡이 가운데 높이(px) = 커서 블록 첫 줄 가운데 높이. 마우스는 실제 마우스(page.mouse), 폰은 손가락.
import {test, expect} from '@playwright/test';
import {openRealNoteEditor, edBar} from './helpers/real-note-editor.mjs';

const DETAIL = '[data-note-detail]';
const grip = page => page.locator(`${DETAIL} .ed-grip`);
const paras = page => page.locator(`${DETAIL} .ed-input > p`);

// 손잡이 가운데와 커서 블록 첫 줄 가운데의 어긋남(px). 손잡이가 안 보이면 null.
async function gap(page) {
  return page.evaluate(() => {
    const g = document.querySelector('[data-note-detail] .ed-grip'), root = document.querySelector('[data-note-detail] .ed-input');
    if (!g || g.hidden || !root) return null;
    let n = window.getSelection().anchorNode;
    if (n && n.nodeType === 3) n = n.parentElement;
    while (n && n.parentElement !== root) n = n.parentElement;
    if (!n) return null;
    const r = n.getBoundingClientRect(), gr = g.getBoundingClientRect();
    const lineH = parseFloat(getComputedStyle(n).lineHeight) || 22;
    return Math.abs((gr.top + gr.height / 2) - (r.top + Math.min(lineH, r.height) / 2));
  });
}
const expectOnCursorBlock = async (page, why) => {
  await expect.poll(() => gap(page), {message: why, timeout: 3000}).toBeLessThanOrEqual(2);
};
// 손잡이가 놓인 블록 번호(마우스를 옮겼을 때 확인용).
const gripBlock = page => grip(page).getAttribute('data-ed-block');

async function blocksOn(page) {
  await expect.poll(() => edBar(page).locator('.ed-tools > button:visible').count()).toBeGreaterThan(5);
  const onRow = edBar(page).locator('.ed-tools > button[aria-label="블록 모드"]:visible');
  if (await onRow.count()) await onRow.click();
  else { await edBar(page).locator('button[aria-label="더 보기"]').click(); await edBar(page).locator('.ed-pop button[aria-label="블록 모드"]:visible').click(); }
  await expect(page.locator(`${DETAIL} .ed-blocks-on, ${DETAIL}.ed-blocks-on`).first()).toBeAttached();
}
// 실제 마우스를 n번째 줄 가운데로 옮긴다(옮기기만, 누르지 않음).
async function hoverPara(page, n) {
  const b = await paras(page).nth(n).boundingBox();
  await page.mouse.move(b.x + Math.min(40, b.width / 2), b.y + b.height / 2, {steps: 4});
}
async function clickEnd(page, n) {
  const p = paras(page).nth(n);
  await p.click();
  await page.keyboard.press('End');
}

test.describe('PC 1280 · 실제 마우스', () => {
  test.use({viewport: {width: 1280, height: 900}});
  let field;
  test.beforeEach(async ({page}) => {
    field = await openRealNoteEditor(page, 1280);
    await blocksOn(page);
  });

  test('줄 위에 마우스를 두고 글을 치고 Enter → 손잡이가 새 줄로 온다', async ({page}) => {
    await clickEnd(page, 0);
    await hoverPara(page, 0);
    await expectOnCursorBlock(page, '마우스가 있는 줄에 손잡이');
    await page.keyboard.type('추가');
    await page.keyboard.press('Enter');
    await expect(paras(page).nth(1)).toBeFocused({timeout: 2000}).catch(() => {});
    await expectOnCursorBlock(page, 'Enter 뒤 새 줄에 손잡이');
    await page.keyboard.type('새 줄 글');
    await expectOnCursorBlock(page, '새 줄에서 글을 쳐도 새 줄');
    // 손잡이 높이가 새 줄 높이와 맞는다(px).
    const [gr, pr] = await Promise.all([grip(page).boundingBox(), paras(page).nth(1).boundingBox()]);
    expect(Math.abs((gr.y + gr.height / 2) - (pr.y + 11))).toBeLessThanOrEqual(3);
  });

  test('줄 가운데에서 Enter로 쪼개도 손잡이는 아래쪽 새 줄', async ({page}) => {
    await clickEnd(page, 1);
    await hoverPara(page, 1);
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expectOnCursorBlock(page, '쪼갠 아래 줄');
  });

  test('↑↓ 키로 커서가 다른 줄로 가면 손잡이도 따라간다', async ({page}) => {
    await clickEnd(page, 0);
    await hoverPara(page, 0);
    await page.keyboard.press('ArrowDown');
    await expectOnCursorBlock(page, '↓ 뒤 둘째 줄');
    await page.keyboard.press('ArrowDown');
    await expectOnCursorBlock(page, '↓ 뒤 셋째 줄');
    await page.keyboard.press('ArrowUp');
    await expectOnCursorBlock(page, '↑ 뒤 둘째 줄');
  });

  test('Backspace로 줄을 합치면 손잡이는 합쳐진 줄', async ({page}) => {
    await clickEnd(page, 2);
    await hoverPara(page, 0);
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(paras(page)).toHaveCount(2);
    await expectOnCursorBlock(page, '합친 줄');
  });

  test('블록을 붙여 넣으면 손잡이는 커서가 있는 마지막 블록', async ({page}) => {
    await clickEnd(page, 0);
    await hoverPara(page, 0);
    await page.evaluate(() => {
      const el = document.querySelector('[data-note-detail] .ed-input');
      const dt = new DataTransfer(); dt.setData('text/plain', '붙임 하나\n\n붙임 둘\n\n붙임 셋');
      el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true}));
    });
    await expect(page.locator(`${DETAIL} .ed-input`)).toContainText('붙임 셋');
    await expectOnCursorBlock(page, '붙인 뒤 커서 블록');
  });

  test("'/' 목록으로 블록을 바꾸면 손잡이는 바뀐 블록(커서 블록)", async ({page}) => {
    await clickEnd(page, 2);
    await hoverPara(page, 0);
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await expect(page.locator('.ed-slash[aria-label="넣을 블록"]')).toBeVisible();
    await page.keyboard.type('제목');
    await page.keyboard.press('Enter');
    await expect(page.locator('.ed-slash[aria-label="넣을 블록"]')).toBeHidden();
    await expectOnCursorBlock(page, '제목으로 바꾼 뒤');
  });

  test('Alt+↓로 블록을 옮겨도 손잡이는 커서(옮긴 블록)', async ({page}) => {
    await clickEnd(page, 0);
    await hoverPara(page, 2);
    await page.keyboard.press('Alt+ArrowDown');
    await expectOnCursorBlock(page, '옮긴 블록');
  });

  test('목록 항목에서 Enter·Tab(들여쓰기) 뒤에도 손잡이는 커서 블록', async ({page}) => {
    await clickEnd(page, 2);
    await page.keyboard.press('Enter');
    await page.keyboard.type('- 가');
    await hoverPara(page, 0);
    await page.keyboard.press('Enter');
    await page.keyboard.type('나');
    await expectOnCursorBlock(page, '목록 Enter');
    await page.keyboard.press('Tab');
    await expectOnCursorBlock(page, 'Tab 들여쓰기');
  });

  test('마우스를 다시 움직이면 그 줄로 가고, 글을 치면 다시 커서 줄', async ({page}) => {
    await clickEnd(page, 0);
    await hoverPara(page, 2);
    await expect.poll(() => gripBlock(page)).toBe('2');
    await page.keyboard.type('x');
    await expect.poll(() => gripBlock(page)).toBe('0');
    await hoverPara(page, 1);
    await expect.poll(() => gripBlock(page)).toBe('1');
    // 마우스를 가만히 두고 아무것도 안 바뀌면 그 줄에 그대로 있다.
    await page.waitForTimeout(300);
    expect(await gripBlock(page)).toBe('1');
  });

  test('블록 편집을 끄면 손잡이는 사라진다', async ({page}) => {
    await clickEnd(page, 0);
    await expect(grip(page)).toBeVisible();
    const onRow = edBar(page).locator('.ed-tools > button[aria-label="블록 모드"]:visible');
    if (await onRow.count()) await onRow.click();
    else { await edBar(page).locator('button[aria-label="더 보기"]').click(); await edBar(page).locator('.ed-pop button[aria-label="블록 모드"]:visible').click(); }
    await expect(grip(page)).toBeHidden();
  });
});

test.describe('폰 넓은 화면(폴드 펼침 900) · 손가락', () => {
  test('탭한 줄에서 Enter → 손잡이가 새 줄(커서 블록)', async ({browser}) => {
    const ctx = await browser.newContext({viewport: {width: 900, height: 900}, hasTouch: true, isMobile: true});
    const page = await ctx.newPage();
    await openRealNoteEditor(page, 900);
    await blocksOn(page);
    await paras(page).nth(0).tap();
    await page.keyboard.press('End');
    await expectOnCursorBlock(page, '탭한 줄');
    await page.keyboard.press('Enter');
    await page.keyboard.type('새');
    await expectOnCursorBlock(page, 'Enter 뒤 새 줄');
    await page.keyboard.press('ArrowDown');
    await expectOnCursorBlock(page, '↓ 뒤');
    await ctx.close();
  });
});

test.describe('폰 좁은 화면(412) · 손잡이 없음', () => {
  test('손잡이를 그리지 않는다(꾹 누르기 그대로)', async ({browser}) => {
    const ctx = await browser.newContext({viewport: {width: 412, height: 900}, hasTouch: true, isMobile: true});
    const page = await ctx.newPage();
    await openRealNoteEditor(page, 412);
    await paras(page).nth(0).tap();
    await page.keyboard.press('Enter');
    await expect(grip(page)).toHaveCount(0);
    await ctx.close();
  });
});
