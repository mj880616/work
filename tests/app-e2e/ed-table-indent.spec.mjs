// 표 들여쓰기(이슈 3718): 표가 들어간 블록도 들여쓰기·내어쓰기가 된다. 실제 앱 CSS 노트 편집기(helpers/real-note-editor.mjs)에서 본다. 합성 노트만.
// 원인(사실): 들여쓰기 명령(indentBy)이 문단·제목만 골랐고, 표 블록에는 indent 속성이 없었으며(ed-editor.js 표 속성은 wide뿐, ed-schema.mjs cleanDoc도 표는 wide만 남김),
// 블록 ⠿ 메뉴의 표 항목에도 들여쓰기가 없었다.
// 확인: ① 블록 ⠿ 메뉴 들여쓰기·내어쓰기(PC·폰 412) ② 표 전체를 고른 상태의 Tab·Shift+Tab(PC) ③ 표 칸 안 Tab은 칸 이동 그대로 ④ 저장 값에 indent가 실리고,
// 저장 뒤 읽기 화면·다시 연 편집기에서도 같은 단계 ⑤ 하위 단계 표시(ed-indent-N, 단계마다 더 오른쪽).
import {test, expect} from '@playwright/test';
import {openRealNoteEditor, edBar} from './helpers/real-note-editor.mjs';

