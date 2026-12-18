import { expect } from '@playwright/test';
// HOME-오늘한장 TODAY-1: 홈 '그날 일정' 칸 아래 '오늘 한 장' 줄(꾸준히·기억할 것·못 한 것·요일 줄·잊지 말기).
// 접힌 줄은 <details data-sheet-row="remind|missed">, 누르면 그 자리에서 펼침(한 번에 하나).
export const todaySheet = page => page.locator('#journalRoot [data-today-sheet]');
export const sheetRow = (page, id) => page.locator(`#journalRoot [data-sheet-row="${id}"]`);
export async function openSheetRow(page, id) {
  const row = sheetRow(page, id);
  await row.locator(':scope > summary').click();
  await expect(row).toHaveAttribute('open', '');
  return row;
}
