// VIEW-탭거르기통일(2026-11-28): 읽을 거리 탭은 [글|밑줄|메모]. 전체·사회운동·언론(글 탭의 안쪽 칸)은 ▾ [매체: …] 맨 위 묶음 줄로 고른다.
import { expect } from '@playwright/test';

export async function pickNowGroup(page, group) {
  await page.locator('[data-nw-media]:visible').click();
  await page.locator(`#nwMediaPicker [data-lu-move-folder="t:${group}"]`).click();
  await expect(page.locator('#outsideRoot')).toHaveAttribute('data-tab', group);
}
