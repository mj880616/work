import { expect } from '@playwright/test';

// NOTE-보드폴더: 보드 목록은 넓은 화면(761px~)은 왼쪽 칸 '보드' 상자, 폰은 판 머리 [≡]로 여는 서랍(dialog.nbb-drawer). 시험은 지금 화면에서 보이는 쪽을 쓴다.
export async function boardListScope(page) {
  const side = page.locator('[data-nbb-side]');
  if (await side.isVisible()) return side;
  const dlg = page.locator('dialog.nbb-drawer');
  if (!(await dlg.isVisible())) { await page.locator('[data-nbb] [data-nbb-drawer]').click(); await expect(dlg).toBeVisible(); }
  return dlg;
}
export const boardRowIn = (scope, name) => scope.locator('[data-nbb-board]', { hasText: name });
// 보드 이름으로 고르기(서랍은 고르면 저절로 닫힌다).
export async function pickBoard(page, name) {
  const scope = await boardListScope(page);
  await boardRowIn(scope, name).click();
}
// 지금 보는 보드 이름(판 머리 줄).
export const currentBoardName = page => page.locator('[data-nbb] [data-nbb-cur]');
