// TRASH-자료실자료 ③(요청 #3636): 업무 자료 [삭제] = 묻지 않고 휴지통으로(줄이 바로 빠지고 '자료를 휴지통으로 옮겼어요 · [되돌리기]'),
// 폴더 나무(폰은 목록) 맨 아래 '휴지통 N' → 공용 휴지통 창(저장한 글 휴지통과 같은 줄: 이름·지운 날·↶ 되살리기·영구 삭제), 머리 [휴지통 비우기]·우클릭 [휴지통 비우기](C15).
// 되살리면 폴더·분류 그대로 제자리, 영구 삭제는 확인 뒤 서버 함수(document-actions purge — Drive 원본까지). 예전 '6초 뒤 영구 삭제'(library-quick-delete.spec)를 대신한다.
// 서버는 시험 안의 가짜, 자료 이름은 모두 합성.
import { test, expect } from '@playwright/test';
import { setup, openLibrary } from './helpers/library-multi-delete-scenario.mjs';
import { openRowMenuOn, finger } from './helpers/finger.mjs';
import { answerAsk } from './helpers/small-notice.mjs';

const BASE = process.env.APP_E2E_ORIGIN || 'http://127.0.0.1:8123';
const rows = page => page.locator('#documentList [data-lu-document]');
const docRow = (page, id) => page.locator(`#documentList [data-lu-document="${id}"]`);
const trashRow = page => page.locator('#libraryListCard .ft-trash');
const sheet = page => page.locator('[data-library-trash-sheet]');
const undoText = page => page.locator('[data-undo-notice] [data-undo-text]');
async function remove(page, id) { await openRowMenuOn(docRow(page, id).first(), '[data-lu-menu]'); await page.locator(`[data-lu-delete="${id}"]`).click(); }

for (const width of [1280, 412]) test.describe(`${width}`, () => {
  if (width <= 760) test.use({ hasTouch: true });
  const press = l => (width <= 760 ? l.tap() : l.click());
  const start = async (page, o) => { if (width <= 760) await finger(page); const state = await setup(page, width, o); await openLibrary(page, BASE); return state; };

  test(`업무 자료 ${width}: [삭제]는 휴지통으로 → 맨 아래 '휴지통 1' → 되살리면 제자리 → 다시 지우고 비우기는 확인 뒤 서버가 영구 삭제`, async ({ page }) => {
    test.setTimeout(60000);
    const state = await start(page);
    await expect(rows(page)).toHaveCount(5);
    const order = await rows(page).evaluateAll(l => l.map(x => x.dataset.luDocument));
    // 처음 그릴 때부터 맨 아래 '휴지통' 줄(건수 0).
    await expect(trashRow(page)).toHaveCount(1);
    await expect(trashRow(page).locator('.ft-name')).toHaveText('휴지통');
    await expect(trashRow(page).locator('.ft-num')).toHaveText('0');
    // 1) 지우기: 묻지 않고, 기다리지 않고 바로 보낸다.
    await remove(page, 'a2');
    await expect(docRow(page, 'a2')).toHaveCount(0);
    await expect(page.locator('.kptu-ask')).toHaveCount(0);
    await expect(undoText(page)).toHaveText('자료를 휴지통으로 옮겼어요.');
    await expect.poll(() => state.deletes).toEqual([{ action: 'delete-many', document_ids: ['a2'] }]);
    await expect(trashRow(page).locator('.ft-num')).toHaveText('1');
    // 2) 휴지통 창.
    await press(trashRow(page).locator('[data-lu-trash]'));
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).locator('#lutTitle')).toHaveText('휴지통 1');
    await expect(sheet(page).locator('[data-tr-row] .tr-name')).toHaveText('a2.pdf');
    await expect(sheet(page).locator('[data-tr-row] .tr-day')).toHaveText(/2026/);
    await expect(sheet(page).locator('[data-tr-auto]')).toHaveText('30일 지나면 저절로 삭제돼요');
    // 3) 되살리기 → 목록 제자리.
    await press(sheet(page).locator('[data-tr-restore]'));
    await expect(sheet(page).locator('[data-nxt-empty]')).toHaveText('휴지통 비어 있음');
    await press(sheet(page).locator('[data-lut-close]'));
    await expect(sheet(page)).toBeHidden();
    await expect(rows(page)).toHaveCount(5);
    expect(await rows(page).evaluateAll(l => l.map(x => x.dataset.luDocument))).toEqual(order);
    await expect(trashRow(page).locator('.ft-num')).toHaveText('0');
    // 4) [휴지통 비우기]: 취소하면 그대로, 확인하면 서버 함수가 영구 삭제(DB 함수 app_trash_purge를 부르지 않음).
    await remove(page, 'a2');
    await expect(trashRow(page).locator('.ft-num')).toHaveText('1');
    await press(trashRow(page).locator('[data-lu-trash]'));
    await press(sheet(page).getByRole('button', { name: '휴지통 비우기' }));
    expect(await answerAsk(page, false)).toBe('휴지통의 자료 1개를 영구 삭제할까요?');
    expect(state.docTrash.map(d => d.id)).toEqual(['a2']);
    await press(sheet(page).getByRole('button', { name: '휴지통 비우기' }));
    await answerAsk(page, true);
    await expect(sheet(page).locator('[data-nxt-empty]')).toHaveText('휴지통 비어 있음');
    expect(state.trashRpc).toEqual([{ fn: 'app_trash_restore', id: 'a2' }, { fn: 'purge', ids: ['a2'] }]);
    await press(sheet(page).locator('[data-lut-close]'));
    await expect(trashRow(page).locator('.ft-num')).toHaveText('0');
    await expect(rows(page)).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(state.errors).toEqual([]);
  });

  test(`업무 자료 ${width}: [되돌리기]로 곧바로 되살리고, 느린 서버에서도 줄은 바로 빠지며, 거절하면 다시 보인다`, async ({ page }) => {
    test.setTimeout(60000);
    const state = await start(page);
    await remove(page, 'n1');
    await expect(docRow(page, 'n1')).toHaveCount(0);
    await press(page.locator('[data-undo-notice] [data-undo-action]'));
    await expect(docRow(page, 'n1')).toHaveCount(1);
    expect(state.docTrash).toEqual([]);
    let go; state.deleteHold = new Promise(r => { go = r; });
    await remove(page, 'n2');
    await expect(docRow(page, 'n2')).toHaveCount(0);
    await expect(undoText(page)).toHaveText('자료를 휴지통으로 옮겼어요.');
    expect(state.docTrash).toEqual([]);
    go(); state.deleteHold = null;
    await expect.poll(() => state.docTrash.map(d => d.id)).toEqual(['n2']);
    state.failIds = ['a1'];
    await remove(page, 'a1');
    await expect(page.locator('#kptuNotice.error .kptu-notice-text')).toContainText('저장하지 못했어요');
    await expect(docRow(page, 'a1')).toHaveCount(1);
    await expect(rows(page)).toHaveCount(4);
    expect(state.errors).toEqual([]);
  });
});

