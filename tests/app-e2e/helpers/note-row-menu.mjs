// LIST-DRAG(요청 3658 ④, 기준표 C11 — 판정 한 곳 app/input-kind.mjs rowDotsShown): 노트 줄 메뉴 열기.
// 줄 ⋯가 그려진 기기(좁은 화면 손가락)는 그 ⋯를 누르고(폭 760 이하면 손가락 탭), ⋯가 없는 기기(마우스·넓은 화면)는 그 줄을 우클릭한다 —
// 둘 다 같은 줄 메뉴(#noteDocMenu)가 열린다. root: 줄을 찾을 칸(예: '#noteRows'), 없으면 화면 전체에서 처음 보이는 그 줄.
import { expect } from '@playwright/test';

export function noteRowMore(page, id, { root = '' } = {}) {
  return page.locator(`${root ? root + ' ' : ''}[data-note-row-more="${id}"]`).filter({ visible: true }).first();
}
export function noteRowButton(page, id, { root = '' } = {}) {
  return page.locator(`${root ? root + ' ' : ''}[data-nx-note="${id}"] [data-note-row]`).filter({ visible: true }).first();
}
// menu: false면 메뉴가 열리는지 보지 않는다(잠긴 노트 — 메뉴 대신 숫자 판이 뜬다).
export async function openNoteRowMenu(page, id, { root = '', width = 1280, menu = true } = {}) {
  const row = noteRowButton(page, id, { root });
  await expect(row).toBeVisible();
  const more = noteRowMore(page, id, { root });
  if (await more.count()) { if (width < 761) await more.tap(); else await more.click(); }
  else await row.click({ button: 'right', position: { x: 8, y: 8 } });
  if (menu) await expect(page.locator('#noteDocMenu')).toBeVisible();
}

// 요청 3979(PCM5 노트 폴더 줄, C11): 노트 폴더 줄('폴더 없음' 포함) 메뉴 열기. 줄 ⋯가 그려진 기기(좁은 화면 손가락 등)는 그 ⋯를 누르고
// (tap: 손가락 탭), ⋯가 없는 기기(마우스·넓은 화면)는 그 줄 이름 단추를 우클릭한다 — 둘 다 같은 폴더 메뉴(#noteDocMenu).
// id: 폴더 id 또는 'out'('폴더 없음'). root: 찾을 칸(예: '[data-nx-tree]', '#noteRows'), 여럿이면 쉼표로.
export function noteFolderMore(page, id, { root = '' } = {}) {
  return page.locator(scoped(root, `[data-nx-folder-more="${id}"]`)).filter({ visible: true }).first();
}
export function noteFolderMain(page, id, { root = '' } = {}) {
  return page.locator(scoped(root, `[data-nx-open="${id}"]`)).filter({ visible: true }).first();
}
export async function openNoteFolderMenu(page, id, { root = '', tap = false, menu = true } = {}) {
  const main = noteFolderMain(page, id, { root });
  await expect(main).toBeVisible();
  const more = noteFolderMore(page, id, { root });
  if (await more.count()) { if (tap) await more.tap(); else await more.click(); }
  else await main.click({ button: 'right', position: { x: 12, y: 8 } });
  if (menu) await expect(page.locator('#noteDocMenu')).toBeVisible();
}
// '이 폴더로 들어가기' = 그 폴더 메뉴 첫 줄.
export async function enterNoteFolder(page, id, opts = {}) {
  await openNoteFolderMenu(page, id, opts);
  const enter = page.locator('#noteDocMenu [data-nx-enter]');
  if (opts.tap) await enter.tap(); else await enter.click();
}
const scoped = (root, sel) => (root ? root.split(',').map(r => `${r.trim()} ${sel}`).join(', ') : sel);