const wrapIn = page => page.locator('[data-note-detail] .ed-input .ed-table-wrap');
// 저장 뒤 읽기 화면의 표. 편집기 본문도 .ed-doc(class="ed-doc ed-input")라, .ed-input이 아닌 것만 고른다 — 예전에는 저장 답 전 아직 남은
// 편집기 표를 잡았다가 그 표가 읽기 화면으로 바뀌는 사이 값을 읽어 margin이 빈 값(NaN)이 됐다(흔들림 이슈 4004).
const readTable = (page, n) => page.locator(`[data-note-detail] .ed-doc:not(.ed-input) .ed-table-wrap.ed-indent-${n}`);
const menu = page => page.locator('[data-note-detail] .ed-block-menu');
// 표 왼쪽 끝이 본문 글자 왼쪽 끝에서 얼마나 들어갔는지(편집기는 표 손잡이 여백 10px를 빼 준다).
const shiftOf = page => page.evaluate(() => {
  const p = document.querySelector('[data-note-detail] .ed-input > p'), t = document.querySelector('[data-note-detail] .ed-input table');
  return Math.round(t.getBoundingClientRect().left - p.getBoundingClientRect().left);
});
const level = async page => {
  const cls = await wrapIn(page).getAttribute('class');
  const m = /ed-indent-(\d)/.exec(cls || '');
  return m ? +m[1] : 0;
};
async function addTable(page) {
  await page.keyboard.press('Control+End'); await page.keyboard.press('Enter');
  await page.keyboard.type('/표'); await page.keyboard.press('Enter');
  await expect(wrapIn(page)).toHaveCount(1);
  await page.locator('[data-note-detail] .ed-input th').first().click();
}
// 저장 요청에 실린 문서에서 표의 indent를 읽는다. 저장 뒤 다시 불러와도 같도록 다음 GET은 저장한 문서를 돌려준다.
async function saveAndCapture(page) {
  let body = null;
  await page.route(u => u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request();
    if (req.method() === 'PATCH') {
      body = JSON.parse(req.postData());
      return r.fulfill({json: [{id: 'n-real', workspace_id: 'w', kind: 'note', title: '합성 노트', raw_text: body.raw_text, doc: body.doc, occurred_at: '2026-10-05T01:00:00Z', created_at: '2026-10-05T01:00:00Z', updated_at: '2026-12-07T01:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: {}}]});
    }
    return r.fallback();
  });
  await page.locator('[data-note-save]').click();
  await expect.poll(() => body).not.toBeNull();
  return body.doc.doc.content.find(n => n.type === 'table');
}

for (const s of [{name: 'PC 1280', w: 1280, phone: false}, {name: '폰 412', w: 412, phone: true}]) {
  test.describe(s.name + ' 실제 앱 CSS', () => {
    test.use({viewport: {width: s.w, height: 900}, hasTouch: s.phone, isMobile: s.phone});
    const press = (loc) => (s.phone ? loc.tap() : loc.click());

    // 블록 ⠿ 메뉴를 표 블록에 연다. 폰 = 도구 줄 ⠿(커서가 있는 블록), PC = [블록 모드]를 켠 뒤 표 위에서 나오는 손잡이.
    async function openTableMenu(page) {
      if (s.phone) { await page.locator('[data-note-detail] .ed-input th').first().tap(); await press(edBar(page).locator('[aria-label="블록 메뉴"]').first()); }
      else {
        const onRow = edBar(page).locator('.ed-tools > button[aria-label="블록 모드"]:visible');
        if (await onRow.count()) { if ((await onRow.getAttribute('aria-pressed')) !== 'true') await onRow.click(); }
        else { await edBar(page).locator('button[aria-label="더 보기"]').click(); await edBar(page).locator('.ed-pop button[aria-label="블록 모드"]:visible').click(); }
        await wrapIn(page).hover();
        await page.locator('[data-note-detail] .ed-grip').click();
      }
      await expect(menu(page)).toBeVisible();
      await expect(menu(page).getByRole('menuitem', {name: '들여쓰기', exact: true})).toBeVisible();
    }
    const choose = async (page, name) => { await press(menu(page).getByRole('menuitem', {name, exact: true})); await expect(menu(page)).toBeHidden(); };

    test('블록 ⠿ 메뉴: 표 들여쓰기·내어쓰기 → 표 전체가 단계마다 오른쪽으로 · 끝 단계에서는 눌리지 않음', async ({page}) => {
      await openRealNoteEditor(page, s.w);
      await addTable(page);
      const base = await shiftOf(page);
      await openTableMenu(page);
      await expect(menu(page).getByRole('menuitem', {name: '내어쓰기', exact: true})).toBeDisabled();
      await choose(page, '들여쓰기');
      await expect.poll(() => level(page)).toBe(1);
      const one = await shiftOf(page);
      expect(one - base, '1단계 = 글자 2칸쯤 들어감').toBeGreaterThan(20);
      await openTableMenu(page); await choose(page, '들여쓰기');
      await expect.poll(() => level(page)).toBe(2);
      expect(await shiftOf(page), '단계가 오를수록 더 들어감').toBeGreaterThan(one + 20);
      await openTableMenu(page);
      await expect(menu(page).getByRole('menuitem', {name: '내어쓰기', exact: true})).toBeEnabled();
      await choose(page, '내어쓰기');
      await expect.poll(() => level(page)).toBe(1);
      expect(await shiftOf(page)).toBe(one);
      await openTableMenu(page); await choose(page, '내어쓰기');
      await expect.poll(() => level(page)).toBe(0);
      expect(await shiftOf(page)).toBe(base);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '옆으로 밀리는 가로 막대 없음').toBe(true);
    });

    test('저장 값에 indent가 실리고, 저장 뒤 읽기 화면에서도 같은 단계', async ({page}) => {
      await openRealNoteEditor(page, s.w);
      await addTable(page);
      await openTableMenu(page); await choose(page, '들여쓰기');
      await openTableMenu(page); await choose(page, '들여쓰기');
      await expect.poll(() => level(page)).toBe(2);
      const saved = await saveAndCapture(page);
      expect(saved.attrs, '저장 값').toEqual({indent: 2});
      const read = readTable(page, 2);
      await expect(read).toBeVisible();
      await expect(wrapIn(page)).toHaveCount(0); // 편집기는 닫혔다
      const left = await read.evaluate(el => parseFloat(getComputedStyle(el).marginLeft));
      expect(left, '읽기 화면 4em').toBeGreaterThan(40);
    });
  });
}

test.describe('PC 1280 키보드', () => {
  test.use({viewport: {width: 1280, height: 900}});

  test('표 칸 안 Tab = 칸 이동(들여쓰기 아님) · 표 전체를 고르면 Tab·Shift+Tab = 표 들여쓰기·내어쓰기', async ({page}) => {
    await openRealNoteEditor(page, 1280);
    await addTable(page);
    const cells = page.locator('[data-note-detail] .ed-input th');
    await page.keyboard.type('가');
    await page.keyboard.press('Tab');
    await page.keyboard.type('나');
    await expect(cells.nth(0)).toHaveText('가');
    await expect(cells.nth(1)).toHaveText('나');
    expect(await level(page), '칸 안 Tab은 칸 이동만').toBe(0);
    await page.keyboard.press('Shift+Tab');   // 앞 칸으로 — 칸을 옮기면 그 칸의 글이 골라져, 이어 치면 바뀐다(원래 동작)
    await page.keyboard.type('다');
    await expect(cells.nth(0)).toHaveText('다');
    await expect(cells.nth(1)).toHaveText('나');
    expect(await level(page)).toBe(0);
    // 표 전체 선택(왼쪽 위 손잡이) → Tab = 표 들여쓰기.
    await wrapIn(page).hover();
    await page.locator('[data-note-detail] .ed-table-grip').click();
    await page.keyboard.press('Tab');
    await expect.poll(() => level(page)).toBe(1);
    await page.keyboard.press('Tab');
    await expect.poll(() => level(page)).toBe(2);
    await page.keyboard.press('Shift+Tab');
    await expect.poll(() => level(page)).toBe(1);
    await page.keyboard.press('Shift+Tab');
    await expect.poll(() => level(page)).toBe(0);
    await page.keyboard.press('Shift+Tab');
    expect(await level(page), '0단계에서 더 내어쓰지 않음').toBe(0);
    await expect(cells.nth(0)).toHaveText('다');
  });

  test('저장한 문서를 다시 열면(편집기) 표 들여쓰기가 그대로', async ({page}) => {
    await openRealNoteEditor(page, 1280);
    await addTable(page);
    await wrapIn(page).hover();
    await page.locator('[data-note-detail] .ed-table-grip').click();
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    await expect.poll(() => level(page)).toBe(3);
    const saved = await saveAndCapture(page);
    expect(saved.attrs).toEqual({indent: 3});
    await expect(readTable(page, 3)).toBeVisible();
  });
});