test('업무 자료 1280: 휴지통을 모르는 서버(DB 적용 전)면 휴지통 줄이 없고, [삭제]는 아무것도 보내지 않고 준비 중을 알린다', async ({ page }) => {
  const state = await setup(page, 1280); state.noDocumentTrash = true;
  await openLibrary(page, BASE);
  await expect(trashRow(page)).toHaveCount(0);
  await remove(page, 'a1');
  await expect(page.locator('#kptuNotice .kptu-notice-text')).toContainText('업무 자료 휴지통은 준비 중입니다');
  await expect(rows(page)).toHaveCount(5);
  expect(state.deletes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('업무 자료 1280: 휴지통 줄 우클릭 = [휴지통 비우기] 한 줄(C15), 일부만 지워지면 남은 줄과 까닭을 보인다', async ({ page }) => {
  const state = await setup(page, 1280); await openLibrary(page, BASE);
  for (const id of ['a1', 'a3']) { await remove(page, id); await expect.poll(() => state.docTrash.some(d => d.id === id)).toBe(true); }
  await expect(trashRow(page).locator('.ft-num')).toHaveText('2');
  state.purgeFailIds = ['a1'];
  await trashRow(page).click({ button: 'right' });
  await expect(page.locator('#rowMenu')).toBeVisible();
  expect(await page.locator('#rowMenu [data-row-item]').allInnerTexts()).toEqual(['휴지통 비우기']);
  await page.locator('#rowMenu [data-row-item="trash-empty"]').click();
  expect(await answerAsk(page, true)).toBe('휴지통의 자료 2개를 영구 삭제할까요?');
  await expect(page.locator('#kptuNotice .kptu-notice-text')).toContainText('Google Drive 연결을 확인한 뒤');
  await expect.poll(() => state.docTrash.map(d => d.id)).toEqual(['a1']);
  expect(state.errors).toEqual([]);
});

test('업무 자료 1280 폴더 묶기: 한 칸은 왼쪽 나무 맨 아래, 두 칸은 칸마다 맨 아래에 휴지통 줄이 있고 누르면 같은 창이 열린다', async ({ page }) => {
  const state = await setup(page, 1280); await openLibrary(page, BASE);
  await page.selectOption('#libraryGroupBy select, #libraryGroupBy', 'folder');
  await expect(page.locator('#libraryViewSeg')).toBeVisible();
  for (const view of ['1', '0']) {
    await page.locator(`[data-lu-two-set="${view}"]`).click();
    await expect(page.locator(view === '1' ? '.lu-pane-list > :last-child' : '#libraryFolderNav .ft-row:last-child')).toHaveCount(view === '1' ? 2 : 1);
    for (const last of await page.locator(view === '1' ? '.lu-pane-list > :last-child' : '#libraryFolderNav .ft-row:last-child').all()) await expect(last).toHaveClass(/ft-trash/);
    await expect(trashRow(page)).toHaveCount(view === '1' ? 2 : 1);
    await trashRow(page).first().locator('[data-lu-trash]').click();
    await expect(sheet(page)).toBeVisible();
    await sheet(page).locator('[data-lut-close]').click();
    await expect(sheet(page)).toBeHidden();
  }
  expect(state.errors).toEqual([]);
});
