// V88-UI2 ③: 실제 앱 CSS 전부를 불러온 노트 편집기에서도 편집 줄·펼침 상자 단추는 테두리 없는 A안이다.
// 원인(사실): ui-standard.css의 정리함 공용 단추 규칙(#appView #basketView :is(button:not(...)))이 편집기 예외(.ed-editor *)가 없어
// ed-doc.css의 .ed-bar button 규칙을 #id 우선순위로 이겼다. 시험 화면(ed-editor-fixture.html)은 편집기 CSS만 불러 이 충돌이 안 보였다.
import {test, expect} from '@playwright/test';
import {openRealNoteEditor, edBar} from './helpers/real-note-editor.mjs';

const css = (loc, prop) => loc.evaluate((el, pr) => getComputedStyle(el)[pr], prop);
// 보이는 테두리가 없다 = 두께 0 이거나 투명(자리만 잡는 transparent 테두리).
const noVisibleBorder = async loc => {
  const w = await css(loc, 'borderTopWidth'), c = await css(loc, 'borderTopColor'), s = await css(loc, 'borderTopStyle');
  return w === '0px' || s === 'none' || c === 'rgba(0, 0, 0, 0)';
};

// 실제 노트 편집기: 줄 위에 도구 단추를 편다. PC는 넘치는 것을 [⋯] 목록으로 넘기고, 폰은 묶음 단추로 편다.
async function rowButtons(page) {
  const row = edBar(page).locator('.ed-tools > button:visible');
  // 폭에 맞춰 접는 계산이 끝나야 개수가 정해진다. 공용 단추 규칙이 [⋯]의 눌림 범위를 키우면 줄이 넘쳐 도구가 모두 [⋯]로 접힌다.
  await expect.poll(() => row.count()).toBeGreaterThan(5);
  return row;
}
async function etcListButtons(page) {
  await edBar(page).locator('button[aria-label="더 보기"]').click();
  const rows = edBar(page).locator('.ed-pop:not([hidden]) button:visible');
  await expect.poll(() => rows.count()).toBeGreaterThan(1);
  return rows;
}
async function checkButtons(buttons, height) {
  const n = await buttons.count();
  for (let i = 0; i < n; i++) {
    const b = buttons.nth(i), name = await b.getAttribute('aria-label');
    expect(await noVisibleBorder(b), `${name} 테두리`).toBe(true);
    expect(await css(b, 'backgroundColor') === 'rgba(0, 0, 0, 0)' || await b.getAttribute('aria-pressed') === 'true' || await b.getAttribute('aria-expanded') === 'true', `${name} 바탕`).toBe(true);
    if (height) expect(Math.round((await b.boundingBox()).height), `${name} 높이`).toBe(height);
  }
}

for (const s of [{name: 'PC 1280', w: 1280, phone: false, h: 28, row: 28}, {name: '폰 412', w: 412, phone: true, h: 28, row: 44}]) {
  test.describe(s.name + ' 실제 앱 CSS', () => {
    test.use({viewport: {width: s.w, height: 900}, hasTouch: s.phone, isMobile: s.phone});
    test(`편집 줄 도구 단추: 줄 위에 펴 있고 테두리 없음 · 바탕 투명 · 높이 28px${s.phone ? '' : ' · [⋯] 목록 항목 28px'}`, async ({page}) => {
      await openRealNoteEditor(page, s.w);
      await checkButtons(await rowButtons(page), 28);
      if (!s.phone) await checkButtons(await etcListButtons(page), 28);
    });

    test('편집기 안 모든 단추(숨은 펼침 상자 포함): 보이는 테두리는 [목록 풀기] 윗 구분선뿐', async ({page}) => {
      await openRealNoteEditor(page, s.w);
      const bad = await page.evaluate(() => [...document.querySelectorAll('[data-note-detail] .ed-editor button')].filter(b => {
        if (b.classList.contains('ed-list-off')) return false; // 목록 풀기: 윗 구분선(ed-doc.css)
        const c = getComputedStyle(b);
        return !(c.borderTopWidth === '0px' || c.borderTopStyle === 'none' || c.borderTopColor === 'rgba(0, 0, 0, 0)');
      }).map(b => b.className + '|' + (b.getAttribute('aria-label') || b.textContent.trim().slice(0, 8))));
      expect(bad).toEqual([]);
    });

    test(`블록 ⠿ 메뉴 항목: 테두리 없음 · 높이 ${s.row}px`, async ({page}) => {
      await openRealNoteEditor(page, s.w);
      // PC는 [⋯] 목록의 [블록 모드]를 켜야 손잡이가 보이고, 폰(터치)은 줄 위 [블록 메뉴]가 늘 있다.
      if (!s.phone) {
        await rowButtons(page);
        const onRow = edBar(page).locator('.ed-tools > button[aria-label="블록 모드"]:visible');
        if (await onRow.count()) await onRow.click(); else { await etcListButtons(page); await edBar(page).locator('.ed-pop button[aria-label="블록 모드"]:visible').click(); }
      }
      const p = page.locator('[data-note-detail] .ed-input p').nth(1);
      await p.click();
      if (s.phone) await page.getByRole('button', {name: '블록 메뉴'}).click();
      else { await p.hover(); await page.locator('[data-note-detail] .ed-grip').click(); }
      const menu = page.getByRole('menu', {name: '블록 메뉴'});
      await expect(menu).toBeVisible();
      const items = menu.getByRole('menuitem');
      for (const i of [0, 1, 2, 3]) {
        const it = items.nth(i);
        expect(await noVisibleBorder(it), `항목 ${i} 테두리`).toBe(true);
        expect(Math.round((await it.boundingBox()).height), `항목 ${i} 높이`).toBe(s.row);
      }
    });
  });
}
