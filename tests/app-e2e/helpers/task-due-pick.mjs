// TASK-기한창: ⋯ [기한 바꾸기] 목록(task-due-pick.js) 시험 도구. 폰은 아래 판 #taskDueSheet, PC는 ⋯ 메뉴 모양 #taskDueMenu.
import {expect} from '@playwright/test';

export const dueBox = page => page.locator('#taskDueMenu:not([hidden]), #taskDueSheet[open]');
// [날짜 선택…] → 기기 날짜 달력(보이지 않는 날짜 칸 하나). 시험은 그 칸 값을 바꾸고 change를 보낸다(사람이 달력에서 고른 것과 같음).
// from: 달력이 열릴 때 칸에 들어 있어야 할 지금 기한('' = 없음).
export async function pickDueDate(page, day, {from = null} = {}) {
  await dueBox(page).locator('[data-task-due-pick="pick"]').click();
  await expect(dueBox(page)).toHaveCount(0);
  const input = page.locator('[data-task-due-native]');
  await expect(input).toHaveCount(1);
  await expect(input).toHaveAttribute('type', 'date');
  if (from !== null) await expect(input).toHaveValue(from);
  await input.evaluate((el, d) => { el.value = d; el.dispatchEvent(new Event('change', {bubbles: true})); }, day);
  await expect(input).toHaveCount(0);
}
